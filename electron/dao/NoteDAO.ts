import databaseManagerModule = require('./DatabaseManager')
const { getInstance } = databaseManagerModule;
import SettingDAO = require('./SettingDAO');
import TagService = require('../services/TagService');
import ChangeLogDAO = require('./ChangeLogDAO');
import crypto = require('crypto');
import notePrivacyModule = require('../utils/notePrivacy.mjs')
const { isLockedContent, isLockedNote, unlockedNoteSql, unlockedNoteSqlFor } = notePrivacyModule;
const HISTORY_FIELDS = ['title', 'content', 'tags', 'category', 'note_type', 'meta'];
const historySnapshot = note => Object.fromEntries(HISTORY_FIELDS.map(key => [key, note[key] ?? null]));
const historyRevision = note => crypto.createHash('sha256').update(JSON.stringify(historySnapshot(note))).digest('hex');

// meta 以 JSON 文本存储；传对象自动序列化，传 null 清空
const serializeMeta = (meta) => {
  if (meta === null) return null;
  if (typeof meta === 'string') return meta;
  const serialized = JSON.stringify(meta);
  if (serialized === undefined) throw new TypeError('笔记元数据无法序列化');
  return serialized;
};

const textSearchRegistered = new WeakSet();
function enableTextSearch(db) {
  if (textSearchRegistered.has(db)) return;
  const { references } = require('../services/recordings');
  db.function('speech_match', (content, names) => {
    const matched = JSON.parse(names);
    return Number(references(content).some(name => matched.includes(name)));
  });
  textSearchRegistered.add(db);
}

/** 正文（或正文里录音的转写）是否提到这段话；配合 textSearchParams 使用 */
// 画布命中由 canvasSummaries.matching 事先算好；没给就退回直接搜原始 JSON
const CONTENT_MATCH = `CASE WHEN note_type = 'whiteboard' AND @canvasHits IS NOT NULL
  THEN id IN (SELECT value FROM json_each(@canvasHits)) ELSE content LIKE @like END`;
const SPEECH_MATCH = "(@speech <> '[]' AND instr(content, 'audio/') > 0 AND speech_match(content, @speech))";
const textSearchParams = (query, canvasHits) => ({
  like: `%${query}%`,
  canvasHits: canvasHits ? JSON.stringify(canvasHits) : null,
  // 先查哪些转写命中：多数搜索一条都没有，不必把每篇正文交给 JS
  speech: JSON.stringify([...require('../services/recordings').store().matching(String(query))]),
});

// 换了数据库（恢复备份、重新打开）后修订号会对不上，用它让旧的修订号全部失效
const epochs = new WeakMap();
const epochOf = db => epochs.get(db) ?? epochs.set(db, crypto.randomUUID()).get(db);
const REVISION = '(SELECT revision FROM sync_note_revisions WHERE note_id = notes.id)';

const agentSearchRegistered = new WeakSet();
function enableAgentSearch(db) {
  if (agentSearchRegistered.has(db)) return;
  db.function('agent_note_score', (title, content, phrase, encodedKeywords) => {
    const keywords = JSON.parse(encodedKeywords);
    const heading = title.toLowerCase();
    const body = content.toLowerCase();
    const transcripts = content.includes('audio/')
      ? require('../services/recordings').store().forNote(content).map(doc => doc.text.toLowerCase())
      : [];
    const inContent = word => body.includes(word) || transcripts.some(text => text.includes(word));
    let score = 0;
    for (const word of keywords) {
      const titleHit = heading.includes(word);
      const contentHit = inContent(word);
      if (titleHit || contentHit) score += 10 + 3 * titleHit + Number(contentHit);
    }
    if (score && phrase.length > 1 && (heading.includes(phrase) || inContent(phrase))) score += 5;
    return score;
  });
  agentSearchRegistered.add(db);
}

import type { Note } from '../../src/types/models'

/** notes 表的一行：tags 在库里是逗号分隔的字符串 */
type NoteRow = Note & { tags?: string; content: string }

class NoteDAO {
  dbManager: ReturnType<typeof getInstance>
  tagService: TagService
  changeLog: ChangeLogDAO

