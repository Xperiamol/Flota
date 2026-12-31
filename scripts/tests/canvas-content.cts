// 笔记列表不带画布正文：只读摘要，其余字段、上锁内容和指定要全文的画布不受影响
const assert = require('node:assert/strict')
const print = console.log.bind(console)
console.log = () => {}

;(async () => {
  const db = require('../../electron/dao/DatabaseManager').getInstance()
  await db.initialize()
  const NoteService = require('../../electron/services/NoteService')
  const notes = new NoteService()
  const board = (...texts) => JSON.stringify({ type: 'excalidraw', elements: texts.map((text) => ({ type: 'text', text })), fileMap: {} })
  const create = async (title, content, note_type = 'whiteboard') => (await notes.createNote({ title, content, note_type })).data.id

  const id = await create('画布', board('甲', '乙'))
  const damaged = await create('坏画布', '{坏')
  const empty = await create('空画布', '')
  const locked = await create('已上锁', 'FLOTA-LOCK-1:cipher')
  const text = await create('文字', '{ 正文以括号开头', 'markdown')
  const list = async (options?) => new Map<any, any>((await notes.getNotes({ limit: 100, omitCanvasContent: true, ...options })).data.notes.map((note) => [note.id, note]))

  let rows = await list()
  assert.equal(rows.get(id).content, null)
  assert.deepEqual(rows.get(id).canvas, { live: 2, images: 0, shapes: 0, textCount: 2, texts: ['甲', '乙'] })
  assert.equal(rows.get(damaged).content, null)
  assert.equal(rows.get(damaged).canvas.live, 0)
  assert.equal(rows.get(empty).content, '')
  assert.equal(rows.get(locked).content, 'FLOTA-LOCK-1:cipher')
  assert.equal(rows.get(text).content, '{ 正文以括号开头')
  for (const key of [empty, locked, text]) assert.equal('canvas' in rows.get(key), false)

  // 除正文外的字段和普通查询一致
  const full = new Map<any, any>((await notes.getNotes({ limit: 100 })).data.notes.map((note) => [note.id, note]))
  for (const [key, note] of full) {
    const { canvas, ...row } = rows.get(key)
    assert.deepEqual({ ...row, content: note.content }, note)
  }

  // 已经打开的画布继续带全文
  rows = await list({ fullContentIds: [id] })
  assert.equal(rows.get(id).content, board('甲', '乙'))
  assert.equal('canvas' in rows.get(id), false)

  // 正文变了，摘要跟着变
  await notes.updateNote(id, { content: board('丙丙丙') })
  assert.deepEqual((await list()).get(id).canvas.texts, ['丙丙丙'])
  print('RESULT ok')
  process.exit(0)
})().catch((error) => { print('ERROR', error.stack); process.exit(1) })
