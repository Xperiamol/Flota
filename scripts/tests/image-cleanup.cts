// 图片清理：正在用的、看不出有没有在用的，都不能删
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const { getUserDataPath } = require('../../electron/utils/userDataPath')
const ImageCleanupService = require('../../electron/services/ImageCleanupService')

async function main() {
  const manager = getInstance()
  await manager.initialize(path.join(process.env.HOME, 'images.sqlite'))
  const db = manager.getDatabase()
  const root = getUserDataPath()
  const longAgo = new Date(Date.now() - 60 * 86400000)
  const put = (file, date = longAgo) => {
    const full = path.join(root, file)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, 'image')
    fs.utimesSync(full, date, date)
  }
  const note = db.prepare('INSERT INTO notes(title, content, note_type, is_deleted, sync_id) VALUES(?, ?, ?, ?, ?)')
  note.run('正文', '涨了 100%，见 ![](images/my%20photo.png)', 'markdown', 0, 'a')
  note.run('回收站', '![](images/trashed.png)', 'markdown', 1, 'b')
  note.run('画布', JSON.stringify({ fileMap: { f: { fileName: 'canvas.png' } } }), 'whiteboard', 0, 'c')
  db.prepare("INSERT INTO todos(content, description, sync_id) VALUES('待办', '![](images/todo.png)', 't')").run()
  db.prepare("INSERT INTO note_versions(note_id, snapshot, created_at) VALUES(1, json_object('content', ?), 1)").run('旧版\n![](images/history.png)')
  for (const name of ['my photo.png', 'trashed.png', 'todo.png', 'history.png', 'unused.png', 'notes.txt']) put('images/' + name)
  put('images/whiteboard/canvas.png')
  put('images/whiteboard/unused2.png')
  put('images/whiteboard-preview/c.png')
  put('images/just-pasted.png', new Date())

  const cleanup = new ImageCleanupService(db)
  const found = async (days?) => (await cleanup.findUnusedImages(days)).map(image => image.relativePath).sort()
  const report = value => db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES('vault_in_use', ?)").run(value)

  assert.deepEqual(await found(), [], '界面还没报告有没有密码箱时不清理')
  report('true')
  assert.deepEqual(await found(), [], '有密码箱时不清理')
  report('false')
  assert.deepEqual(await found(), ['images/unused.png', 'images/whiteboard/unused2.png'])
  assert.deepEqual(await found(0), ['images/just-pasted.png', 'images/unused.png', 'images/whiteboard/unused2.png'])

  const locked = note.run('上锁', 'FLOTA-LOCK-1:AAAA', 'markdown', 0, 'd').lastInsertRowid
  assert.deepEqual(await found(), [], '有上锁笔记时不清理')
  db.prepare('DELETE FROM notes WHERE id = ?').run(locked)

  const readAll = cleanup.contentBatches
  cleanup.contentBatches = function* () {
    yield* readAll.call(cleanup)
    note.run('刚写的', '![](images/unused.png)', 'markdown', 0, 'e')
  }
  await assert.rejects(cleanup.findUnusedImages(), /有改动/, '扫描期间新增的引用不能漏掉')
  cleanup.contentBatches = readAll
  assert.deepEqual(await found(), ['images/whiteboard/unused2.png'])

  const { deleted, totalSize } = cleanup.deleteImages(await cleanup.findUnusedImages())
  assert.equal(deleted.length, 1)
  assert.equal(totalSize, 5)
  assert.ok(!fs.existsSync(path.join(root, 'images/whiteboard/unused2.png')))
  assert.ok(fs.existsSync(path.join(root, 'images/unused.png')))
  assert.ok(fs.existsSync(path.join(root, 'images/whiteboard-preview/c.png')))
  console.log('RESULT ok')
}

main().then(() => process.exit(0), (error) => { console.log('ERROR ' + error.stack); process.exit(1) })
