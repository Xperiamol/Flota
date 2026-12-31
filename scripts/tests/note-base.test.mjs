import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createNoteBase, changesSince, saveFromBase } from '../../src/utils/noteBase.ts'
import { flushEditorSaves, trackEditorSave } from '../../src/utils/editorSaveRegistry.ts'

const note = { id: 7, title: '标题', content: '第一版', tags: ['a', 'b'], note_type: 'markdown' }

test('只交改过的字段，正文带上起始版本', () => {
  const base = createNoteBase(note)
  assert.deepEqual(changesSince(base, { title: '标题', content: '第一版', tags: 'a,b', note_type: 'markdown' }), {})
  assert.deepEqual(changesSince(base, { title: '标题', content: '第二版', tags: 'a,b', note_type: 'markdown' }), { content: '第二版', baseContent: '第一版' })
  assert.deepEqual(changesSince(base, { title: '新', tags: 'a', note_type: 'markdown' }), { title: '新', tags: 'a' })
})

test('保存成功后起始版本前进；没交的字段不跟着别处的修改前进', async () => {
  const base = createNoteBase(note)
  const sent = []
  const update = async (id, changes) => { sent.push(changes); return { success: true, data: { ...note, title: '别处改的标题', content: changes.content } } }
  const payload = { title: '标题', content: '第二版', tags: 'a,b', note_type: 'markdown' }
  await saveFromBase(base, 7, payload, update)
  await saveFromBase(base, 7, { ...payload, content: '第三版' }, update)
  assert.deepEqual(sent, [{ content: '第二版', baseContent: '第一版' }, { content: '第三版', baseContent: '第二版' }])
  assert.equal((await saveFromBase(base, 7, { ...payload, content: '第三版' }, update)).success, true)
  assert.equal(sent.length, 2)
})

test('保存失败时起始版本不动', async () => {
  const base = createNoteBase(note)
  await saveFromBase(base, 7, { content: '第二版' }, async () => ({ success: false }))
  assert.equal(base.content, '第一版')
})

test('旧编辑器存失败、新编辑器把同一篇存成功后，不再拦着退出', async () => {
  trackEditorSave('old', Promise.reject(new Error('disk full')), 1)
  await assert.rejects(flushEditorSaves(), /disk full/)
  await assert.rejects(flushEditorSaves(), /disk full/)
  trackEditorSave('other', Promise.resolve(), 2)
  await assert.rejects(flushEditorSaves(), /disk full/)
  trackEditorSave('new', Promise.resolve(), 1)
  await flushEditorSaves()
})

test('真实数据库：被盖掉的版本另存成笔记，云端删除不带走刚改过的笔记', () => {
  const run = spawnSync(process.execPath, ['scripts/tests/run-electron-node.cjs', 'scripts/tests/note-overwrite.cjs'], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stdout + run.stderr)
})
