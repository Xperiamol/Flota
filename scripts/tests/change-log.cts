// 变更记录只记「哪一天动过哪条」，不留正文：否则每次自动保存都多存一份全文，
// 而且笔记上锁、彻底删除之后，明文仍然留在这张表里。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Database = require('better-sqlite3')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const NoteService = require('../../electron/services/NoteService')
const TodoDAO = require('../../electron/dao/TodoDAO')

const OLD = 'zzcopiedbyoldversionzz'
const NEW = 'zzwrittenbythisversionzz'
const onDisk = (dbPath, marker) => [dbPath, dbPath + '-wal']
  .some(file => fs.existsSync(file) && fs.readFileSync(file).includes(marker))

async function main() {
  const manager = getInstance()
  const dbPath = path.join(process.env.HOME, 'changes.sqlite')
  await manager.initialize(dbPath)
  let notes = new NoteService()
  const { id, sync_id: syncId } = (await notes.createNote({ title: '笔记', content: NEW })).data
  await notes.updateNote(id, { content: NEW + '2' })
  const todos = new TodoDAO()
  const todo = todos.create({ content: NEW })
  todos.softDelete(todo.id)
  const rows = manager.getDatabase().prepare('SELECT entity_type, entity_id, operation, change_data FROM changes ORDER BY id').all()
  assert.deepEqual(rows.map(row => [row.entity_type, row.entity_id, row.operation]), [
    ['note', syncId, 'create'], ['note', syncId, 'update'], ['todo', todo.sync_id, 'create'], ['todo', todo.sync_id, 'delete'],
  ])
  assert.ok(rows.every(row => row.change_data === null), '变更记录里不应有正文')

  // 旧版本留下的副本（含当年迁移时的备份表）
  manager.close()
  const old = new Database(dbPath)
  old.prepare('UPDATE changes SET change_data = ?').run(JSON.stringify({ content: OLD }))
  old.exec('CREATE TABLE changes_backup_1700000000000 AS SELECT * FROM changes')
  old.close()
  assert.ok(onDisk(dbPath, OLD), '前置条件：旧副本已写入磁盘')

  await manager.initialize(dbPath)
  notes = new NoteService()
  const db = manager.getDatabase()
  assert.equal(db.prepare('SELECT count(*) FROM changes WHERE change_data IS NOT NULL').pluck().get(), 0)
  assert.equal(db.prepare("SELECT count(*) FROM sqlite_master WHERE name LIKE 'changes_backup_%'").pluck().get(), 0)
  assert.equal(db.prepare('SELECT count(*) FROM changes').pluck().get(), 4, '活动记录要保留')
  assert.equal(Object.values<number>(notes.noteDAO.changeLog.getDailyActivityCounts('note', 2)).reduce((a, b) => a + b, 0), 2)
  assert.equal((await notes.getNoteById(id)).data.content, NEW + '2')
  manager.close()
  assert.equal(onDisk(dbPath, OLD), false, '旧副本不能残留在磁盘页里')
  console.log('RESULT ok')
}

main().then(() => process.exit(0), (error) => { console.log('ERROR ' + error.stack); process.exit(1) })
