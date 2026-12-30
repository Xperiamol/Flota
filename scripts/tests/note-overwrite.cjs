const assert = require('node:assert/strict')
const path = require('node:path')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const NoteService = require('../../electron/services/NoteService')
const StorageAdapter = require('../../electron/services/sync/StorageAdapter')

async function main() {
  const manager = getInstance()
  await manager.initialize(path.join(process.env.HOME, 'overwrite.sqlite'))
  const notes = new NoteService()
  const all = () => manager.getDatabase().prepare('SELECT title, content FROM notes WHERE is_deleted = 0 ORDER BY id').all()
  const { id, sync_id: syncId } = (await notes.createNote({ title: '周报', content: '第一版' })).data

  // 正常连续保存不产生副本
  let result = await notes.updateNote(id, { content: '第二版', baseContent: '第一版' })
  assert.equal(result.success, true)
  assert.equal(result.conflictCopy, undefined)
  assert.equal(all().length, 1)

  // 另一个窗口还停在第一版：以手上的为准，被盖掉的另存
  result = await notes.updateNote(id, { content: '另一窗口', baseContent: '第一版' })
  assert.equal(result.data.content, '另一窗口')
  assert.deepEqual(all().map(n => n.content), ['另一窗口', '第二版'])
  assert.match(all()[1].title, /^周报 · /)

  // 过期的重试：现在的正文不动，旧内容进副本
  result = await notes.updateNote(id, { content: '很久以前', baseContent: '第一版', keepMineAsCopy: true })
  assert.equal(result.data.content, '另一窗口')
  assert.deepEqual(all().map(n => n.content), ['另一窗口', '第二版', '很久以前'])
  // 内容已经在库里：什么都不多出来
  await notes.updateNote(id, { content: '另一窗口', baseContent: '第一版' })
  assert.equal(all().length, 3)

  // 云端墓碑：扫描之后又改过就不删
  const storage = new StorageAdapter()
  const scanned = storage.getNoteById(syncId, true)
  await notes.updateNote(id, { content: '扫描之后写的' })
  await assert.rejects(storage.softDeleteNote(syncId, true, scanned))
  assert.equal(all()[0].content, '扫描之后写的')
  await storage.softDeleteNote(syncId, true, storage.getNoteById(syncId, true))
  assert.equal(all().length, 2)

  // 标签给字符串或数组都要留下（复制笔记、MCP 传的是字符串）
  assert.equal((await notes.createNote({ title: '副本', tags: '工作, 周报' })).data.tags, '工作,周报')
  assert.equal((await notes.createNote({ title: '数组', tags: ['工作', '周报'] })).data.tags, '工作,周报')

  // 画布：别处只挪过视图不算冲突，别处画过东西就另存一份
  const board = (ids, scrollX = 0) => JSON.stringify({ type: 'excalidraw', elements: ids.map(name => ({ id: name })), appState: { scrollX }, fileMap: {} })
  const canvas = (await notes.createNote({ title: '草图', content: board(['a']), note_type: 'whiteboard' })).data
  const before = all().length
  await notes.updateNote(canvas.id, { content: board(['a'], 200) })
  result = await notes.updateNote(canvas.id, { content: board(['a', 'b']), baseContent: board(['a']) })
  assert.equal(result.conflictCopy, undefined)
  assert.equal(all().length, before)
  await notes.updateNote(canvas.id, { content: board(['a', 'b', '别处']) })
  result = await notes.updateNote(canvas.id, { content: board(['a', 'b', '这里']), baseContent: board(['a', 'b']) })
  assert.match(result.conflictCopy.title, /^草图 · /)
  const copy = await notes.getNoteById(result.conflictCopy.id)
  assert.equal(copy.data.note_type, 'whiteboard')
  assert.equal(copy.data.content, board(['a', 'b', '别处']))
  console.log('RESULT note-overwrite ok')
}
main().then(() => process.exit(0), error => { console.log('ERROR', error); process.exit(1) })