  constructor() {
    this.dbManager = getInstance();
    this.tagService = new TagService();
    this.changeLog = new ChangeLogDAO();
  }

  /**
   * 获取数据库实例
   */
  getDB() {
    return this.dbManager.getDatabase();
  }

  findSharePrivateTargets() {
    // 标题和某篇公开笔记相同就留空：双链按标题认目标，不能误删公开的
    return this.getDB().prepare(`
      SELECT id, sync_id, CASE WHEN EXISTS (
        SELECT 1 FROM notes AS open
        WHERE open.is_deleted = 0 AND ${unlockedNoteSqlFor('open.content')} AND lower(trim(open.title)) = lower(trim(notes.title))
      ) THEN NULL ELSE title END AS title
      FROM notes WHERE is_deleted = 1 OR NOT (${unlockedNoteSqlFor('content')})
    `).all();
  }

  getRevision() {
    try {
      const row = this.getDB().prepare('SELECT value FROM notes_revision WHERE id = 1').get();
      return Number.isInteger(row?.value) ? row.value : null;
    } catch {
      return null;
    }
  }

  protectConflict(syncId: string, local: any, remote: any, copyId?: string) {
    const db = this.getDB();
    db.transaction(() => {
      const current = db.prepare('SELECT * FROM notes WHERE sync_id = ?').get(syncId);
      if (!current || current.is_deleted || historyRevision(current) !== historyRevision(local)) {
        throw Object.assign(new Error('冲突处理期间笔记发生变化，请重新同步'), { code: 'NOTE_CHANGED_DURING_SYNC' });
      }
      const insert = db.prepare('INSERT INTO note_versions(note_id, snapshot, created_at) VALUES(?, ?, ?)');
      const recent = db.prepare('SELECT snapshot FROM note_versions WHERE note_id = ? ORDER BY id DESC LIMIT 2')
        .all(current.id).map(row => row.snapshot);
      for (const [note, source] of [[current, '本机冲突副本'], [remote, '云端冲突副本']]) {
        const snapshot = JSON.stringify({ ...historySnapshot(note), source });
        if (!recent.includes(snapshot)) insert.run(current.id, snapshot, Date.now());
      }
      if (copyId && !db.prepare('SELECT id FROM notes WHERE sync_id = ?').get(copyId)) {
        this.createInTransaction({ ...historySnapshot(remote), sync_id: copyId, title: (remote.title || '未命名笔记') + ' · 云端副本' });
      }
    })();
  }

  listVersions(noteId) {
    const note = this.findById(noteId);
    if (!note) throw new Error('笔记不存在');
    const versions = this.getDB().prepare(`SELECT id, created_at,
      json_extract(snapshot, '$.title') AS title,
      json_extract(snapshot, '$.source') AS source,
      length(json_extract(snapshot, '$.content')) AS length
      FROM note_versions WHERE note_id = ? ORDER BY id DESC`).all(noteId);
    const settings = new SettingDAO();
    const policy = {
      enabled: settings.get('noteHistoryEnabled')?.value ?? false,
      intervalSeconds: settings.get('noteHistoryIntervalSeconds')?.value ?? 60,
      limit: settings.get('noteHistoryLimit')?.value ?? 50,
    };
    return { versions, revision: historyRevision(note), policy };
  }

  getVersion(noteId, versionId) {
    const row = this.getDB().prepare('SELECT * FROM note_versions WHERE note_id = ? AND id = ?').get(noteId, versionId);
    if (!row) throw new Error('历史版本不存在');
    return { id: row.id, created_at: row.created_at, ...JSON.parse(row.snapshot) };
  }

  restoreVersion(noteId, versionId, revision) {
    return this.getDB().transaction(() => {
      const current = this.findById(noteId);
      if (!current) throw new Error('笔记不存在');
      if (historyRevision(current) !== revision) throw new Error('笔记已更新，请重新打开历史版本后再恢复');
      const saved = this.getVersion(noteId, versionId);
      this.getDB().prepare('INSERT INTO note_versions(note_id, snapshot, created_at) VALUES(?, ?, ?)')
        .run(noteId, JSON.stringify(historySnapshot(current)), Date.now());
      return this.updateInTransaction(noteId, historySnapshot(saved));
    })();
  }

