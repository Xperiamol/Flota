// 旧版全文表 notes_fts 没有任何查询在用，却保存着锁定密文和回收站正文。升级时必须连同残留页一起清掉。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Database = require('better-sqlite3')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const NoteService = require('../../electron/services/NoteService')

const MARKER = 'zzlegacyindexmarkerzz'
const legacyObjects = db => db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'notes_fts%'").all()
const onDisk = dbPath => [dbPath, dbPath + '-wal']
  .some(file => fs.existsSync(file) && fs.readFileSync(file).includes(MARKER))

function seedLegacy(dbPath, { dropTable = false } = {}) {
  const db = new Database(dbPath)
  db.exec(`
    CREATE VIRTUAL TABLE notes_fts USING fts5(title, content, tokenize='unicode61 remove_diacritics 1');
    CREATE TRIGGER notes_fts_insert AFTER INSERT ON notes BEGIN
      INSERT INTO notes_fts(rowid, title, content) VALUES (new.id, new.title, new.content);
    END;
    CREATE TRIGGER notes_fts_update AFTER UPDATE ON notes BEGIN
      DELETE FROM notes_fts WHERE rowid = old.id;
      INSERT INTO notes_fts(rowid, title, content) VALUES (new.id, new.title, new.content);
    END;
    CREATE TRIGGER notes_fts_delete AFTER DELETE ON notes BEGIN
      DELETE FROM notes_fts WHERE rowid = old.id;
    END;
  `)
  db.prepare('INSERT INTO notes_fts(rowid, title, content) VALUES (999999, ?, ?)').run('old', MARKER)
  // 半损坏状态：表没了但触发器还在，此时任何笔记写入都会失败
  if (dropTable) db.exec('DROP TABLE notes_fts')
  db.close()
}

async function assertNotesWritable(manager) {
  const service = new NoteService()
  const { id } = (await service.createNote({ title: 't', content: 'body' })).data
  assert.equal((await service.updateNote(id, { content: 'changed' })).data.content, 'changed')
  assert.equal((await service.deleteNote(id)).success, true)
  assert.equal(manager.getDatabase().pragma('quick_check', { simple: true }), 'ok')
}

async function main() {
  const manager = getInstance()
  const dbPath = path.join(process.env.HOME, 'legacy.sqlite')
  await manager.initialize(dbPath)
  assert.deepEqual(legacyObjects(manager.getDatabase()), [], '新库不应创建旧全文表')
  const kept = (await new NoteService().createNote({ title: 'keep', content: 'keep me' })).data
  manager.close()

  for (const options of [{}, { dropTable: true }]) {
    seedLegacy(dbPath, options)
    if (!options.dropTable) assert.ok(onDisk(dbPath), '前置条件：标记已写入磁盘')
    await manager.initialize(dbPath)
    assert.deepEqual(legacyObjects(manager.getDatabase()), [])
    assert.equal((await new NoteService().getNoteById(kept.id)).data.content, 'keep me')
    await assertNotesWritable(manager)
    manager.close()
    assert.equal(onDisk(dbPath), false, '旧索引正文不能残留在磁盘页里')
  }

  await manager.initialize(dbPath)
  assert.equal((await manager.repairDatabase()).success, true)
  assert.deepEqual(legacyObjects(manager.getDatabase()), [], '修复数据库不能把旧表建回来')
  manager.close()
  console.log('RESULT ok')
}

main().catch(error => { console.log('ERROR ' + (error.stack || error.message)); process.exitCode = 1 })
