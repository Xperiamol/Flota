/**
 * 笔记相关工具的 handlers。
 * Handler 签名：(args, runtime, services) => Promise<string JSON>
 */

import noteSummaryModule = require('../../noteSummary')
const {
  buildCurrentNoteSummary,
  getCurrentNoteLines,
  validateNoteContentUpdate,
  extractImageRefs
} = noteSummaryModule;
import noteEditsModule = require('../../noteEdits')
const { applyNoteEdits, contentHash } = noteEditsModule;
import searchKeywordsModule = require('../searchKeywords')
const { searchKeywords } = searchKeywordsModule;
import nativeCoreModule = require('../../../nativeCore')
const { chunkRange } = nativeCoreModule;
import notePrivacyModule = require('../../../../utils/notePrivacy.mjs')
const { isLockedNote, isLockedContent, unlockedNoteSql } = notePrivacyModule;
import path = require('path');
import fs = require('fs');
import userDataPathModule = require('../../../../utils/userDataPath')
const { getUserDataPath } = userDataPathModule;

const PREVIEW_LENGTH = 500;

function originalIndex(text, lower, index) {
  if (text.length === lower.length) return index;
  // Some lowercase mappings expand, so a match offset must be mapped back to the original.
  let offset = 0;
  for (const char of text) {
    index -= char.toLowerCase().length;
    if (index < 0) break;
    offset += char.length;
  }
  return offset;
}

function speechSources(content, keywords = []) {
  if (!content?.includes('audio/')) return {}
  const docs = require('../../../recordings').store().forNote(content)
  const terms = keywords.length ? keywords : ['']
  const candidates = new Map()
  const firstMatches = new Set()
  for (const word of terms) {
    let firstMatch
    for (const doc of docs) {
      const cues = doc.segments.filter(cue => cue.text.toLowerCase().includes(word)).slice(0, 3)
      const matches = cues.length ? cues : [doc]
      for (const match of matches) {
        const lower = match.text.toLowerCase()
        const index = lower.indexOf(word)
        if (index < 0) continue
        const offset = originalIndex(match.text, lower, index)
        const start = Math.max(0, offset - 60)
        const end = match === doc ? offset + 240 : start + 300
        // A segment may match several terms. Keep one candidate per segment.
        const key = match === doc ? doc.audio + ':' + offset : match
        if (!candidates.has(key)) candidates.set(key, {
          audio: doc.audio, startMs: match.startMs, text: match.text.slice(start, Math.max(end, offset + word.length))
        })
        firstMatch ??= key
      }
    }
    if (firstMatch !== undefined) firstMatches.add(firstMatch)
  }
  const recordings = [...new Set([...firstMatches, ...candidates.keys()])].slice(0, 4)
    .map(key => candidates.get(key))
  return recordings.length ? { recordings } : {}
}

function lateSnippet(content, keywords) {
  if (!content || content.length <= PREVIEW_LENGTH) return undefined
  const lower = content.toLowerCase()
  let start = Infinity
  let end = 0
  for (const word of keywords) {
    const index = lower.indexOf(word)
    if (index < 0) continue
    const offset = originalIndex(content, lower, index)
    const matchEnd = originalIndex(content, lower, index + word.length - 1) + 1
    if (matchEnd <= PREVIEW_LENGTH || offset >= start) continue
    start = offset
    end = matchEnd
  }
  if (!Number.isFinite(start)) return undefined
  return content.slice(Math.max(0, start - 60), Math.max(start + 240, end))
}

const SEARCH_POOL = 80

function tagMatches(noteDAO, keywords) {
  const db = noteDAO.getDB?.()
  if (!db || !keywords.length) return []
  const rows = db.prepare(`
    SELECT id, tags FROM notes WHERE is_deleted = 0 AND ${unlockedNoteSql} AND tags <> ''
    ORDER BY updated_at DESC, id DESC
  `).iterate()
  const found = []
  for (const row of rows) {
    const tags = row.tags.toLowerCase()
    if (!keywords.some(word => tags.includes(word))) continue
    found.push(row)
    if (found.length === SEARCH_POOL) break
  }
  return found
}

