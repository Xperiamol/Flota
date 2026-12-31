import notePrivacyModule = require('../../utils/notePrivacy.mjs')
const { isLockedNote, vaultPrefix } = notePrivacyModule;
import loggerServiceModule = require('../LoggerService')
const { getInstance: getLogger } = loggerServiceModule;
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule;

const NOTE_CREATES = new Set(['create_note', 'save_document']);
const NOTE_EDITS = new Set(['edit_note', 'edit_notes']);
const TODO_CREATES = new Set(['create_todo', 'create_todos']);
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const NOTE_FIELDS = ['title', 'content', 'tags', 'category'];
const CREATED_NOTE_FIELDS = [...NOTE_FIELDS, 'note_type', 'meta', 'is_pinned', 'is_favorite'];
const TODO_FIELDS = [
  'content', 'description', 'tags', 'is_completed', 'is_important', 'is_urgent',
  'due_date', 'end_date', 'item_type', 'has_time', 'focus_time_seconds',
  'repeat_type', 'repeat_days', 'repeat_interval', 'next_due_date', 'is_recurring',
  'parent_todo_id', 'completions'
];

const snapshot = (row, fields) => JSON.stringify(
  Object.fromEntries(['sync_id', ...fields].map((field) => [field, row[field]]))
);
const fieldsFor = (kind, op) => kind === 'todo' ? TODO_FIELDS
  : op === 'created' ? CREATED_NOTE_FIELDS : NOTE_FIELDS;

