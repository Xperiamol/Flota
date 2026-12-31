/**
 * Flota v3.0 原子化同步系统 - 存储适配器
 *
 * 提供统一的本地数据访问接口，支持原子化读写
 */

import utilModule = require('util')
const { isDeepStrictEqual } = utilModule;
import NoteDAO = require('../../dao/NoteDAO');
import TodoDAO = require('../../dao/TodoDAO');
import DatabaseManager = require('../../dao/DatabaseManager');
import RepeatUtils = require('../../utils/repeatUtils');
import hashUtils = require('./utils/hash');
import nativeCoreModule = require('../nativeCore')
const { noteHash, noteHashes } = nativeCoreModule;
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule;

// AI / 联网搜索的“连接配置”与本机 API Key 成对使用，必须留在本机：
// 否则一台没配置 AI 的设备（新装、移动端）写入的默认 ai_enabled=false 时间戳更新，
// 会经同步把其他设备的 AI 功能“莫名其妙”关掉，或把 provider/model 换成与本机密钥不匹配的值。
const DEVICE_LOCAL_SETTING_KEYS = new Set([
  'ai_enabled',
  'retrieval_index_enabled',
  'ai_provider',
  'ai_api_url',
  'ai_api_format',
  'ai_model',
  'ai_temperature_enabled',
  'ai_automations',
  'desktop_widgets',
  'desktop_widgets_restore',
  'vault_in_use',
  'ai_vision_enabled',
  'web_search_enabled',
  'web_search_provider',
  'web_search_api_url',
  'ai_api_key',
  'web_search_api_key',
  'stt_volc_token',
  'stt_enabled', 'stt_provider', 'stt_language', 'stt_volc_appid', 'stt_volc_resource_id',
  'caldav_password',
  'google_calendar_access_token',
  'google_calendar_refresh_token',
  // 只对本机有意义：代理地址同步到没开代理的设备后，那台设备连同步本身都走不通（axios 读 HTTPS_PROXY），
  // 也就收不到改回来的设置
  'proxy_enabled',
  'proxy_protocol',
  'proxy_host',
  'proxy_port',
  'proxy_username',
  'window_x',
  'window_y',
  'window_width',
  'window_height',
  'autolaunch',
  'mcpenabled',
  'trash_retention_since',
  'language_auto_fixed',
  'google_calendar_expiry_date',
  'google_calendar_last_sync',
]);

const isDeviceLocalSettingKey = (key) => {
  const normalized = String(key || '').trim().toLowerCase();
  if (!normalized) return false;
  if (DEVICE_LOCAL_SETTING_KEYS.has(normalized)) return true;
  return normalized.endsWith('_api_key') ||
    normalized.endsWith('_password') ||
    normalized.endsWith('_access_token') ||
    normalized.endsWith('_refresh_token') ||
    normalized.endsWith('_secret') ||
    normalized.endsWith('_credential');
};

const isSyncableSetting = (key: string, rawValue: unknown = '') =>
  !isDeviceLocalSettingKey(key) &&
  // 任何版本的本机密文（enc:v1 钥匙串、enc:v2 本机密钥）只在本机可解，绝不同步
  !(typeof rawValue === 'string' && /^enc:v\d+:/.test(rawValue));

/**
 * 存储适配器类
 *
 * 负责桥接数据库 DAO 层和同步引擎
 */
class StorageAdapter {
  dbManager: ReturnType<typeof DatabaseManager.getInstance>
  db: any
  noteDAO: NoteDAO
  todoDAO: TodoDAO
  _notesCache: Map<any, any>
  _entries: any

  constructor() {
    this.dbManager = DatabaseManager.getInstance();
    this.db = this.dbManager.getDatabase();
    this.noteDAO = new (NoteDAO as new (dbManager?: unknown) => NoteDAO)(this.dbManager);
    this.todoDAO = new (TodoDAO as new (dbManager?: unknown) => TodoDAO)(this.dbManager);
    // 数据库 id → { revision, meta, hash }。只留元数据和指纹：正文常驻内存的话，几千篇笔记就是几十到上百 MB
    this._notesCache = new Map();
    // getAllNotes 交出去的笔记 → 它的缓存条目
    this._entries = new WeakMap();
  }