function mergeSearch(noteDAO, indexed, criteria, offset, limit) {
  const candidates = new Map()
  indexed.forEach(({ noteId, chunks }, index) => {
    candidates.set(noteId, { id: noteId, chunks, score: 1 / (61 + index), oldRank: Infinity })
  })
  const legacyPage = page => noteDAO.searchForAgent({ ...criteria, limit: SEARCH_POOL, page })
  let old = legacyPage(1)
  old.forEach(({ id }, index) => {
    const candidate = candidates.get(id) ?? { id, score: 0 }
    candidate.oldRank = index + 1
    candidate.score += 0.8 / (60 + candidate.oldRank)
    candidates.set(id, candidate)
  })
  const ranked = [...candidates.values()].sort((a, b) =>
    b.score - a.score || a.oldRank - b.oldRank || a.id - b.id)
  for (const { id } of tagMatches(noteDAO, criteria.keywords)) {
    if (candidates.has(id)) continue
    ranked.push({ id })
    candidates.set(id, true)
  }
  const live = []
  function append({ id, chunks }: { id: any; chunks?: any }) {
    const note = noteDAO.findById(id)
    if (note && !note.is_deleted && !isLockedNote(note)) live.push({ note, chunks })
  }
  ranked.forEach(append)
  // Keep deeper legacy pages reachable after the ranked candidates.
  for (let page = 2; live.length < offset + limit && old.length === SEARCH_POOL; page++) {
    old = legacyPage(page)
    for (const { id } of old) {
      if (!candidates.has(id)) append({ id })
    }
  }
  return live.slice(offset, offset + limit)
}

function indexedSnippet(content, chunks) {
  for (const chunk of chunks) {
    if (chunk.kind === 'whiteboard') {
      try {
        const board = JSON.parse(content)
        if (chunk.elementId != null && board?.elements?.some(element =>
          element?.id === chunk.elementId && !element.isDeleted)) return chunk.bodyText
      } catch {}
    } else if (chunk.kind !== 'transcript' && chunk.endByte > chunk.startByte) {
      const range = chunkRange(content, chunk.startByte, chunk.endByte)
      if (range) return content.slice(range.start, range.end)
    }
  }
}

function indexedRecordings(content, chunks) {
  const hits = chunks.filter(chunk => chunk.kind === 'transcript')
  if (!hits.length) return
  const docs = require('../../../recordings').store().forNote(content)
  const recordings = []
  for (const { audio, startMs, endMs } of hits) {
    const doc = docs.find(item => item.audio === audio)
    if (!doc) continue
    const text = startMs == null ? doc.text : doc.segments
      .filter(segment => segment.startMs < endMs && segment.endMs > startMs)
      .map(segment => segment.text).join('\n')
    if (text) recordings.push({ audio, startMs, text: text.slice(0, 600) })
  }
  return recordings.length ? recordings.slice(0, 4) : undefined
}

function searchResult(n, keywords, chunks?) {
  const content = String(n.content || '')
  const speech = speechSources(n.content, keywords)
  const snippet = lateSnippet(n.content, keywords)
  return {
    id: n.id,
    title: n.title,
    ...(chunks ? { recordings: speech.recordings ?? indexedRecordings(content, chunks) } : speech),
    content: n.content?.substring(0, PREVIEW_LENGTH),
    snippet: chunks ? (indexedSnippet(content, chunks) ?? snippet)?.slice(0, 600) : snippet,
    total_chars: content.length,
    has_more: content.length > PREVIEW_LENGTH,
    note_type: n.note_type || 'markdown',
    tags: n.tags,
    category: n.category,
    updated_at: n.updated_at,
    ...(chunks?.length ? {
      sources: chunks.map(({ kind, headingPath, startLine, endLine, audio, startMs, endMs, elementId }) =>
        ({ kind, headingPath, startLine, endLine, audio, startMs, endMs, elementId }))
    } : {})
  }
}

const search_notes = async (args, _runtime, { noteDAO, retrieval }) => {
  const query = String(args.query ?? '').trim()
  const phrase = query.toLowerCase()
  const keywords = searchKeywords(phrase)
  const requestedPage = Number(args.page)
  const limit = Math.min(20, Math.max(1, Math.floor(Number(args.limit) || 5)))
  const page = Number.isFinite(requestedPage) ? Math.max(1, Math.floor(requestedPage)) : 1
  const offset = (page - 1) * limit
  const criteria = { keywords, phrase }
  if (query && retrieval && Number.isSafeInteger(offset)) {
    try {
      const indexed = await (retrieval.searchHybrid ?? retrieval.search).call(retrieval, query, { limit: SEARCH_POOL })
      const hits = mergeSearch(noteDAO, indexed, criteria, offset, limit)
      return JSON.stringify(hits.map(({ note, chunks }) => searchResult(note, keywords, chunks?.slice(0, 2))))
    } catch {
      console.warn('Indexed note search failed')
    }
  }
  const results = noteDAO.searchForAgent({ ...criteria, limit, page })
  return JSON.stringify(results.map(note => searchResult(note, keywords)))
};