function createActionJournal({ getDb, noteService, todoDAO, now = Date.now }) {
  const { noteDAO } = noteService;
  let installedDb;

  function install() {
    const db = getDb();
    const purgeNote = `
      UPDATE ai_action_journal_entries SET before = NULL, after = NULL, purged = 1
      WHERE kind = 'note' AND target_id = OLD.id;
    `;
    db.transaction(() => db.exec(`
      CREATE TABLE IF NOT EXISTS ai_action_journal (
        action_id TEXT PRIMARY KEY, name TEXT, created_at INTEGER, undone_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS ai_action_journal_entries (
        action_id TEXT, seq INTEGER, kind TEXT CHECK(kind IN ('note', 'todo')),
        target_id INTEGER, op TEXT CHECK(op IN ('created', 'updated')),
        before TEXT, after TEXT, purged INTEGER DEFAULT 0, PRIMARY KEY(action_id, seq)
      );
      CREATE INDEX IF NOT EXISTS ai_action_journal_target
        ON ai_action_journal_entries(kind, target_id);
      CREATE TRIGGER IF NOT EXISTS ai_action_journal_lock_note
        AFTER UPDATE OF content ON notes
        WHEN substr(NEW.content, 1, ${vaultPrefix.length}) COLLATE BINARY = '${vaultPrefix}'
        BEGIN ${purgeNote} END;
      CREATE TRIGGER IF NOT EXISTS ai_action_journal_delete_note
        AFTER DELETE ON notes
        BEGIN ${purgeNote} END;
    `))();
    installedDb = db;
  }

  function readNote(db, id, bySyncId = false) {
    if (id == null) return null;
    return (bySyncId && db.prepare('SELECT * FROM notes WHERE sync_id = ? AND is_deleted = 0').get(String(id)))
      || db.prepare('SELECT * FROM notes WHERE id = ? AND is_deleted = 0').get(id);
  }

  function begin(name, args: Record<string, any> = {}) {
    if (!NOTE_CREATES.has(name) && !NOTE_EDITS.has(name) && !TODO_CREATES.has(name)) return null;
    const db = getDb();
    if (installedDb !== db) install();
    let ids = [];
    if (name === 'edit_note') ids = [args.id];
    if (name === 'edit_notes' && Array.isArray(args.edits)) ids = args.edits.map((edit) => edit?.id);
    const linkedTodo = TODO_CREATES.has(name) && args.embed_in_note;
    if (linkedTodo) ids = [args.source_note_id];
    const beforeNotes = new Map();
    for (const id of ids) {
      const row = readNote(db, id, linkedTodo);
      if (row && !isLockedNote(row)) beforeNotes.set(row.id, snapshot(row, NOTE_FIELDS));
    }
    return { name, db, beforeNotes };
  }

  function commit(actionId, ctx, result) {
    if (!ctx || !result || result.error || result.success === false || result.cancelled) return false;
    const { name, db, beforeNotes } = ctx;
    if (db !== getDb()) return false;

    return db.transaction(() => {
      const entries = [];
      const add = (kind, row, op, before = null) => {
        if (!row || (kind === 'note' && isLockedNote(row))) return;
        const after = snapshot(row, fieldsFor(kind, op));
        if (after !== before) entries.push({ kind, id: row.id, op, before, after });
      };

      if (NOTE_CREATES.has(name)) add('note', readNote(db, result.id ?? result.noteId), 'created');
      if (TODO_CREATES.has(name)) {
        const todos = name === 'create_todo' ? [result] : result.todos;
        const ids = new Set(todos.flatMap((todo) => [todo.id, ...todo.subtasks.map((child) => child.id)]));
        const readTodo = db.prepare('SELECT * FROM todos WHERE id = ? AND is_deleted = 0');
        for (const id of ids) {
          const row = readTodo.get(id);
          if (!row) return false;
          add('todo', row, 'created');
        }
      }

      const editedIds = name === 'edit_notes'
        ? new Set(result.results.filter((item) => item.success).map((item) => Number(item.id)))
        : null;
      for (const [id, before] of beforeNotes) {
        if (editedIds && !editedIds.has(id)) continue;
        if (TODO_CREATES.has(name) && result.embedded === false) continue;
        const row = readNote(db, id);
        if (!row || isLockedNote(row) || row.sync_id !== JSON.parse(before).sync_id) return false;
        add('note', row, 'updated', before);
      }
      if (!entries.length) return false;

      const createdAt = now();
      db.prepare('INSERT INTO ai_action_journal (action_id, name, created_at) VALUES (?, ?, ?)')
        .run(actionId, name, createdAt);
      const insert = db.prepare(`
        INSERT INTO ai_action_journal_entries (action_id, seq, kind, target_id, op, before, after)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      entries.forEach(({ kind, id, op, before, after }, seq) => insert.run(actionId, seq, kind, id, op, before, after));
      const cutoff = createdAt - RETENTION_MS;
      db.prepare(`DELETE FROM ai_action_journal_entries WHERE action_id IN (
        SELECT action_id FROM ai_action_journal WHERE created_at < ?
      )`).run(cutoff);
      db.prepare('DELETE FROM ai_action_journal WHERE created_at < ?').run(cutoff);
      return true;
    })();
  }

  function undo(actionId, onChanged) {
    try {
      return undoInDb(actionId, onChanged);
    } catch (error) {
      return { success: false, error: tr('撤销失败：{0}', error.message) };
    }
  }

  function undoInDb(actionId, onChanged) {
    const db = getDb();
    if (installedDb !== db) install();
    const updatedNotes = [];
    const deletedNotes = [];
    let todosChanged = false;
    const result = db.transaction(() => {
      const action = db.prepare('SELECT undone_at FROM ai_action_journal WHERE action_id = ?').get(actionId);
      if (!action) return { success: false, error: tr('找不到撤销记录，可能已过期') };
      if (action.undone_at != null) return { success: true, already: true };

      const entries = db.prepare('SELECT * FROM ai_action_journal_entries WHERE action_id = ? ORDER BY seq').all(actionId);
      if (!entries.length) return { success: false, error: tr('找不到可撤销的变更') };
      const todoIds = new Set(entries.filter((entry) => entry.kind === 'todo').map((entry) => entry.target_id));
      const readTodo = db.prepare('SELECT * FROM todos WHERE id = ? AND is_deleted = 0');
      const readChildren = db.prepare('SELECT id FROM todos WHERE parent_todo_id = ? AND is_deleted = 0');
      for (const { purged, kind, target_id: id, op, after } of entries) {
        const note = kind === 'note';
        const label = note ? tr('笔记 #{0}', id) : tr('待办 #{0}', id);
        const row = note ? readNote(db, id) : readTodo.get(id);
        if (purged || !row || (note && isLockedNote(row))) {
          return { success: false, error: tr('{0} 已上锁、已删除或不存在，无法撤销', label) };
        }
        if (snapshot(row, fieldsFor(kind, op)) !== after) {
          return { success: false, error: tr('{0} 在 AI 执行后已被修改，无法撤销', label) };
        }
        if (!note && row.sync_id && readChildren.all(row.sync_id).some((child) => !todoIds.has(child.id))) {
          return { success: false, error: tr('{0} 已添加子待办，无法撤销', label) };
        }
      }

      for (const { kind, target_id: id, op, before } of entries) {
        if (kind === 'todo') {
          if (!todoDAO.softDelete(id)) throw new Error(tr('无法删除待办 #{0}', id));
          todosChanged = true;
        } else if (op === 'created') {
          if (!noteDAO.softDelete(id, { includeLocked: false })) throw new Error(tr('无法删除笔记 #{0}', id));
          deletedNotes.push(id);
        } else {
          const note = noteDAO.updateInTransaction(id, JSON.parse(before), { includeLocked: false });
          if (!note) throw new Error(tr('无法恢复笔记 #{0}', id));
          updatedNotes.push(note);
        }
      }
      db.prepare('UPDATE ai_action_journal SET undone_at = ? WHERE action_id = ?').run(now(), actionId);
      return { success: true };
    }).immediate();

    if (result.success && !result.already) {
      const notify = (fn) => {
        try { fn(); }
        catch (error) { getLogger().warn('ActionJournal', '撤销通知失败', { error: error.message }); }
      };
      for (const note of updatedNotes) notify(() => noteService.emit('note-updated', note));
      for (const id of deletedNotes) notify(() => {
        noteService.clearAutoSaveTimer(id);
        noteService.emit('note-deleted', { id, source: 'ai-undo' });
      });
      notify(() => onChanged?.(updatedNotes, todosChanged));
    }
    return result;
  }

  return { install, begin, commit, undo };
}

export = { createActionJournal };