  // 只锁住同步锁文件的短暂变更，网络请求不在 SQLite 事务内。
  withSyncLockTransaction(callback) {
    return this.db.transaction(callback).immediate();
  }

  isSyncableSetting(key: string, value: unknown = '') {
    return isSyncableSetting(key, value);
  }

  /** 正文里提到录音的笔记，录音同步只需要这些 */
  getContentsWithAudio() {
    return this.db.prepare("SELECT content FROM notes WHERE is_deleted = 0 AND instr(content, 'audio/') > 0").pluck().all();
  }

  invalidateNoteCache() {
    this._notesCache.clear();
  }

  /** 没变过的笔记先不读正文，用到时才读。期间改过就不能再当成那次快照的内容 */
  lazyNote(dbId, { revision, meta }) {
    const load = () => {
      const row = this.db.prepare(`SELECT n.content, COALESCE(r.revision, 0) AS revision
        FROM notes n LEFT JOIN sync_note_revisions r ON n.id = r.note_id WHERE n.id = ?`).get(dbId);
      if (!row || row.revision !== revision) {
        throw Object.assign(new Error(tr('同步期间本地笔记已修改，保留本地内容并在下次同步重新合并')), { code: 'NOTE_CHANGED_DURING_SYNC' });
      }
      return row.content || '';
    };
    const note = { ...meta };
    Object.defineProperty(note, 'content', {
      enumerable: true,
      configurable: true,
      get() {
        const value = load();
        Object.defineProperty(note, 'content', { value, enumerable: true, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(note, 'content', { value, enumerable: true, configurable: true, writable: true });
      },
    });
    return note;
  }

  /** 分批读取新增或改过的笔记，在后台线程算指纹。首次同步要过一遍全部正文，一次读完会卡住界面 */
  async warmNoteCache() {
    const stale = this.db.prepare(`SELECT n.id, octet_length(n.content) AS bytes, COALESCE(r.revision, 0) AS revision
      FROM notes n LEFT JOIN sync_note_revisions r ON n.id = r.note_id`).all()
      .filter(({ id, revision }) => this._notesCache.get(id)?.revision !== revision);
    const read = this.db.prepare(`SELECT n.*, COALESCE(r.revision, 0) AS revision
      FROM notes n LEFT JOIN sync_note_revisions r ON n.id = r.note_id WHERE n.id = ?`);
    while (stale.length) {
      const batch = [];
      for (let bytes = 0; stale.length && bytes < 1024 * 1024 && batch.length < 200;) {
        const next = stale.pop();
        bytes += next.bytes || 0;
        const row = read.get(next.id);
        if (row) batch.push({ id: row.id, revision: row.revision, note: this.normalizeNote(row) });
      }
      const hashes = await noteHashes(batch.map(({ note }) => ({ noteType: note.note_type, title: note.title, content: note.content })));
      batch.forEach(({ id, revision, note: { content, ...meta } }, i) => {
        this._notesCache.set(id, { revision, meta, hash: hashes[i] });
      });
    }
  }

  /**
   * 获取所有笔记（包括画布），按 sync_id 索引
   *
   * @param {boolean} [includeDeleted=true] - 是否包含已删除的项
   * @param {{ withContent?: boolean }} [options] - withContent：立刻读出全部正文。
   *   默认按需读；拿到之后还要长时间等网络的流程（首次初始化）要整份快照，不受期间编辑影响
   * @returns {Promise<Record<string, import('./types').NoteItem>>} sync_id -> NoteItem 映射
   */
  async getAllNotes(includeDeleted = true, { withContent = false }: { withContent?: boolean } = {}) {
    await this.warmNoteCache();
    // 元数据与变化正文必须来自同一事务快照。
    return this.db.transaction(() => {
      const rows = this.db.prepare(`SELECT n.id, n.is_deleted, COALESCE(r.revision, 0) AS revision
        FROM notes n LEFT JOIN sync_note_revisions r ON n.id = r.note_id`).all();
      const getNote = this.db.prepare('SELECT * FROM notes WHERE id = ?');
      const liveIds = new Set();
      const notesMap: Record<string, Record<string, any>> = {};
      for (const row of rows) {
        liveIds.add(row.id);
        let entry = this._notesCache.get(row.id);
        let note;
        if (entry?.revision !== row.revision) {
          note = this.normalizeNote(getNote.get(row.id));
          const { content, ...meta } = note;
          entry = { revision: row.revision, meta, hash: null };
          this._notesCache.set(row.id, entry);
        }
        if (includeDeleted || !row.is_deleted) {
          note ||= withContent ? this.normalizeNote(getNote.get(row.id)) : this.lazyNote(row.id, entry);
          this._entries.set(note, entry);
          notesMap[note.id] = note;
        }
      }
      for (const id of this._notesCache.keys()) {
        if (!liveIds.has(id)) this._notesCache.delete(id);
      }
      return notesMap;
    })();
  }

  /**
   * 根据 sync_id 获取单个笔记
   *
   * @param {string} syncId - sync_id
   * @param {boolean} [includeDeleted=true] - 是否包含已删除的项
   * @returns {Promise<import('./types').NoteItem|null>} 笔记数据
   */
  getNoteById(syncId: string, includeDeleted = true) {
    // 先尝试通过 sync_id 查找
    let query = includeDeleted
      ? `SELECT * FROM notes WHERE sync_id = ?`
      : `SELECT * FROM notes WHERE sync_id = ? AND is_deleted = 0`;

    let row = this.db.prepare(query).get(syncId);

    // 如果没找到，尝试通过数字 id 查找（兼容旧数据）
    if (!row) {
      query = includeDeleted
        ? `SELECT * FROM notes WHERE id = ?`
        : `SELECT * FROM notes WHERE id = ? AND is_deleted = 0`;
      row = this.db.prepare(query).get(syncId);
    }

    return row ? this.normalizeNote(row) : null;
  }

  /**
   * 获取所有待办事项，按 sync_id 索引
   *
   * @param {boolean} [includeDeleted=true] - 是否包含已删除的项
   * @returns {Promise<Record<string, import('./types').TodoItem>>} sync_id -> TodoItem 映射
   */
  async getAllTodos(includeDeleted = true) {
    const query = includeDeleted
      ? `SELECT * FROM todos ORDER BY updated_at DESC`
      : `SELECT * FROM todos WHERE is_deleted = 0 ORDER BY updated_at DESC`;

    const rows = this.db.prepare(query).all();

    const todosMap: Record<string, Record<string, any>> = {};
    for (const row of rows) {
      const syncId = row.sync_id || row.id.toString();
      todosMap[syncId] = this.normalizeTodo(row);
    }

    return todosMap;
  }

  /**
   * 根据 sync_id 获取单个待办
   *
   * @param {string} syncId - sync_id
   * @param {boolean} [includeDeleted=true] - 是否包含已删除的项
   * @returns {Promise<import('./types').TodoItem|null>} 待办数据
   */
  getTodoById(syncId: string, includeDeleted = true) {
    const query = includeDeleted
      ? `SELECT * FROM todos WHERE sync_id = ?`
      : `SELECT * FROM todos WHERE sync_id = ? AND is_deleted = 0`;

    const row = this.db.prepare(query).get(syncId);
    return row ? this.normalizeTodo(row) : null;
  }

  /**
   * 获取所有设置
   *
   * @returns {Promise<import('./types').SettingsData>} 设置数据
   */
  async getAllSettings() {
    const query = `SELECT key, value, type FROM settings`;
    const rows = this.db.prepare(query).all();

    const settings: Record<string, any> = {};
    for (const row of rows) {
      if (!isSyncableSetting(row.key, row.value)) continue;
      settings[row.key] = this.parseSettingValue(row.value, row.type, row.key);
    }

    return settings;
  }

  /**
   * 创建或更新笔记（原子操作）
   *
   * @param {import('./types').NoteItem} noteData - 笔记数据
   * @param {boolean} [skipChangeLog=true] - 是否跳过变更日志（同步时必须跳过）
   * @returns {Promise<void>}
   */
  async upsertNote(noteData, skipChangeLog = true, expectedLocal = undefined) {
    // 同步读取、比较、写入之间不让出事件循环，防止下载期间的新编辑被覆盖。
    const existing = this.getNoteById(noteData.id, true);
    if (expectedLocal !== undefined && !isDeepStrictEqual(existing, expectedLocal)) {
      throw new Error(tr('下载期间本地笔记已修改，保留本地内容并在下次同步重新合并'));
    }

    if (existing) {
      // 更新
      await this.noteDAO.update(
        existing.db_id || existing.id,
        {
          title: noteData.title,
          content: noteData.content,
          note_type: noteData.note_type,
          tags: noteData.tags,
          category: noteData.category,
          is_pinned: noteData.is_pinned,
          is_favorite: noteData.is_favorite || 0,
          is_deleted: noteData.is_deleted || 0,
          deleted_at: noteData.deleted_at,
          updated_at: existing.content === noteData.content && existing.title === noteData.title &&
            existing.note_type === noteData.note_type && !existing.is_deleted && !noteData.is_deleted
            ? undefined : this.toSQLiteDateTime(noteData.updated_at),
          ...(noteData.meta !== undefined ? { meta: noteData.meta } : {}),
        },
        { skipChangeLog }
      );
    } else {
      // 创建
      await this.noteDAO.create(
        {
          sync_id: noteData.id,
          title: noteData.title,
          content: noteData.content,
          note_type: noteData.note_type,
          tags: noteData.tags,
          category: noteData.category,
          is_pinned: noteData.is_pinned,
          is_favorite: noteData.is_favorite || 0,
          created_at: this.toSQLiteDateTime(noteData.created_at),
          updated_at: this.toSQLiteDateTime(noteData.updated_at),
          ...(noteData.meta ? { meta: noteData.meta } : {}),
        },
        { skipChangeLog }
      );
    }
  }

  /** 本机永久删除过的笔记 sync_id（删除还没推到云端） */
  getPurgedNoteIds() {
    return this.noteDAO.getPurgedSyncIds();
  }

  clearPurgedNoteIds(syncIds) {
    this.noteDAO.clearPurges(syncIds);
  }

  /**
   * 只更新笔记的元数据（标题、标签、置顶等），不改正文和 updated_at
   *
   * @param {string} syncId - sync_id
   * @param {{title?: string, tags?: string, category?: string, is_pinned?: number, is_favorite?: number}} meta
   * @returns {Promise<void>}
   */
  async updateNoteMeta(syncId: string, meta) {
    const existing = await this.getNoteById(syncId, true);
    if (!existing) return;
    await this.noteDAO.update(existing.db_id || existing.id, meta, { skipChangeLog: true });
  }

  /**
   * 创建或更新待办（原子操作）
   *
   * @param {import('./types').TodoItem} todoData - 待办数据
   * @param {boolean} [skipChangeLog=true] - 是否跳过变更日志
   * @returns {Promise<void>}
   */
  applyTodos(todos) {
    this.db.transaction(() => {
      for (const todo of todos) this.upsertTodo(todo, true);
    })();
  }

  upsertTodo(todoData, skipChangeLog = true) {
    const existing = this.getTodoById(todoData.id, true);

    // ── 逐条时间戳冲突解决 ──
    // global_todos 以整组时间戳决定 download/upload，多设备场景下
    // 某个 todo 被本地删除后，另一设备推送了更新的整组数据，
    // 导致下载覆盖本地删除。此处用逐条 updated_at 做二次仲裁。
    const cloudTime = this.parseTimestamp(todoData.updated_at);

    // 处理远端已删除 (is_deleted === 1)
    if (todoData.is_deleted === 1) {
      if (existing) {
        if (existing.is_deleted) {
          // 双方都已删除，跳过
          return;
        }
        // 远端删除 vs 本地存活 → 仅当远端更新时执行删除
        if (cloudTime >= existing.updated_at) {
          this.softDeleteTodo(todoData.id, skipChangeLog);
        }
        // 否则本地数据更新，保留本地存活版本
      }
      // 如果本地不存在且远程已删除，不需要创建（跳过）
      return;
    }

    // 远端未删除，但本地已删除 → 比较时间戳决定是否恢复
    if (existing && existing.is_deleted) {
      if (existing.updated_at >= cloudTime) {
        // 本地删除更新 → 保留删除状态，不恢复
        return;
      }
      // 云端 updated_at 更新 → 继续执行下方更新逻辑，恢复该条目
    }

    const isRecurring = existing?.repeat_type && existing.repeat_type !== 'none';
    const localCompletions = isRecurring ? RepeatUtils.parseCompletions(existing.completions) : [];
    const mergedCompletions = isRecurring
      ? RepeatUtils.mergeCompletions(localCompletions, RepeatUtils.parseCompletions(todoData.completions))
      : null;

    // 旧循环记录只能补充完成日期，普通字段仍由较新的版本决定。
    if (existing && !existing.is_deleted && existing.updated_at > cloudTime) {
      if (!mergedCompletions || mergedCompletions.length === new Set(localCompletions).size) return;
      const id = existing.db_id || existing.id;
      const updates: { completions: string; updated_at?: string } = { completions: JSON.stringify(mergedCompletions) };
      if (!skipChangeLog) updates.updated_at = this.todoDAO.findById(id).updated_at;
      this.todoDAO.update(id, updates, { skipChangeLog });
      return;
    }

    // 规范化数据：确保所有字段都是 SQLite 兼容的类型
    // undefined -> null, boolean -> 0/1, 确保数值类型正确
    const normalizedData = {
      content: todoData.content ?? '',
      description: todoData.description ?? '',
      tags: todoData.tags ?? '',
      is_completed: this.toSQLiteBoolean(todoData.done),
      due_date: todoData.due_date ?? null,
      end_date: todoData.end_date ?? null,
      focus_time_seconds: this.toSQLiteNumber(todoData.focus_time_seconds, 0),
      is_important: this.toSQLiteBoolean(todoData.is_important),
      is_urgent: this.toSQLiteBoolean(todoData.is_urgent),
      repeat_type: todoData.repeat_type ?? 'none',
      repeat_days: todoData.repeat_days ?? '',
      repeat_interval: this.toSQLiteNumber(todoData.repeat_interval, 1),
      next_due_date: todoData.next_due_date ?? null,
      is_recurring: this.toSQLiteBoolean(todoData.is_recurring),
      parent_todo_id: todoData.parent_todo_id ?? null,
      completions: todoData.completions ?? '[]',
      item_type: todoData.item_type ?? 'todo',
      has_time: this.toSQLiteBoolean(todoData.has_time),
      is_deleted: this.toSQLiteBoolean(todoData.is_deleted),
      completed_at: todoData.completed_at ? this.toSQLiteDateTime(todoData.completed_at) : null,
      updated_at: this.toSQLiteDateTime(todoData.updated_at),
    };

    if (existing) {

      if (mergedCompletions) normalizedData.completions = JSON.stringify(mergedCompletions);

      // 整表下载 todos.json 时跳过未变化的条目，避免对数千条相同记录执行无意义 UPDATE + SELECT
      if (skipChangeLog && this._isTodoUnchanged(existing, normalizedData)) {
        return;
      }

      // 更新
      this.todoDAO.update(
        existing.db_id || existing.id,
        normalizedData,
        { skipChangeLog }
      );
    } else {
      // 创建
      this.todoDAO.create(
        {
          sync_id: todoData.id,
          ...normalizedData,
          created_at: this.toSQLiteDateTime(todoData.created_at),
          updated_at: this.toSQLiteDateTime(todoData.updated_at),
        },
        { skipChangeLog }
      );
    }
  }

  _isTodoUnchanged(existing, next) {
    return existing.content === next.content &&
      existing.description === next.description &&
      existing.tags === next.tags &&
      (existing.done ? 1 : 0) === next.is_completed &&
      existing.due_date === next.due_date &&
      existing.end_date === next.end_date &&
      existing.focus_time_seconds === next.focus_time_seconds &&
      existing.is_important === next.is_important &&
      existing.is_urgent === next.is_urgent &&
      existing.repeat_type === next.repeat_type &&
      existing.repeat_days === next.repeat_days &&
      existing.repeat_interval === next.repeat_interval &&
      existing.next_due_date === next.next_due_date &&
      existing.is_recurring === next.is_recurring &&
      existing.parent_todo_id === next.parent_todo_id &&
      existing.completions === next.completions &&
      existing.item_type === next.item_type &&
      existing.has_time === next.has_time &&
      existing.is_deleted === next.is_deleted &&
      this.toSQLiteDateTime(existing.completed_at) === next.completed_at &&
      this.toSQLiteDateTime(existing.updated_at) === next.updated_at;
  }

  /**
   * 软删除笔记
   *
   * @param {string} syncId - sync_id
   * @param {boolean} [skipChangeLog=true] - 是否跳过变更日志
   * @param {object} [expectedLocal] - 扫描时的本地版本；之后又改过就不删，留给下一轮重新判断
   * @returns {Promise<void>}
   */
  async softDeleteNote(syncId: string, skipChangeLog = true, expectedLocal = undefined) {
    const existing = this.getNoteById(syncId, true);
    if (expectedLocal !== undefined && !isDeepStrictEqual(existing, expectedLocal)) {
      throw new Error(tr('下载期间本地笔记已修改，保留本地内容并在下次同步重新合并'));
    }
    if (existing) {
      await this.noteDAO.softDelete(existing.db_id || existing.id, { skipChangeLog });
    }
  }

  /**
   * 软删除待办
   *
   * @param {string} syncId - sync_id
   * @param {boolean} [skipChangeLog=true] - 是否跳过变更日志
   * @returns {Promise<void>}
   */
  softDeleteTodo(syncId: string, skipChangeLog = true) {
    const existing = this.getTodoById(syncId, true);
    if (existing) {
      this.todoDAO.softDelete(existing.db_id || existing.id, { skipChangeLog });
    }
  }

  /**
   * 清理软删除超过指定天数的待办事项（物理删除）
   *
   * @param {number} [keepDays=30] - 保留天数
   * @returns {Promise<number>} 删除条数
   */
  async purgeOldDeletedTodos(keepDays = 30) {
    return this.todoDAO.purgeOldDeleted(keepDays);
  }

  /**
   * 批量更新设置
   *
   * @param {import('./types').SettingsData} settings - 设置数据
   * @returns {Promise<void>}
   */
  async updateSettings(settings) {
    const upsertStmt = this.db.prepare(`
      INSERT INTO settings (key, value, type)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, type = excluded.type, updated_at = CURRENT_TIMESTAMP
      WHERE settings.value IS NOT excluded.value OR settings.type IS NOT excluded.type
    `);

    const transaction = this.db.transaction((entries) => {
      for (const [key, value] of entries) {
        if (!isSyncableSetting(key, value)) continue;
        const { serialized, type } = this.serializeSettingValue(value, key);
        upsertStmt.run(key, serialized, type);
      }
    });

    transaction(Object.entries(settings));
  }

  /**
   * 获取所有设置及其逐 key 时间戳（同步用）
   *
   * @returns {Promise<{values: Object, timestamps: Object<string, number>}>}
   */
  async getAllSettingsWithTimestamps() {
    const rows = this.db.prepare(`SELECT key, value, type, updated_at FROM settings`).all();
    const values = {};
    const timestamps = {};
    for (const row of rows) {
      if (!isSyncableSetting(row.key, row.value)) continue;
      values[row.key] = this.parseSettingValue(row.value, row.type, row.key);
      timestamps[row.key] = this.parseTimestamp(row.updated_at);
    }
    return { values, timestamps };
  }

  /**
   * 按 key 仲裁后写入设置：仅当 cloudTimestamp[key] > 本地 updated_at 时才写入。
   *
   * @param {Object} cloudValues
   * @param {Object<string, number>} cloudTimestamps
   * @returns {Promise<{updated: number, skipped: number}>}
   */
  async mergeSettingsByKey(cloudValues: Record<string, any>, cloudTimestamps) {
    const localRows = this.db.prepare(`SELECT key, updated_at FROM settings`).all();
    const localTsMap = new Map();
    for (const row of localRows) {
      localTsMap.set(row.key, this.parseTimestamp(row.updated_at));
    }

    const upsertStmt = this.db.prepare(`
      INSERT INTO settings (key, value, type, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, type = excluded.type, updated_at = excluded.updated_at
    `);

    let updated = 0;
    let skipped = 0;

    const tx = this.db.transaction(() => {
      for (const [key, value] of Object.entries(cloudValues || {})) {
        if (!isSyncableSetting(key, value)) {
          skipped++;
          continue;
        }
        const cloudTs = cloudTimestamps?.[key] ?? 0;
        const localTs = localTsMap.get(key) ?? 0;
        if (cloudTs <= localTs) {
          skipped++;
          continue;
        }
        const { serialized, type } = this.serializeSettingValue(value, key);
        const ts = this.toSQLiteDateTime(cloudTs) || null;
        upsertStmt.run(key, serialized, type, ts);
        updated++;
      }
    });
    tx();

    return { updated, skipped };
  }

  /**
   * 笔记内容的指纹。getAllNotes 给出的笔记只算一次
   * @param {import('./types').NoteItem} note
   */
  calculateNoteHash(note) {
    const entry = this._entries.get(note);
    if (entry?.hash) return entry.hash;
    const hash = noteHash(note.note_type || 'markdown', note.title || '', note.content || '');
    if (entry) entry.hash = hash;
    return hash;
  }

  /**
   * 计算所有待办的 Hash
   *
   * @param {Array<import('./types').TodoItem>} todos - 待办列表
   * @returns {string} MD5 hash
   */
  calculateTodosHash(todos) {
    return hashUtils.calculateTodosHash(todos);
  }

  /**
   * 计算设置的 Hash
   *
   * @param {import('./types').SettingsData} settings - 设置数据
   * @returns {string} MD5 hash
   */
  calculateSettingsHash(settings) {
    return hashUtils.calculateSettingsHash(settings);
  }

  // ==================== 私有方法 ====================

  /**
   * 规范化数据库笔记行为标准格式
   * @private
   */
  normalizeNote(row) {
    return {
      id: row.sync_id || row.id.toString(),
      db_id: row.id, // 保留数据库 ID 用于更新
      title: row.title || '',
      content: row.content || '',
      note_type: row.note_type || 'markdown',
      created_at: this.parseTimestamp(row.created_at),
      updated_at: this.parseTimestamp(row.updated_at),
      tags: row.tags || '',
      category: row.category || '',
      is_pinned: row.is_pinned || 0,
      is_favorite: row.is_favorite || 0,
      is_deleted: row.is_deleted || 0,
      deleted_at: row.deleted_at ? this.parseTimestamp(row.deleted_at) : null,
      meta: row.meta || null,
    };
  }

  /**
   * 规范化数据库待办行为标准格式
   * @private
   */
  normalizeTodo(row) {
    return {
      id: row.sync_id || row.id.toString(),
      db_id: row.id, // 保留数据库 ID 用于更新
      content: row.content || '',
      description: row.description || '',
      tags: row.tags || '',
      done: Boolean(row.is_completed),
      created_at: this.parseTimestamp(row.created_at),
      updated_at: this.parseTimestamp(row.updated_at),
      due_date: row.due_date || null,
      end_date: row.end_date || null,
      // 使用正确的数据库字段名 focus_time_seconds
      focus_time_seconds: row.focus_time_seconds || 0,
      // 四象限相关字段
      is_important: row.is_important || 0,
      is_urgent: row.is_urgent || 0,
      // 重复相关字段
      repeat_type: row.repeat_type || 'none',
      repeat_days: row.repeat_days || '',
      repeat_interval: row.repeat_interval || 1,
      next_due_date: row.next_due_date || null,
      is_recurring: row.is_recurring || 0,
      parent_todo_id: row.parent_todo_id || null,
      completions: row.completions || '[]',
      // 其他字段
      item_type: row.item_type || 'todo',
      has_time: row.has_time || 0,
      is_deleted: row.is_deleted || 0,
      deleted_at: row.deleted_at ? this.parseTimestamp(row.deleted_at) : null,
      completed_at: row.completed_at ? this.parseTimestamp(row.completed_at) : null,
    };
  }

  /**
   * 解析时间戳
   * @public - 供 SyncEngine 使用
   */
  parseTimestamp(value) {
    if (value === undefined || value === null || value === '') return 0;

    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : 0;
    }

    const str = String(value).trim();
    if (!str) return 0;

    // 纯数字字符串：当作毫秒时间戳
    if (/^\d+$/.test(str)) {
      const n = Number(str);
      return Number.isFinite(n) ? n : 0;
    }

    // SQLite CURRENT_TIMESTAMP 通常为 UTC 的 "YYYY-MM-DD HH:MM:SS"，转成 ISO + Z
    let t;
    if (str.includes('T') || str.includes('Z') || /[+-]\d{2}:?\d{2}$/.test(str)) {
      t = new Date(str).getTime();
    } else {
      t = new Date(str.replace(' ', 'T') + 'Z').getTime();
    }

    if (!Number.isFinite(t) || isNaN(t)) {
      t = new Date(str).getTime();
    }

    return Number.isFinite(t) && !isNaN(t) ? t : 0;
  }

  /**
   * 将值转换为 SQLite 兼容的布尔值（0 或 1）
   * @private
   */
  toSQLiteBoolean(value) {
    if (value === undefined || value === null) return 0;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'number') return value ? 1 : 0;
    return 0;
  }

