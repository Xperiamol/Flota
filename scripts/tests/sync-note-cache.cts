// 同步不常驻正文：没变的笔记只留元数据和指纹，正文用到才读，而且必须还是扫描那一刻的内容
const assert = require('node:assert/strict')
const path = require('node:path')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const StorageAdapter = require('../../electron/services/sync/StorageAdapter')
const { noteHash } = require('../../electron/services/nativeCore')

async function main() {
  const manager = getInstance()
  await manager.initialize(path.join(process.env.HOME, 'cache.sqlite'))
  const db = manager.getDatabase()
  const insert = db.prepare('INSERT INTO notes(title, content, note_type, sync_id) VALUES(?, ?, ?, ?)')
  insert.run('甲', '正文甲', 'markdown', 'a')
  insert.run('画布', '{"elements":[]}', 'whiteboard', 'b')
  insert.run('录音', '![](audio/1.webm)', 'markdown', 'c')
  const storage = new StorageAdapter()
  const isLoaded = note => 'value' in Object.getOwnPropertyDescriptor(note, 'content')

  const first = await storage.getAllNotes()
  assert.equal(storage.calculateNoteHash(first.a), noteHash('markdown', '甲', '正文甲'))
  assert.equal(storage.calculateNoteHash(first.b), noteHash('whiteboard', '画布', '{"elements":[]}'))
  assert.ok(!JSON.stringify([...storage._notesCache.values()]).includes('正文甲'), '缓存里不留正文')

  const second = await storage.getAllNotes()
  assert.equal(storage.calculateNoteHash(second.a), storage.calculateNoteHash(first.a))
  assert.equal(isLoaded(second.a), false, '没变的笔记不读正文')
  assert.deepEqual(second.a, storage.getNoteById('a'), '展开、比较时和直接读出来的一样')
  assert.equal(isLoaded(second.a), true)
  assert.equal({ ...second.b }.content, '{"elements":[]}')

  const third = await storage.getAllNotes()
  assert.equal(isLoaded(third.a), false)
  db.prepare("UPDATE notes SET content = '扫描之后改的' WHERE sync_id = 'a'").run()
  assert.throws(() => third.a.content, /已修改/, '不能把新正文当成旧快照')
  assert.equal(storage.calculateNoteHash(third.a), storage.calculateNoteHash(first.a), '指纹仍是那次快照的')
  const fourth = await storage.getAllNotes()
  assert.equal(fourth.a.content, '扫描之后改的')
  assert.equal(storage.calculateNoteHash(fourth.a), noteHash('markdown', '甲', '扫描之后改的'))

  const snapshot = await storage.getAllNotes(false, { withContent: true })
  assert.ok(Object.values(snapshot).every(isLoaded))
  db.prepare("UPDATE notes SET content = '初始化期间改的' WHERE sync_id = 'a'").run()
  assert.equal(snapshot.a.content, '扫描之后改的')

  assert.deepEqual(storage.getContentsWithAudio(), ['![](audio/1.webm)'])
  db.prepare("DELETE FROM notes WHERE sync_id = 'a'").run()
  assert.equal((await storage.getAllNotes()).a, undefined)
  assert.equal(storage._notesCache.size, 2)
  console.log('RESULT ok')
}

main().then(() => process.exit(0), (error) => { console.log('ERROR ' + error.stack); process.exit(1) })