  /**
   * 标签使用次数由「未删除笔记」实时重算，而不是逐次加减：
   * 以前创建时会重复计数、删除到回收站时不扣减，导致只存在于已删除笔记里的标签
   * 仍出现在标签筛选、补全和 AI 标签库里。
   */
  syncTagUsage() {
    try {
      this.tagService.tagDAO.recalculateTagUsage();
    } catch (error) {
      console.warn('[NoteDAO] 重算标签使用次数失败:', error.message);
    }
  }

  /**
   * 创建新笔记
   * @param {object} noteData - 笔记数据
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  create(noteData: Record<string, any>, options: Record<string, any> = {}) {
    return this.getDB().transaction(() => this.createInTransaction(noteData, options))();
  }

  createInTransaction(noteData, options: Record<string, any> = {}) {
    const { skipChangeLog = false } = options;
    const db = this.getDB();
    const { 
      id, // 支持指定 ID（UUID 同步时需要）
      sync_id, // 同步 ID（跨设备唯一标识）
      title = '', 
      content = '', 
      tags = '', 
      category = 'default',
      note_type = 'markdown', // 新增：笔记类型
      created_at,
      updated_at
    } = noteData;
    
    // 自动生成 sync_id（如果未提供）
    const finalSyncId = sync_id || crypto.randomUUID();
    
    // 在任何数据库写入之前验证序列化，失败时不能留下半条笔记。
    const serializedMeta = noteData.meta === undefined ? undefined : serializeMeta(noteData.meta);
    let result;
    if (id) {
      // 如果指定了 ID（从远程同步），使用 INSERT OR REPLACE
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO notes (id, sync_id, title, content, tags, category, note_type, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 
          COALESCE((SELECT created_at FROM notes WHERE id = ?), COALESCE(?, CURRENT_TIMESTAMP)),
          COALESCE(?, CURRENT_TIMESTAMP))
      `);
      result = stmt.run(id, finalSyncId, title, content, tags, category, note_type, id, created_at, updated_at);
      result.lastInsertRowid = id;
    } else {
      const stmt = db.prepare(`
        INSERT INTO notes (sync_id, title, content, tags, category, note_type, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), COALESCE(?, CURRENT_TIMESTAMP))
      `);
      result = stmt.run(finalSyncId, title, content, tags, category, note_type, created_at, updated_at);
    }
    
    if (noteData.is_pinned !== undefined || noteData.is_favorite !== undefined) {
      db.prepare('UPDATE notes SET is_pinned = ?, is_favorite = ? WHERE id = ?')
        .run(noteData.is_pinned ? 1 : 0, noteData.is_favorite ? 1 : 0, result.lastInsertRowid);
    }
    if (tags) this.syncTagUsage();

    if (noteData.meta !== undefined && noteData.meta !== null) {
      db.prepare('UPDATE notes SET meta = ? WHERE id = ?').run(serializedMeta, result.lastInsertRowid);
    }
    
    const note = this.findById(result.lastInsertRowid) || this.findByIdIncludeDeleted(result.lastInsertRowid);
    
    // 记录变更日志（同步来源的操作不记录，防止无限循环）
    if (!skipChangeLog) {
      this.changeLog.logChange('note', note, 'create');
    }
    
    return note;
  }

  /**
   * 根据ID查找笔记
   */
  findById(id: number | string) {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM notes 
      WHERE id = ? AND is_deleted = 0
    `);
    
    return stmt.get(id) as NoteRow | undefined;
  }

  /**
   * 根据 sync_id 查找笔记
   * @param {string} syncId - 同步 ID
   */
  findBySyncId(syncId: string) {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM notes 
      WHERE sync_id = ? AND is_deleted = 0
    `);
    return stmt.get(syncId) as NoteRow | undefined;
  }

  /**
   * 根据 sync_id 查找笔记（包括已删除）
   * @param {string} syncId - 同步 ID
   */
  findBySyncIdIncludeDeleted(syncId: string) {
    const db = this.getDB();
    const stmt = db.prepare('SELECT * FROM notes WHERE sync_id = ?');
    return stmt.get(syncId) as NoteRow | undefined;
  }

  /**
   * 根据ID查找笔记(包括已删除)
   */
  findByIdIncludeDeleted(id: number | string) {
    const db = this.getDB();
    const stmt = db.prepare('SELECT * FROM notes WHERE id = ?');
    return stmt.get(id) as NoteRow | undefined;
  }

  /**
   * 更新笔记
   * @param {number|string} id - 笔记 ID
   * @param {object} noteData - 笔记数据
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  update(id: number | string, noteData: Record<string, any>, options: Record<string, any> = {}) {
    return this.getDB().transaction(() => this.updateInTransaction(id, noteData, options))();
  }

  updateInTransaction(id, noteData, options: Record<string, any> = {}) {
    const { skipChangeLog = false, includeLocked = true } = options;
    const db = this.getDB();
    const { title, content, tags, category, is_pinned, is_favorite, is_deleted, deleted_at, note_type, updated_at, created_at } = noteData;
    if (!includeLocked && (isLockedContent(content) || isLockedNote(this.findByIdIncludeDeleted(id)))) return null;

    const updates = [];
    const values = [];

    if (title !== undefined) {
      updates.push('title = ?');
      values.push(title);
    }

    if (content !== undefined) {
      updates.push('content = ?');
      values.push(content);
    }

    if (tags !== undefined) {
      updates.push('tags = ?');
      values.push(tags);
    }

    if (category !== undefined) {
      updates.push('category = ?');
      values.push(category);
    }

    // 创建时间（已由 NoteService 校验并转成 UTC 的 SQLite 时间格式）
    if (created_at !== undefined && created_at !== null) {
      updates.push('created_at = ?');
      values.push(created_at);
    }

    if (note_type !== undefined) {
      updates.push('note_type = ?');
      values.push(note_type);
    }

    if (noteData.meta !== undefined) {
      updates.push('meta = ?');
      values.push(serializeMeta(noteData.meta));
    }

    if (is_pinned !== undefined) {
      updates.push('is_pinned = ?');
      values.push(is_pinned ? 1 : 0);
    }

    if (is_favorite !== undefined) {
      updates.push('is_favorite = ?');
      values.push(is_favorite ? 1 : 0);
    }

    if (is_deleted !== undefined) {
      updates.push('is_deleted = ?');
      values.push(is_deleted ? 1 : 0);
      
      // 处理 deleted_at
      if (is_deleted) {
        updates.push('deleted_at = CURRENT_TIMESTAMP');
      } else {
        updates.push('deleted_at = NULL');
      }
    } else if (deleted_at !== undefined) {
      updates.push('deleted_at = ?');
      values.push(deleted_at);
    }

    if (updates.length === 0) {
      return this.findById(id);
    }

    // updated_at 处理策略：
    // - 显式传入有效值 → 使用该值
    // - 同步场景 (skipChangeLog=true) 但未传/传了无效值 → 不修改 updated_at，保持原值
    //   （避免同步路径下因字段缺失而把 updated_at 误覆盖为 CURRENT_TIMESTAMP）
    // - 自动保存相同内容、置顶、收藏和标签变动不刷新正文编辑时间。
    if (updated_at !== undefined && updated_at !== null) {
      updates.push('updated_at = ?');
      values.push(updated_at);
    } else if (!skipChangeLog) {
      const fields = Object.entries({ title, content, note_type }).filter(([, value]) => value !== undefined);
      if (fields.length) {
        const changed = fields.map(([key]) => key + ' IS NOT ?').join(' OR ');
        updates.push('updated_at = CASE WHEN ' + changed + ' THEN CURRENT_TIMESTAMP ELSE updated_at END');
        values.push(...fields.map(([, value]) => value));
      }
    }
    values.push(id);

    // 标签或删除状态真的变了才重算标签次数（自动保存每次都会带上 tags）
    const before = (tags !== undefined || is_deleted !== undefined)
      ? db.prepare('SELECT tags, is_deleted FROM notes WHERE id = ?').get(id)
      : null;

    const stmt = db.prepare(`
      UPDATE notes
      SET ${updates.join(', ')}
      WHERE id = ?${skipChangeLog ? '' : ' AND is_deleted = 0'}
    `);

    const changed = stmt.run(...values).changes > 0;
    if (changed && before && (
      (tags !== undefined && String(before.tags || '') !== String(tags || ''))
      || (is_deleted !== undefined && Boolean(before.is_deleted) !== Boolean(is_deleted))
    )) {
      this.syncTagUsage();
    }

    // 获取更新后的完整笔记数据（包含 sync_id）
    const updatedNote = this.findById(id);

    // 记录变更日志（同步来源的操作不记录，防止无限循环）
    if (!skipChangeLog && updatedNote) {
      this.changeLog.logChange('note', updatedNote, 'update');
    }

    return updatedNote;
  }

  /**
   * 软删除笔记
   * @param {number|string} id - 笔记 ID
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  softDelete(id: number | string, options: Record<string, any> = {}) {
    const { skipChangeLog = false, includeLocked = true } = options;
    const db = this.getDB();
    
    // 先获取完整实体数据（包含 sync_id），用于记录变更日志
    const noteBeforeDelete = this.findByIdIncludeDeleted(id);
    
    const stmt = db.prepare(`
      UPDATE notes 
      SET is_deleted = 1, deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?${includeLocked ? '' : ` AND ${unlockedNoteSql}`}
    `);
    
    const result = stmt.run(id).changes > 0;
    if (result && !options.skipTagSync) this.syncTagUsage();
    
    if (result && !skipChangeLog && noteBeforeDelete) {
      // 记录变更日志（同步来源的操作不记录，防止无限循环）
      this.changeLog.logChange('note', noteBeforeDelete, 'delete');
    }
    
    return result;
  }

  /**
   * 恢复已删除的笔记
   * @param {number|string} id - 笔记 ID
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  restore(id: number | string, options: Record<string, any> = {}) {
    const { skipChangeLog = false } = options;
    const db = this.getDB();
    const stmt = db.prepare(`
      UPDATE notes 
      SET is_deleted = 0, deleted_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    
    const result = stmt.run(id).changes > 0;
    if (result && !options.skipTagSync) this.syncTagUsage();
    
    if (result && !skipChangeLog) {
      // 获取恢复后的完整实体数据（包含 sync_id）
      const restoredNote = this.findById(id);
      // 记录变更日志（同步来源的操作不记录，防止无限循环）
      this.changeLog.logChange('note', restoredNote, 'restore');
    }
    
    return result;
  }

  /**
   * 永久删除笔记
   */
  hardDelete(id, options: Record<string, any> = {}) {
    const db = this.getDB();
    // 记下被永久删除的 sync_id：同步据此把删除推到云端，否则会把云端那份当成别的设备新建的笔记下载回来。
    // 不能靠"本地没有、同步缓存里有"来推断——下载失败的笔记也是这种状态，会被误删到所有设备
    const row = db.prepare('SELECT sync_id FROM notes WHERE id = ?').get(id);
    if (row?.sync_id) NoteDAO.recordPurge(db, row.sync_id);
    const stmt = db.prepare('DELETE FROM notes WHERE id = ?');
    const result = stmt.run(id).changes > 0;
    if (result && !options.skipTagSync) this.syncTagUsage();
    return result;
  }

  static ensurePurgeTable(db) {
    db.exec('CREATE TABLE IF NOT EXISTS note_purges (sync_id TEXT PRIMARY KEY, purged_at INTEGER NOT NULL)');
  }

  static recordPurge(db, syncId) {
    NoteDAO.ensurePurgeTable(db);
    db.prepare('INSERT OR REPLACE INTO note_purges (sync_id, purged_at) VALUES (?, ?)').run(String(syncId), Date.now());
  }

  /** 本机永久删除过、删除还没同步出去的笔记 sync_id */
  getPurgedSyncIds() {
    const db = this.getDB();
    NoteDAO.ensurePurgeTable(db);
    return new Set(db.prepare('SELECT sync_id FROM note_purges').all().map((row) => row.sync_id));
  }

  clearPurges(syncIds) {
    if (!syncIds?.length) return;
    const db = this.getDB();
    NoteDAO.ensurePurgeTable(db);
    const del = db.prepare('DELETE FROM note_purges WHERE sync_id = ?');
    db.transaction(() => { for (const id of syncIds) del.run(String(id)); })();
  }

  /** 回收站里所有笔记的 id */
  findDeletedIds() {
    return this.getDB().prepare('SELECT id FROM notes WHERE is_deleted = 1').all().map((row) => row.id);
  }

  searchForAgent({ keywords, phrase, limit, page }) {
    const offset = (page - 1) * limit;
    if (!keywords.length || !Number.isSafeInteger(offset)) return [];
    const db = this.getDB();
    enableAgentSearch(db);
    // Keep only IDs and sort keys in the scored set, then fetch bodies for this page.
    return db.prepare(`
      WITH scored AS MATERIALIZED (
        SELECT id, updated_at, agent_note_score(title, content, ?, ?) AS score
        FROM notes
        WHERE is_deleted = 0 AND ${unlockedNoteSql}
      ), page AS (
        SELECT id, score FROM scored WHERE score > 0
        ORDER BY score DESC, updated_at DESC, id DESC
        LIMIT ? OFFSET ?
      )
      SELECT notes.* FROM page JOIN notes ON notes.id = page.id
      ORDER BY page.score DESC, notes.updated_at DESC, notes.id DESC
    `).all(phrase, JSON.stringify(keywords), limit, offset);
  }

  /** 列表的筛选和排序条件 */
  listQuery(options: Record<string, any> = {}) {
    let {
      category = null,
      tags = null,
      search = null,
      sortBy = 'updated_at',
      sortOrder = 'DESC',
      includeDeleted = false,
      includeLocked = true,
      pinnedFirst = true
    } = options;

    // 防止 SQL 注入：白名单校验
    if (!['updated_at', 'created_at', 'title'].includes(sortBy)) sortBy = 'updated_at';
    if (!['ASC', 'DESC'].includes(sortOrder.toUpperCase())) sortOrder = 'DESC';

    const conditions = [];
    const params: Record<string, unknown> = {};
    if (!includeDeleted) conditions.push('is_deleted = 0');
    if (!includeLocked) conditions.push(unlockedNoteSql);
    if (category) {
      conditions.push('category = @category');
      params.category = category;
    }
    if (tags && tags.length > 0) {
      conditions.push(`(${tags.map((_, i) => `tags LIKE @tag${i}`).join(' OR ')})`);
      tags.forEach((tag, i) => { params[`tag${i}`] = `%${tag}%`; });
    }
    if (search) {
      enableTextSearch(this.getDB());
      conditions.push(`(title LIKE @like OR ${CONTENT_MATCH} OR ${SPEECH_MATCH})`);
      Object.assign(params, textSearchParams(search, options.canvasHits));
    }
    return {
      where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
      order: `ORDER BY ${pinnedFirst ? 'is_pinned DESC, ' : ''}${sortBy} ${sortOrder}, id ${sortOrder}`,
      params
    };
  }

  /**
   * 列表用不到画布正文（一份常有几百 KB）：读成 NULL，由 canvas_bytes 标出。上锁的画布不是 JSON，照常返回密文
   */
  listColumns(omitCanvasContent) {
    if (!omitCanvasContent) return '*';
    const omitted = `note_type = 'whiteboard' AND substr(content, 1, 1) = '{' AND id NOT IN (SELECT value FROM json_each(@fullContentIds))`;
    const names = this.getDB().pragma('table_info(notes)').map(({ name }) => name).filter((name) => name !== 'content');
    return `${names.join(', ')},
      CASE WHEN ${omitted} THEN NULL ELSE content END AS content,
      CASE WHEN ${omitted} THEN octet_length(content) END AS canvas_bytes`;
  }

  /**
   * 获取所有笔记（分页）
   */
  findAll(options: Record<string, any> = {}) {
    const db = this.getDB();
    const { page = 1, limit = 50, omitCanvasContent = false, fullContentIds = [] } = options;
    const { where, order, params } = this.listQuery(options);
    const notes = db.prepare(`
      SELECT ${this.listColumns(omitCanvasContent)} FROM notes
      ${where}
      ${order}
      LIMIT @limit OFFSET @offset
    `).all({
      ...params,
      ...(omitCanvasContent && { fullContentIds: JSON.stringify(fullContentIds) }),
      limit,
      offset: (page - 1) * limit
    });
    const { total } = db.prepare(`SELECT COUNT(*) as total FROM notes ${where}`).get(params);

    return {
      notes,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  /**
   * 列表的增量读取：给出完整顺序，只带上调用方手里没有或已经过期的笔记。
   * 每次刷新、搜索都重读全部正文的话，几千篇笔记会让主进程停几百毫秒。
   *
   * @param {object} options 筛选条件同 findAll；query 为全文搜索（按相关度排序，最多 limit 条）
   * @param {{ epoch?: string, revisions?: Record<number, number> }} options.known 调用方手里的笔记和它们的修订号
   */
  findChanged({ known = {}, fullContentIds = [], ids, query = '', limit = 2000, ...options }: { known?: Record<string, any>; fullContentIds?: any[]; ids?: any; query?: string; limit?: any; [key: string]: any } = {}) {
    const db = this.getDB();
    return db.transaction(() => {
      const epoch = epochOf(db);
      let rows;
      if (Array.isArray(ids)) {
        rows = db.prepare(`
          SELECT notes.id, ${REVISION} AS revision FROM json_each(?) requested
          JOIN notes ON notes.id = requested.value WHERE notes.is_deleted = 0
          GROUP BY notes.id ORDER BY min(requested.key)
        `).all(JSON.stringify(ids));
      } else if (query) {
        rows = this.searchRows(`id, ${REVISION} AS revision`, query, { ...options, limit });
      } else {
        const { where, order, params } = this.listQuery(options);
        rows = db.prepare(`SELECT id, ${REVISION} AS revision FROM notes ${where} ${order}`).all(params);
      }
      const revisions = known.epoch === epoch ? known.revisions || {} : {};
      const changed = rows.filter(({ id, revision }) => revisions[id] !== (revision ?? 0)).map(({ id }) => id);
      const selection = Array.isArray(ids)
        ? 'JOIN (SELECT key AS position, value AS requested_id FROM json_each(@ids)) requested ON notes.id = requested.requested_id ORDER BY requested.position'
        : 'WHERE id IN (SELECT value FROM json_each(@ids))';
      return {
        epoch,
        order: rows.map(({ id, revision }) => [id, revision ?? 0]),
        notes: db.prepare(`SELECT ${this.listColumns(true)} FROM notes ${selection}`)
          .all({ ids: JSON.stringify(changed), fullContentIds: JSON.stringify(fullContentIds) })
      };
    })();
  }

  /**
   * 获取置顶笔记
   */
  findPinned() {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM notes 
      WHERE is_pinned = 1 AND is_deleted = 0
      ORDER BY updated_at DESC
    `);
    
    return stmt.all();
  }

  /**
   * 获取已删除的笔记
   */
  findDeleted(options: Record<string, any> = {}) {
    const { page = 1, limit = 50 } = options;
    const offset = (page - 1) * limit;
    
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM notes 
      WHERE is_deleted = 1
      ORDER BY deleted_at DESC
      LIMIT ? OFFSET ?
    `);
    
    const notes = stmt.all(limit, offset);
    
    // 获取总数
    const countStmt = db.prepare('SELECT COUNT(*) as total FROM notes WHERE is_deleted = 1');
    const { total } = countStmt.get();
    
    return {
      notes,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  /**
   * 按分类统计笔记数量
   */
  countByCategory() {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT category, COUNT(*) as count 
      FROM notes 
      WHERE is_deleted = 0
      GROUP BY category
      ORDER BY count DESC
    `);
    
    return stmt.all();
  }

  /**
   * 获取最近修改的笔记
   */
  findRecent(limit = 10) {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM notes 
      WHERE is_deleted = 0
      ORDER BY updated_at DESC
      LIMIT ?
    `);
    
    return stmt.all(limit);
  }

  /**
   * 搜索笔记
   */
  search(query, options: Record<string, any> = {}) {
    return this.searchRows('notes.*', query, options);
  }

  /** 画布的修订号；给出 ids 时只看这些 */
  canvasRevisions(ids = null) {
    return this.getDB().prepare(`SELECT id, ${REVISION} AS revision FROM notes
      WHERE note_type = 'whiteboard' AND ${ids ? 'id IN (SELECT value FROM json_each(?))' : 'is_deleted = 0'}`)
      .all(...(ids ? [JSON.stringify(ids)] : []));
  }

  /** 按相关度排序：标题 > 正文 > 标签 > 录音转写 */
  searchRows(columns, query, { limit = 50, category = null, includeLocked = true, canvasHits }: { limit?: any; category?: any; includeLocked?: boolean; canvasHits?: any } = {}) {
    const db = this.getDB();
    enableTextSearch(db);
    return db.prepare(`
      WITH scored AS MATERIALIZED (
        SELECT id AS hit, CASE
          WHEN title LIKE @like THEN 3
          WHEN ${CONTENT_MATCH} THEN 2
          WHEN tags LIKE @like THEN 1
          WHEN ${SPEECH_MATCH} THEN 0
        END AS relevance
        FROM notes
        WHERE is_deleted = 0 ${includeLocked ? '' : `AND ${unlockedNoteSql}`} ${category ? 'AND category = @category' : ''}
      )
      SELECT ${columns}, relevance FROM scored JOIN notes ON notes.id = hit
      WHERE relevance IS NOT NULL
      ORDER BY relevance DESC, updated_at DESC LIMIT @limit
    `).all({ ...textSearchParams(query, canvasHits), ...(category && { category }), limit });
  }

  /**
   * 切换笔记置顶状态
   */
  togglePin(id) {
    const db = this.getDB();
    const note = this.findById(id);
    if (!note) {
      return null;
    }
    
    const newPinnedState = note.is_pinned ? 0 : 1;
    const stmt = db.prepare(`
      UPDATE notes 
      SET is_pinned = ?
      WHERE id = ?
    `);
    
    stmt.run(newPinnedState, id);
    return this.findById(id);
  }

  /**
   * 批量操作
   */
  batchUpdate(ids, updates) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      for (const id of ids) {
        this.update(id, updates);
      }
    });
    
    return transaction();
  }

  /**
   * 批量删除
   */
  batchDelete(ids) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      for (const id of ids) {
        this.softDelete(id, { skipTagSync: true });
      }
      this.syncTagUsage();
    });
    
    return transaction();
  }

  /**
   * 批量恢复
   */
  batchRestore(ids) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      for (const id of ids) {
        this.restore(id, { skipTagSync: true });
      }
      this.syncTagUsage();
    });
    
    return transaction();
  }

  /**
   * 批量永久删除
   */
  batchHardDelete(ids) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      for (const id of ids) {
        this.hardDelete(id, { skipTagSync: true });
      }
      this.syncTagUsage();
    });
    
    return transaction();
  }



  /**
   * 获取统计信息
   */
  getStats() {
    const db = this.getDB();
    
    const totalStmt = db.prepare('SELECT COUNT(*) as total FROM notes WHERE is_deleted = 0');
    const pinnedStmt = db.prepare('SELECT COUNT(*) as pinned FROM notes WHERE is_pinned = 1 AND is_deleted = 0');
    const deletedStmt = db.prepare('SELECT COUNT(*) as deleted FROM notes WHERE is_deleted = 1');
    const categoriesStmt = db.prepare('SELECT COUNT(DISTINCT category) as categories FROM notes WHERE is_deleted = 0');
    
    return {
      total: totalStmt.get().total,
      pinned: pinnedStmt.get().pinned,
      deleted: deletedStmt.get().deleted,
      categories: categoriesStmt.get().categories
    };
  }
}

export = NoteDAO;
