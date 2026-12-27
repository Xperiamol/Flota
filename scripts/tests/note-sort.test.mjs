import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sortNotes, DEFAULT_NOTE_SORT } from '../../src/utils/noteSort.mjs'

test('笔记默认保留原列表引用', () => {
  const notes = [{ title: '笔记', is_pinned: 1 }, { title: '另一篇' }]
  assert.strictEqual(sortNotes(notes, DEFAULT_NOTE_SORT), notes)
  assert.strictEqual(sortNotes(notes), notes)
  assert.strictEqual(sortNotes(notes, 'unknown'), notes)
})

test('笔记标题使用中文自然顺序，置顶在前，空标题在同组末尾', () => {
  const notes = Object.freeze([
    { title: '笔记10' },
    { title: ' ' },
    { title: 'Alpha 10' },
    { title: '笔记2' },
    { title: 'Alpha 2' },
    { title: 'Zeta', is_pinned: 1 },
    { title: '阿尔法' },
  ])
  assert.deepEqual(sortNotes(notes, 'title').map(({ title }) => title), [
    'Zeta', '阿尔法', '笔记2', '笔记10', 'Alpha 2', 'Alpha 10', ' ',
  ])
})

test('笔记按创建时间倒序，支持 SQLite 日期和时间戳，无效日期排在同组末尾', () => {
  const notes = Object.freeze([
    { id: 1, created_at: 'invalid' },
    { id: 2, created_at: '2025-01-02 13:00:00' },
    { id: 3, created_at: 1735819200000 },
    { id: 4, is_pinned: 1, created_at: null },
    { id: 5, created_at: null },
  ])
  assert.deepEqual(sortNotes(notes, 'createdAt').map(({ id }) => id), [4, 2, 3, 1, 5])
})
