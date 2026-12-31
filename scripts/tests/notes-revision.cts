const assert = require('node:assert/strict')
const path = require('node:path')
const Database = require('better-sqlite3')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const NoteDAO = require('../../electron/dao/NoteDAO')

async function main() {
  const dbPath = path.join(process.env.HOME, 'notes-revision.sqlite')
  const manager = getInstance()
  await manager.initialize(dbPath)
  const dao = new NoteDAO()
  const db = manager.getDatabase()

  const insertNote = db.prepare('INSERT INTO notes (title, content) VALUES (?, ?)')
  const updateContent = db.prepare('UPDATE notes SET content = ? WHERE id = ?')
  const readRevision = () => dao.getRevision()
  const assertIncremented = (previous, operation) => {
    const current = readRevision()
    assert.ok(current > previous, `${operation} must increment notes revision`)
    return current
  }

  let revision = readRevision()
  assert.equal(Number.isInteger(revision), true)

  const inserted = insertNote.run('revision test', 'original')
  revision = assertIncremented(revision, 'insert')
  updateContent.run('edited', inserted.lastInsertRowid)
  revision = assertIncremented(revision, 'content update')
  db.prepare('UPDATE notes SET is_pinned = 1 WHERE id = ?').run(inserted.lastInsertRowid)
  revision = assertIncremented(revision, 'pin update')
  db.prepare('UPDATE notes SET is_deleted = 1 WHERE id = ?').run(inserted.lastInsertRowid)
  revision = assertIncremented(revision, 'soft delete')
  db.prepare('DELETE FROM notes WHERE id = ?').run(inserted.lastInsertRowid)
  revision = assertIncremented(revision, 'permanent delete')

  const replaceId = inserted.lastInsertRowid
  db.prepare('INSERT INTO notes (id, title, content) VALUES (?, ?, ?)').run(replaceId, 'before replace', 'old')
  revision = assertIncremented(revision, 'insert before replace')
  db.prepare('INSERT OR REPLACE INTO notes (id, title, content) VALUES (?, ?, ?)').run(replaceId, 'after replace', 'new')
  revision = assertIncremented(revision, 'INSERT OR REPLACE')

  const external = new Database(dbPath)
  external.prepare('INSERT INTO notes (title, content) VALUES (?, ?)').run('external connection', 'written elsewhere')
  revision = assertIncremented(revision, 'write from another connection')
  external.close()

  manager.getDatabase().close()
  manager.db = null
  await manager.initialize(dbPath)
  assert.equal(readRevision(), revision, 'reinitialization must preserve the revision')
  assert.equal(manager.getDatabase().prepare('SELECT count(*) AS count FROM notes_revision').get().count, 1)
  assert.equal(
    manager.getDatabase().prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'notes_revision_%'").get().count,
    3
  )

  const afterReinitialize = readRevision()
  manager.getDatabase().close()
  manager.db = null
  await manager.initialize(dbPath)
  assert.equal(readRevision(), afterReinitialize, 'repeated initialization must remain idempotent')
  manager.getDatabase().close()
  manager.db = null
  console.log('RESULT ok')
}

main().catch(error => {
  console.log('ERROR ' + (error.stack || error.message))
  process.exitCode = 1
})