// 明确的字符游标避免单行长文被按行分页反复截断；不依赖当前打开哪篇笔记。
const read_note = async (args, _runtime, { noteDAO }) => {
  const note = noteDAO.findById(args.id);
  if (!note || note.is_deleted) return JSON.stringify({ success: false, error: '笔记不存在或已删除' });
  if (isLockedNote(note)) return JSON.stringify({ success: false, error: '笔记已上锁' });
  const text = String(note.content || '');
  const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
  const limit = Math.min(24000, Math.max(1, Math.floor(Number(args.limit) || 12000)));
  if (offset > text.length) return JSON.stringify({ success: false, error: '读取位置超出正文长度', total_chars: text.length });
  let end = Math.min(text.length, offset + limit);
  // 不在 UTF-16 代理对中间切开中文之外的 emoji 等字符。
  if (end < text.length && end > offset && /[\uD800-\uDBFF]/.test(text[end - 1])) end++;
  return JSON.stringify({ id: note.id, title: note.title, note_type: note.note_type || 'markdown',
    ...speechSources(text),
    content: text.slice(offset, end), offset, next_offset: end < text.length ? end : null,
    total_chars: text.length, has_more: end < text.length });
};

const get_current_note = async (_args, _runtime, { getCurrentNote }) => {
  if (getCurrentNote) {
    const note = await getCurrentNote();
    if (note && !isLockedNote(note)) return JSON.stringify(buildCurrentNoteSummary(note));
  }
  return JSON.stringify({ error: '当前没有打开的笔记' });
};

const read_current_note = async (args, _runtime, { getCurrentNote }) => {
  const ctx = await getCurrentNoteLines(getCurrentNote, '按行读取');
  if (ctx.error) return JSON.stringify(ctx.error);
  const { note, lines, total } = ctx;
  const start = Math.max(1, Math.floor(Number(args.start_line) || 1));
  const count = Math.min(1000, Math.max(1, Math.floor(Number(args.line_count) || 200)));
  if (start > total) {
    return JSON.stringify({ error: `start_line ${start} 超过笔记总行数 ${total}`, total_lines: total });
  }
  const end = Math.min(total, start + count - 1);
  return JSON.stringify({
    note_id: note.id,
    start_line: start,
    end_line: end,
    total_lines: total,
    content: lines.slice(start - 1, end).join('\n'),
    has_more: end < total
  });
};

