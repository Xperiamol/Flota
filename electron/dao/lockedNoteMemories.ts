import notePrivacyModule = require('../utils/notePrivacy.mjs')
const { unlockedNoteSqlFor } = notePrivacyModule;

function memoryNoteIdSql(table, hasSourceKey = true) {
  const legacy = `CASE WHEN json_valid(${table}.metadata)
    THEN CASE WHEN json_extract(${table}.metadata, '$.source') = 'user_note'
      THEN CAST(json_extract(${table}.metadata, '$.note_id') AS INTEGER) END END`;
  if (!hasSourceKey) return legacy;
  return `CASE WHEN substr(${table}.source_key, 1, 5) = 'note:'
    THEN CAST(substr(${table}.source_key, 6) AS INTEGER) ELSE (${legacy}) END`;
}

function installLockedNoteMemoryCleanup(db) {
  const columns = db.pragma('table_info(mem0_memories)');
  if (!columns.length) return;
  const hasSourceKey = columns.some(column => column.name === 'source_key');
  const noteId = memoryNoteIdSql('mem0_memories', hasSourceKey);
  const newNoteId = memoryNoteIdSql('NEW', hasSourceKey);
  const locked = `NOT (${unlockedNoteSqlFor('notes.content')})`;
  const lockedSource = id => `EXISTS (SELECT 1 FROM notes WHERE notes.id = (${id}) AND ${locked})`;
  db.transaction(() => {
    for (const [name, event] of [['insert', 'INSERT'], ['update', 'UPDATE OF content']]) {
      db.exec(`
        DROP TRIGGER IF EXISTS clear_locked_note_memories_${name};
        CREATE TRIGGER clear_locked_note_memories_${name} AFTER ${event} ON notes
        WHEN NOT (${unlockedNoteSqlFor('NEW.content')})
        BEGIN
          DELETE FROM mem0_memories WHERE (${noteId}) = NEW.id;
        END;
      `);
    }
    // A separate connection can finish writing a summary after the note locks.
    db.exec(`
      DROP TRIGGER IF EXISTS clear_late_locked_note_memory;
      CREATE TRIGGER clear_late_locked_note_memory AFTER INSERT ON mem0_memories
      WHEN ${lockedSource(newNoteId)}
      BEGIN
        DELETE FROM mem0_memories WHERE id = NEW.id;
      END;
      DELETE FROM mem0_memories WHERE ${lockedSource(noteId)};
    `);
  })();
}

export = { installLockedNoteMemoryCleanup, memoryNoteIdSql };
