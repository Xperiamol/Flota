// 列表增量读取：只带改过的笔记，顺序、删除、换库、搜索结果都要和整份重读一致
const assert = require('node:assert/strict')
const print = console.log.bind(console)
console.log = () => {}

;(async () => {
  const manager = require('../../electron/dao/DatabaseManager').getInstance()
  await manager.initialize()
  const db = manager.getDatabase()
  const NoteService = require('../../electron/services/NoteService')
  const notes = new NoteService()
  const board = (text, extra = {}) => JSON.stringify({ type: 'excalidraw', elements: [{ type: 'text', text, ...extra }] })
  const create = async (title, content, note_type = 'markdown', tags = []) => (await notes.createNote({ title, content, note_type, tags })).data.id
  const a = await create('甲', '正文 type', 'markdown', ['工作'])
  const b = await create('乙', '别的 100% 确定')
  const c = await create('画布', board('路线图'), 'whiteboard')
  await create('已上锁', 'FLOTA-LOCK-1:type', 'whiteboard')

  // 界面那一侧：按顺序拼出完整列表
  let held = { epoch: null, byId: new Map() }
  const refresh = async (options = {}) => {
    const known = { epoch: held.epoch, revisions: Object.fromEntries([...held.byId].map(([id, item]) => [id, item.revision])) }
    const { success, data, error } = await notes.getChangedNotes({ ...options, known })
    assert.ok(success, error)
    const fresh = new Map(data.notes.map((note) => [note.id, note]))
    const list = data.order.map(([id]) => fresh.get(id) ?? held.byId.get(id).note)
    data.order.forEach(([id, revision], i) => held.byId.set(id, { note: list[i], revision }))
    held.epoch = data.epoch
    return { list, sent: data.notes.map(({ id }) => id).sort() }
  }
  const whole = async (options = {}) => (await notes.getNotes({ limit: 1000, omitCanvasContent: true, ...options })).data.notes
  const same = async (options?) => {
    const result = await refresh(options)
    assert.deepEqual(result.list, await whole(options))
    return result.sent
  }

  assert.equal((await same()).length, 4)
  assert.deepEqual(await same(), [], '没有变化时一篇都不传')
  db.prepare("UPDATE notes SET content = '直接改库，时间戳不变' WHERE id = ?").run(a)
  assert.deepEqual(await same(), [a])
  await notes.togglePinNote(b)
  assert.deepEqual(await same(), [b], '置顶只传这一篇，但顺序要变')
  await notes.updateNote(c, { content: board('新路线图') })
  assert.deepEqual(await same(), [c])
  await notes.deleteNote(a)
  const selected = await refresh({ ids: [c, a, b, c] })
  assert.deepEqual(selected.list.map(note => note.id), [c, b])
  assert.deepEqual(selected.sent, [])
  const ordered = await notes.getChangedNotes({ ids: [c, a, b] })
  assert.deepEqual(ordered.data.notes.map(note => note.id), [c, b])
  assert.deepEqual(await same(), [])
  await notes.restoreNote(a)
  assert.deepEqual(await same(), [a])
  assert.deepEqual(await same({ tags: ['工作'] }), [], '筛选沿用已有的笔记')

  // 搜索：画布只看写在上面的字，不看 JSON 字段名；上锁内容不参与搜索密文
  const search = async (query) => (await refresh({ query })).list.map(({ title }) => title)
  assert.deepEqual(await search('新路线'), ['画布'])
  assert.deepEqual(await search('excalidraw'), [])
  assert.deepEqual(await search('LOCK'), [], '上锁的画布搜不到密文')
  assert.deepEqual(await search('甲'), ['甲'])
  assert.deepEqual(await search('工作'), ['甲'])
  assert.deepEqual((await notes.searchNotes('确定')).data.map(({ id }) => id), [b])
  assert.equal('hit' in (await notes.searchNotes('确定')).data[0], false)
  assert.deepEqual(await same(), [])

  // 同一时刻批量建的笔记，后建的排前面
  db.prepare("UPDATE notes SET updated_at = '2026-01-01 00:00:00'").run()
  const tied = (await notes.getNotes({ limit: 50 })).data.notes.filter((note) => !note.is_pinned).map(({ id }) => id)
  assert.deepEqual(tied, [...tied].sort((x, y) => y - x))

  // 换了数据库连接（恢复备份）：修订号相同也不能当成没变
  const file = require('node:path').join(process.env.HOME, 'restored.sqlite')
  await db.backup(file)
  const other = new (require('better-sqlite3'))(file)
  notes.noteDAO.getDB = () => other
  assert.equal((await refresh()).sent.length, 4)
  other.close()
  print('RESULT ok')
  process.exit(0)
})().catch((error) => { print('ERROR', error.stack); process.exit(1) })
