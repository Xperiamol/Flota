import test from 'node:test'
import assert from 'node:assert/strict'
import { continueList } from '../../src/utils/continueList.ts'

// | 是光标；返回按回车后的结果
const enter = (marked: string) => {
  const caret = marked.indexOf('|')
  const text = marked.replace('|', '')
  const edit = continueList(text, caret)
  if (!edit) return null
  const out = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return out.slice(0, edit.caret) + '|' + out.slice(edit.caret)
}

test('every kind of list continues on Enter', () => {
  assert.equal(enter('- a|'), '- a\n- |')
  assert.equal(enter('* a|b'), '* a\n* |b')
  assert.equal(enter('  + a|\nx'), '  + a\n  + |\nx')
  assert.equal(enter('9) a|'), '9) a\n10) |')
  assert.equal(enter('- [x] a|'), '- [x] a\n- [ ] |')
})

test('Enter on an empty item leaves the list', () => {
  assert.equal(enter('- a\n- |'), '- a\n|')
  assert.equal(enter('- [ ] |\nb'), '|\nb')
})

test('ordered lists renumber what follows', () => {
  assert.equal(enter('1. a|\n2. b\n   - x\n3. c\n\n1. z'), '1. a\n2. |\n3. b\n   - x\n4. c\n\n1. z')
  assert.equal(enter('1. a\n2. |\n3. b\n4. c'), '1. a\n|\n2. b\n3. c')
  assert.equal(enter('1. a|\ntext\n2. b'), '1. a\n2. |\ntext\n2. b')
})

test('other text is left to the browser', () => {
  for (const text of ['a|', '|- a', '-| a', '---|', '**a**|', '> a|', '2027.1 x|', '```\n- a|\n```']) assert.equal(enter(text), null, text)
  assert.equal(enter('```\nx\n```\n- a|'), '```\nx\n```\n- a\n- |')
})