const read_note_image = async (args, _runtime, { getCurrentNote }) => {
  const ref = String(args?.path || '').trim();
  const cleaned = ref.replace(/^app:\/\//, '').replace(/^\.?\//, '');
  const m = cleaned.match(/^(attachments|images)\/(.+)$/);
  if (!m) return JSON.stringify({ error: '非法的图片路径' });
  const fileName = m[2];
  if (!fileName || fileName.includes('..') || /[\\/]/.test(fileName)) {
    return JSON.stringify({ error: '非法的图片文件名' });
  }
  const ext = path.extname(fileName).toLowerCase().slice(1);
  const mimeMap = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
  if (!mimeMap[ext]) return JSON.stringify({ error: '非图片类型' });
  const note = await getCurrentNote?.();
  if (!note || isLockedNote(note) || !extractImageRefs(String(note.content || ''), Infinity).includes(cleaned)) {
    return JSON.stringify({ error: '图片不属于可读取的当前笔记' });
  }
  const fullPath = path.join(getUserDataPath(), m[1], fileName);
  if (!fs.existsSync(fullPath)) return JSON.stringify({ error: '图片不存在' });
  const stat = fs.statSync(fullPath);
  if (stat.size > 6 * 1024 * 1024) return JSON.stringify({ error: '图片过大（>6MB）' });
  const buf = fs.readFileSync(fullPath);
  const dataUrl = `data:${mimeMap[ext]};base64,${buf.toString('base64')}`;
  // delivered=image：toolLoop 会在工具结果之后追加一条 user 消息把图作为 vision part 提供给模型
  return JSON.stringify({ delivered_image: dataUrl, path: ref, note_id: note.id });
};

const search_in_current_note = async (args, _runtime, { getCurrentNote }) => {
  const query = String(args.query || '').trim();
  if (!query) return JSON.stringify({ error: '搜索关键词不能为空' });
  const ctx = await getCurrentNoteLines(getCurrentNote, '文本搜索');
  if (ctx.error) return JSON.stringify(ctx.error);
  const { note, lines, total } = ctx;
  const ctxN = Math.min(20, Math.max(0, Math.floor(Number(args.context_lines) ?? 3)));
  const maxMatches = Math.min(30, Math.max(1, Math.floor(Number(args.max_matches) || 8)));
  const lower = query.toLowerCase();
  const matches = [];
  for (let i = 0; i < total && matches.length < maxMatches; i++) {
    if (!lines[i].toLowerCase().includes(lower)) continue;
    const from = Math.max(1, i + 1 - ctxN);
    const to = Math.min(total, i + 1 + ctxN);
    matches.push({ line: i + 1, context_start: from, context_end: to, snippet: lines.slice(from - 1, to).join('\n') });
  }
  return JSON.stringify({ note_id: note.id, total_lines: total, matches, truncated: matches.length >= maxMatches });
};

const summarize_current_note_section = async (args, _runtime, { aiService, getCurrentNote }) => {
  const ctx = await getCurrentNoteLines(getCurrentNote, '区间摘要');
  if (ctx.error) return JSON.stringify(ctx.error);
  const { note, lines, total } = ctx;
  const start = Math.max(1, Math.floor(Number(args.start_line) || 1));
  const end = Math.min(total, Math.max(start, Math.floor(Number(args.end_line) || start)));
  if (start > total) return JSON.stringify({ error: `start_line ${start} 超过笔记总行数 ${total}` });
  const segment = lines.slice(start - 1, end).join('\n');
  const MAX_SEG = 30000;
  const sliced = segment.length > MAX_SEG ? `${segment.slice(0, MAX_SEG)}\n…(已截断 ${segment.length - MAX_SEG} 字符)` : segment;
  const focus = String(args.focus || '').trim();
  try {
    const result = await aiService.chat([
      { role: 'system', content: `你是笔记摘要助手。对用户提供的笔记片段做精炼总结，覆盖主要论点、关键数据、结论和待办事项。${focus ? `\n关注重点：${focus}` : ''}\n用简洁中文，分点列出。不要复述原文。` },
      { role: 'user', content: `笔记片段（第 ${start}-${end} 行，共 ${total} 行）：\n\n${sliced}` }
    ], { temperature: 0.3, bypassTokenLimit: true });
    if (!result.success) return JSON.stringify({ error: result.error || '摘要失败', start_line: start, end_line: end });
    return JSON.stringify({ note_id: note.id, start_line: start, end_line: end, total_lines: total, summary: result.data?.content || '' });
  } catch (error) {
    return JSON.stringify({ error: `摘要失败: ${error.message}`, start_line: start, end_line: end });
  }
};

const create_note = async (args, _runtime, { noteDAO }) => {
  if (!args.title?.trim() || !args.content?.trim()) {
    return JSON.stringify({ error: '标题和内容不能为空' });
  }
  if (isLockedContent(args.content)) return JSON.stringify({ error: '笔记已上锁' });
  const note = noteDAO.create({
    title: args.title,
    content: args.content,
    tags: args.tags || '',
    category: args.category || ''
  });
  return JSON.stringify({ success: true, id: note.id, title: note.title });
};

/**
 * 计算 edit_note 要写入的正文：
 * - edits / append：按 find/replace 只改指定片段，基于此刻的最新正文应用（确认前用户的其他编辑会保留）
 * - content：整篇改写；若提出修改时记录了正文指纹，此刻正文已变化则拒绝，避免覆盖用户刚写的内容
 * @returns {{ content?: string, error?: string, changes?: object[] }}
 */
const resolveNoteContentEdit = (existing, args: Record<string, any> = {}): { content?: string; error?: string; changes?: any[] } => {
  if (isLockedNote(existing) || isLockedContent(args.content)) return { error: '笔记已上锁' };
  const hasPatch = (Array.isArray(args.edits) && args.edits.length > 0) || (typeof args.append === 'string' && args.append.trim());
  if (hasPatch && args.content !== undefined) return { error: 'content（整篇改写）不能和 edits / append 同时使用' };
  if (hasPatch) {
    if ((existing.note_type || 'markdown') === 'whiteboard') return { error: '画布笔记不能按文字片段修改' };
    try {
      return applyNoteEdits(existing.content || '', { edits: args.edits || [], append: args.append });
    } catch (error) {
      return { error: error.message };
    }
  }
  if (args.content !== undefined && args._base_hash && contentHash(existing.content || '') !== args._base_hash) {
    return { error: '笔记在确认前已被修改，整篇改写会覆盖这些修改，已取消。请让 AI 基于最新内容重新修改' };
  }
  return { content: args.content };
};

const edit_note = async (args, _runtime, { noteDAO }) => {
  if (!args.id) return JSON.stringify({ error: '请提供笔记ID' });
  const existing = noteDAO.findById(args.id);
  if (!existing) return JSON.stringify({ error: `未找到ID为 ${args.id} 的笔记` });
  const resolved = resolveNoteContentEdit(existing, args);
  if (resolved.error) {
    return JSON.stringify({ success: false, error: resolved.error, note_type: existing.note_type || 'markdown' });
  }
  const contentError = validateNoteContentUpdate(existing, resolved.content);
  if (contentError) {
    return JSON.stringify({
      success: false,
      error: contentError,
      note_type: existing.note_type || 'markdown'
    });
  }
  const updateData: Record<string, any> = {};
  if (args.title !== undefined) updateData.title = args.title;
  if (resolved.content !== undefined) updateData.content = resolved.content;
  if (args.tags !== undefined) updateData.tags = args.tags;
  if (args.category !== undefined) updateData.category = args.category;
  const updated = noteDAO.update(args.id, updateData, { includeLocked: false });
  if (!updated) return JSON.stringify({ success: false, error: '笔记不可修改' });
  return JSON.stringify({ success: true, id: args.id, title: args.title || existing.title });
};

// 批量编辑：仅改 title/tags（不碰 content/分类），逐条独立处理并汇总结果，
// 单条失败不影响其余条目，便于前端聚合卡展示"X 成功 / Y 失败"。
const edit_notes = async (args, _runtime, { noteDAO }) => {
  const edits = Array.isArray(args.edits) ? args.edits : [];
  if (edits.length === 0) return JSON.stringify({ error: '请提供要批量编辑的笔记列表' });

  const results = [];
  let succeeded = 0;
  for (const edit of edits) {
    const id = edit?.id;
    if (!id) {
      results.push({ id: id ?? null, success: false, error: '缺少笔记ID' });
      continue;
    }
    const existing = noteDAO.findById(id);
    if (!existing || isLockedNote(existing)) {
      results.push({ id, success: false, error: `未找到ID为 ${id} 的笔记` });
      continue;
    }
    if ((existing.note_type || 'markdown') === 'whiteboard') {
      results.push({ id, success: false, error: '画布笔记不支持批量编辑' });
      continue;
    }
    const updateData: Record<string, any> = {};
    if (edit.title !== undefined) updateData.title = edit.title;
    if (edit.tags !== undefined) updateData.tags = edit.tags;
    if (Object.keys(updateData).length === 0) {
      results.push({ id, success: false, error: '没有需要修改的字段' });
      continue;
    }
    try {
      const updated = noteDAO.update(id, updateData, { includeLocked: false });
      if (!updated) throw new Error('笔记不可修改');
      succeeded += 1;
      results.push({ id, success: true, title: updateData.title ?? existing.title });
    } catch (error) {
      results.push({ id, success: false, error: error.message });
    }
  }

  return JSON.stringify({
    success: succeeded > 0,
    total: edits.length,
    succeeded,
    failed: edits.length - succeeded,
    results
  });
};

export = {
  search_notes,
  read_note,
  get_current_note,
  read_current_note,
  read_note_image,
  search_in_current_note,
  summarize_current_note_section,
  create_note,
  edit_note,
  edit_notes,
  resolveNoteContentEdit
};