  /**
   * 将值转换为 SQLite 兼容的数字
   * @private
   */
  toSQLiteNumber(value, defaultValue = 0) {
    if (value === undefined || value === null) return defaultValue;
    const num = Number(value);
    return isNaN(num) ? defaultValue : num;
  }

  /**
   * 将时间转换为 SQLite UTC 时间字符串 "YYYY-MM-DD HH:MM:SS"
   * @private
   */
  toSQLiteDateTime(value) {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;

    // number / numeric string
    if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim()))) {
      const ms = typeof value === 'number' ? value : Number(value.trim());
      if (!Number.isFinite(ms)) return null;
      return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    }

    if (typeof value === 'string') {
      const str = value.trim();
      if (!str) return null;

      // 已是 SQLite 格式就直接返回
      if (/^\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}$/.test(str)) {
        return str;
      }

      const ms = new Date(str).getTime();
      if (!Number.isFinite(ms) || isNaN(ms)) return null;
      return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    }

    return null;
  }

  /**
   * 序列化设置值
   * @private
   */
  serializeSettingValue(value, key = '') {
    const normalizedValue = value;

    if (normalizedValue === null) {
      return { serialized: 'null', type: 'json' };
    } else if (typeof normalizedValue === 'object') {
      return { serialized: JSON.stringify(normalizedValue), type: 'json' };
    } else if (typeof normalizedValue === 'number') {
      return { serialized: String(normalizedValue), type: 'number' };
    } else if (typeof normalizedValue === 'boolean') {
      return { serialized: normalizedValue ? '1' : '0', type: 'boolean' };
    } else {
      return { serialized: String(normalizedValue), type: 'string' };
    }
  }

  /**
   * 反序列化设置值
   * @private
   */
  parseSettingValue(value, type, key = '') {
    try {
      if (type === 'json' || type === 'object' || type === 'array') {
        return JSON.parse(value);
      }
      if (type === 'number') return Number(value);
      if (type === 'boolean') return value === 'true' || value === '1';
      return value;
    } catch (error) {
      console.warn(`[StorageAdapter] 解析设置失败: ${key}`, error);
      return type === 'array' ? [] : value;
    }
  }
}

export = Object.assign(StorageAdapter, { isSyncableSetting });
