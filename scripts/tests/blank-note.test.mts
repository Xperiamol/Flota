import assert from 'node:assert/strict'
import test from 'node:test'
import blankNote from '../../electron/utils/blankNote.js'

const { isBlankNote } = blankNote

const blank = { title: '', content: '', tags: [], note_type: 'markdown', is_deleted: 0 }

test('a quick note with nothing written is blank', () => {
  assert.equal(isBlankNote(blank), true)
  assert.equal(isBlankNote({ ...blank, content: ' \n\n', tags: '' }), true)
})

test('anything the user touched is kept', () => {
  for (const change of [
    { title: 'a' }, { content: 'x' }, { tags: ['t'] }, { tags: 't' }, { is_pinned: 1 },
    { is_favorite: 1 }, { is_deleted: 1 }, { note_type: 'whiteboard' }
  ]) assert.equal(isBlankNote({ ...blank, ...change }), false, JSON.stringify(change))
  assert.equal(isBlankNote(null), false)
})
