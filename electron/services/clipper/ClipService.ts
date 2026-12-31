import path = require('path');
import eventsModule = require('events')
const { EventEmitter } = eventsModule;
import workerThreadsModule = require('worker_threads')
const { Worker } = workerThreadsModule;
import notePrivacyModule = require('../../utils/notePrivacy.mjs')
const { isLockedNote, unlockedNoteSql } = notePrivacyModule;
import TagService = require('../TagService');
import clipHtml = require('./clipHtml');
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule;

const MAX_IMAGES = 40;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20000;
const CLIP_WORKER_TIMEOUT_MS = 30000;
const TRACKING_PARAMS = /^(utm_\w+|spm|from|fbclid|gclid|share_source|share_medium|share_token|scene|srcid|sharer_\w+|clicktime|enterid|ref|ref_src|isappinstalled|timestamp|chksm|mpshare|sessionid)$/i;
const IMAGE_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/avif': '.avif' };
const DEFAULT_TAGS = ['剪藏'];

class ClipError extends Error {
  code: any

  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const CLIP_WORKER_IDLE_MS = 30000;
let clipWorker = null;
let clipWorkerIdleTimer = null;
let clipTaskSeq = 0;
const clipPending = new Map();

const toClipError = (err) => {
  const message = tr(err?.message || String(err));
  return err?.code ? new ClipError(err.code, message) : new Error(message);
};

const shutdownClipWorker = (err = null) => {
  clearTimeout(clipWorkerIdleTimer);
  clipWorkerIdleTimer = null;
  const worker = clipWorker;
  clipWorker = null;
  if (worker) worker.terminate().catch(() => {});
  if (err) {
    for (const entry of clipPending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    clipPending.clear();
  }
};

const scheduleIdleShutdown = () => {
  clearTimeout(clipWorkerIdleTimer);
  if (clipPending.size === 0 && clipWorker) {
    // 空闲线程不拦着应用退出
    clipWorker.unref?.();
    clipWorkerIdleTimer = setTimeout(() => shutdownClipWorker(), CLIP_WORKER_IDLE_MS);
    clipWorkerIdleTimer.unref?.();
  }
};

const ensureClipWorker = () => {
  if (clipWorker) return clipWorker;
  const worker = new Worker(path.join(__dirname, 'clipWorker.js'));
  worker.on('message', ({ id, result, error }) => {
    const entry = clipPending.get(id);
    if (!entry) return;
    clipPending.delete(id);
    clearTimeout(entry.timer);
    scheduleIdleShutdown();
    if (error) entry.reject(toClipError(error));
    else entry.resolve(result);
  });
  worker.on('error', (error) => {
    if (clipWorker === worker) shutdownClipWorker(toClipError(error));
  });
  worker.on('exit', () => {
    if (clipWorker === worker) shutdownClipWorker(new Error(tr('网页解析进程异常退出')));
  });
  worker.unref?.();
  clipWorker = worker;
  return worker;
};

const runHtmlInWorker = (task) => {
  let worker;
  try {
    worker = ensureClipWorker();
  } catch {
    try { return Promise.resolve(clipHtml.runClipHtmlTask(task)); }
    catch (err) { return Promise.reject(toClipError(err)); }
  }
  return new Promise((resolve, reject) => {
    clearTimeout(clipWorkerIdleTimer);
    worker.ref?.();
    const id = ++clipTaskSeq;
    const timer = setTimeout(() => {
      clipPending.delete(id);
      shutdownClipWorker(new ClipError('FETCH_FAILED', tr('网页解析超时')));
      reject(new ClipError('FETCH_FAILED', tr('网页解析超时')));
    }, CLIP_WORKER_TIMEOUT_MS);
    clipPending.set(id, { resolve, reject, timer });
    worker.postMessage({ id, task });
  });
};

const formatDate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const escapeMdText = (text) => String(text || '').replace(/[[\]]/g, '').replace(/\n+/g, ' ').trim();

/**
 * 剪藏服务：把网页（URL / 扩展发来的正文 / 选区 / 书签）保存为笔记。
 * 入口：IngressService（浏览器扩展、MCP）与应用内“剪藏网页链接”。
 */
class ClipService extends EventEmitter {
  declare static ClipError: typeof ClipError;
  declare static DEFAULT_TAGS: typeof DEFAULT_TAGS;
  getDefaults: any
  noteService: import('../NoteService')
  noteDAO: import('../../dao/NoteDAO')
  imageService: import('../ImageService')
  todoService: import('../TodoService')
  getChatService: any
  aiService: import('../AIService')
  broadcast: any

  /**
   * @param {object} deps
   * @param {import('../NoteService')} deps.noteService
   * @param {import('../ImageService')} deps.imageService
   * @param {object} [deps.todoService]
   * @param {() => any} [deps.getChatService]
   * @param {object} [deps.aiService]
   * @param {(channel: string, payload: any) => void} [deps.broadcast]
   */
  constructor({ noteService, imageService, todoService, getChatService, aiService, broadcast, getDefaults }) {
    super();
    this.getDefaults = getDefaults || (() => ({}));
    this.noteService = noteService;
    this.noteDAO = noteService.noteDAO;
    this.imageService = imageService;
    this.todoService = todoService;
    this.getChatService = getChatService || (() => null);
    this.aiService = aiService;
    this.broadcast = broadcast || (() => {});
  }

  getDB() {
    return this.noteDAO.getDB();
  }

  // ==================== URL 与去重 ====================

  normalizeUrl(rawUrl) {
    let url;
    try {
      url = new URL(String(rawUrl || '').trim());
    } catch {
      throw new ClipError('INVALID_URL', tr('链接格式不正确'));
    }
    if (!/^https?:$/.test(url.protocol)) throw new ClipError('INVALID_URL', tr('只支持 http / https 链接'));
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
    }
    return url.toString().replace(/\/$/, '');
  }

  findByUrl(urlKey) {
    return this.getDB().prepare(`
      SELECT id, sync_id, title, ${unlockedNoteSql} AS unlocked FROM notes
      WHERE is_deleted = 0 AND meta IS NOT NULL AND json_extract(meta, '$.source.urlKey') = ?
      ORDER BY updated_at DESC LIMIT 1
    `).get(urlKey) || null;
  }

  duplicateResult(note, trusted) {
    return note.unlocked || trusted
      ? { duplicate: true, noteId: note.id, syncId: note.sync_id, title: note.title }
      : { duplicate: true };
  }

  // ==================== 抓取与解析 ====================

  async fetchText(url) {
    const { net } = require('electron');
    const fetchImpl = net?.fetch ? net.fetch.bind(net) : fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
      });
      if (!response.ok) throw new ClipError('FETCH_FAILED', tr('网页请求失败（{0}）', response.status));
      const type = response.headers.get('content-type') || '';
      if (type && !/html|xml|text\/plain/i.test(type)) throw new ClipError('UNSUPPORTED', tr('暂不支持剪藏这种内容（{0}）', type.split(';')[0]));
      return { html: await response.text(), finalUrl: response.url || url };
    } catch (error) {
      if (error instanceof ClipError) throw error;
      throw new ClipError('FETCH_FAILED', error.name === 'AbortError' ? tr('网页加载超时') : tr('网页加载失败：{0}', error.message));
    } finally {
      clearTimeout(timer);
    }
  }

  // ==================== 图片本地化 ====================

  async downloadImage(url) {
    const { net } = require('electron');
    const fetchImpl = net?.fetch ? net.fetch.bind(net) : fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      // 不带 Referer：公众号等站点的防盗链会拒绝外站 Referer，但允许空 Referer
      const response = await fetchImpl(url, { signal: controller.signal, referrerPolicy: 'no-referrer', headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!response.ok) return null;
      const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;
      const urlExt = path.extname(new URL(url).pathname).toLowerCase();
      const ext = IMAGE_EXT[type] || (/^\.(png|jpe?g|gif|webp|svg|avif)$/.test(urlExt) ? urlExt : '');
      if (!ext && !/^image\//.test(type)) return null;
      return this.imageService.saveImage(buffer, `clip${ext || '.jpg'}`);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 把正文中的远程图片下载到本地，替换为 images/xxx；下载失败的保留原链接 */
  async localizeImages(markdown) {
    const re = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g;
    const urls = [...new Set([...markdown.matchAll(re)].map((match) => match[2]))].slice(0, MAX_IMAGES);
    const mapping = new Map();
    const queue = [...urls];
    const workers = Array.from({ length: 4 }, async () => {
      while (queue.length) {
        const url = queue.shift();
        const local = await this.downloadImage(url);
        if (local) mapping.set(url, local);
      }
    });
    await Promise.all(workers);
    const replaced = markdown.replace(re, (match, alt, url) => (mapping.has(url) ? `![${alt}](${mapping.get(url)})` : match));
    return { markdown: replaced, localized: mapping.size, total: urls.length };
  }

  // ==================== 保存 ====================

  buildContent({ kind, url, title, siteName, byline, excerpt, cover, markdown }) {
    const sourceLine = [
      `来源：[${escapeMdText(siteName || title || url)}](${url})`,
      byline ? `作者：${escapeMdText(byline)}` : '',
      `剪藏于 ${formatDate()}`,
    ].filter(Boolean).join(' · ');
    const parts = [`> ${sourceLine}`];
    if (kind === 'bookmark') {
      if (cover) parts.push(`![](${cover})`);
      if (excerpt) parts.push(excerpt);
    } else if (markdown) {
      parts.push(markdown);
    }
    return parts.join('\n\n');
  }

  /**
   * 保存剪藏。
   * @param {object} clip
   * @param {'article'|'selection'|'bookmark'} [clip.kind]
   * @param {string} clip.url
   * @param {string} [clip.title]
   * @param {string} [clip.markdown] 扩展已转换好的 Markdown（kind 为 article/selection 时）
   * @param {string} [clip.html] 或者传正文 HTML，由这里转换
   * @param {object} [clip.target] { tags }（旧版扩展还会带 category，已忽略：用标签归类）
   * @param {object} [options] { aiSummary, aiTags, createTodo, allowDuplicate, source }
   */
  async saveClip(clip: Record<string, any> = {}, rawOptions: Record<string, any> = {}, { trusted = false }: { trusted?: boolean } = {}) {
    // 未显式指定的选项使用“设置 → 网页剪藏”中的默认值
    const defaults = this.getDefaults() || {};
    const options: Record<string, any> = {
      ...rawOptions,
      aiSummary: rawOptions.aiSummary ?? defaults.aiSummary ?? false,
      aiTags: rawOptions.aiTags ?? defaults.aiTags ?? false,
      createTodo: rawOptions.createTodo ?? defaults.createTodo ?? false,
    };
    const kind = ['article', 'selection', 'bookmark'].includes(clip.kind) ? clip.kind : 'article';
    const urlKey = this.normalizeUrl(clip.url);
    if (!options.allowDuplicate) {
      const existing = this.findByUrl(urlKey);
      if (existing && kind !== 'selection') {
        return this.duplicateResult(existing, trusted);
      }
    }

    let markdown = typeof clip.markdown === 'string' ? clip.markdown : '';
    if (!markdown && clip.html) markdown = await runHtmlInWorker({ mode: 'htmlToMarkdown', html: clip.html, url: clip.url });
    if (kind !== 'bookmark' && !markdown.trim()) throw new ClipError('NO_CONTENT', tr('剪藏内容为空'));
    if (markdown.length > 2 * 1024 * 1024) throw new ClipError('TOO_LARGE', tr('剪藏内容过大'));

    let imageStats = { localized: 0, total: 0 };
    if (markdown && options.localizeImages !== false) {
      const result = await this.localizeImages(markdown);
      markdown = result.markdown;
      imageStats = { localized: result.localized, total: result.total };
    }
    let cover = clip.cover || '';
    if (cover && !/^(https?:|images\/)/.test(cover)) {
      try { cover = new URL(cover, clip.url).toString(); } catch { cover = ''; }
    }
    if (kind === 'bookmark' && /^https?:/.test(cover)) cover = (await this.downloadImage(cover)) || cover;

    const title = String(clip.title || '').trim().slice(0, 200) || urlKey;
    // 标签 = 设置里的默认标签 + 这次剪藏指定的标签
    const defaultTags = Array.isArray(defaults.defaultTags) ? defaults.defaultTags : DEFAULT_TAGS;
    const pickedTags = Array.isArray(clip.target?.tags) ? clip.target.tags : String(clip.target?.tags || '').split(/[,，]/);
    const tags = [...new Set([...defaultTags, ...pickedTags].map((tag) => String(tag).trim().replace(/^#/, '')).filter(Boolean))].slice(0, 10);
    const content = this.buildContent({ kind, url: clip.url, title, siteName: clip.siteName, byline: clip.byline, excerpt: clip.excerpt, cover, markdown });

    const result = await this.noteService.createNote({
      title,
      content,
      tags,
      note_type: 'markdown',
      meta: {
        source: {
          type: 'clip',
          kind,
          url: clip.url,
          urlKey,
          site: clip.siteName || '',
          byline: clip.byline || '',
          via: options.source || 'app',
          clippedAt: Date.now(),
        },
      },
    });
    if (!result?.success) throw new ClipError('SAVE_FAILED', result?.error || tr('保存笔记失败'));
    const note = result.data;
    this.broadcast('clipper:clipped', { note, via: options.source || 'app' });

    if (options.createTodo && this.todoService) {
      try {
        this.todoService.createTodo({ content: `阅读：${title}`, description: clip.url });
        this.broadcast('todo:changed', { source: 'clipper' });
      } catch (error) {
        console.warn('[Clip] 创建阅读待办失败:', error.message);
      }
    }

    if (options.aiSummary || options.aiTags) {
      this.enrichWithAI(note.id, { summary: Boolean(options.aiSummary), tags: Boolean(options.aiTags) })
        .catch((error) => console.warn('[Clip] AI 处理失败:', error.message));
    }

    return { noteId: note.id, syncId: note.sync_id, title: note.title, tags, images: imageStats };
  }

  async clipUrl(url, options: Record<string, any> = {}, { trusted = false }: { trusted?: boolean } = {}) {
    const urlKey = this.normalizeUrl(url);
    if (!options.allowDuplicate) {
      const existing = this.findByUrl(urlKey);
      if (existing) return this.duplicateResult(existing, trusted);
    }
    const { html, finalUrl } = await this.fetchText(url);
    if (options.kind === 'bookmark') {
      const parsed = await runHtmlInWorker({ mode: 'bookmark', html, url: finalUrl });
      return this.saveClip({
        kind: 'bookmark',
        url: finalUrl,
        title: parsed.title,
        siteName: parsed.siteName,
        excerpt: parsed.excerpt,
        cover: parsed.cover,
        target: options.target,
      }, { ...options, allowDuplicate: true });
    }
    const parsed = await runHtmlInWorker({ mode: 'article', html, url: finalUrl });
    return this.saveClip({
      kind: 'article',
      url: finalUrl,
      title: parsed.title,
      siteName: parsed.siteName,
      byline: parsed.byline,
      excerpt: parsed.excerpt,
      cover: parsed.cover,
      markdown: parsed.markdown,
      target: options.target,
    }, { ...options, allowDuplicate: true });
  }

  // ==================== AI 摘要与标签 ====================

  async enrichWithAI(noteId, { summary, tags }) {
    const chatService = this.getChatService();
    if (!chatService) return;
    const config = await this.aiService?.getConfig?.();
    if (!config?.success || !config.data?.enabled || !config.data?.apiKey) return;

    const note = this.noteDAO.findById(noteId);
    if (!note || isLockedNote(note)) return;
    const text = String(note.content || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').slice(0, 12000);
    const patch: Record<string, any> = {};

    if (summary && text.length > 300) {
      const result = await chatService._generatePlainText([
        { role: 'system', content: '你是阅读助手。用简体中文为文章写 3-5 条要点摘要，每条一行，以“- ”开头，不超过 40 字，只输出要点本身。' },
        { role: 'user', content: `标题：${note.title}\n\n${text}` },
      ], { temperature: 0.2, bypassTokenLimit: true });
      const lines = String(result?.content || '').split('\n').map((line) => line.trim()).filter((line) => /^[-*•]\s*/.test(line)).slice(0, 6);
      if (lines.length) {
        const callout = ['> [!abstract] AI 摘要', ...lines.map((line) => `> - ${line.replace(/^[-*•]\s*/, '')}`)].join('\n');
        const content = String(note.content || '');
        // 放在来源行之后
        const firstBreak = content.indexOf('\n\n');
        patch.content = firstBreak > 0
          ? `${content.slice(0, firstBreak)}\n\n${callout}${content.slice(firstBreak)}`
          : `${callout}\n\n${content}`;
      }
    }

    if (tags && typeof chatService.autoAnnotate === 'function') {
      if (isLockedNote(this.noteDAO.findById(noteId))) return;
      const db = this.getDB();
      const hidden = TagService.getLockedOnlyTags(db);
      const library = db.prepare('SELECT name FROM tags ORDER BY usage_count DESC LIMIT 60').all()
        .map(row => row.name).filter(tag => !hidden.has(tag));
      const existing = String(note.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean);
      const result = await chatService.autoAnnotate({ id: noteId, title: note.title, content: text, existingTags: existing, libraryTags: library });
      const suggested = result?.success ? result.data.tags || [] : [];
      if (suggested.length) patch.tags = [...new Set([...existing, ...suggested])].slice(0, 10).join(',');
    }

    if (!Object.keys(patch).length) return;
    const result = await this.noteService.updateNote(noteId, patch, false, { external: true });
    if (!result.success) return;
    const updated = this.noteDAO.findById(noteId);
    if (updated) this.broadcast('ai:notes-changed', [updated]);
  }
}

ClipService.ClipError = ClipError;
ClipService.DEFAULT_TAGS = DEFAULT_TAGS;

export = ClipService;
