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
  // 只是看看：同样的正文、只挪动画布视图，都不刷新修改时间；真改了才刷新
  {
    const old = '2020-01-01 00:00:00'
    const ageOf = (noteId) => manager.getDatabase().prepare('SELECT updated_at, content FROM notes WHERE id = ?').get(noteId)
    const scene = (appState, elements = [{ id: 'a', version: 1 }]) => JSON.stringify({ type: 'excalidraw', elements, appState, fileMap: {} })
    const make = async (data) => {
      const { id: noteId } = (await notes.createNote(data)).data
      manager.getDatabase().prepare('UPDATE notes SET updated_at = ? WHERE id = ?').run(old, noteId)
      return noteId
    }
    const page = await make({ title: '旧文', content: '正文' })
    await notes.updateNote(page, { title: '旧文', content: '正文', tags: '', note_type: 'markdown' })
    assert.equal(ageOf(page).updated_at, old)
    const board = await make({ title: '画布', content: scene({ viewBackgroundColor: '#ffffff' }), note_type: 'whiteboard' })
    const moved = scene({ viewBackgroundColor: '#ffffff', gridModeEnabled: false, scrollX: 90, zoom: { value: 2 } })
    await notes.updateNote(board, { content: moved, note_type: 'whiteboard' })
    assert.equal(ageOf(board).updated_at, old)
    assert.equal(ageOf(board).content, moved)
    await notes.updateNote(board, { content: scene({ viewBackgroundColor: '#000000' }), note_type: 'whiteboard' })
    assert.notEqual(ageOf(board).updated_at, old)
    const drawn = await make({ title: '画布2', content: scene({}), note_type: 'whiteboard' })
    await notes.updateNote(drawn, { content: scene({}, [{ id: 'a', version: 2 }]), note_type: 'whiteboard' })
    assert.notEqual(ageOf(drawn).updated_at, old)
  }

  console.log('RESULT note-overwrite ok')
}
main().then(() => process.exit(0), error => { console.log('ERROR', error); process.exit(1) })
