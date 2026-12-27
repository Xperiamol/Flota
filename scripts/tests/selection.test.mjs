import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { range, retain, selectAll, toggle } from '../../src/utils/selection.mjs'

const order = [1, 2, 3, 4, 5]

test('toggle 不改原集合', () => {
  const base = new Set([1])
  assert.deepEqual([...toggle(base, 2)], [1, 2])
  assert.deepEqual([...toggle(base, 1)], [])
  assert.deepEqual([...base], [1])
})

test('range 两个方向都能选一段，往回拖从 base 重算', () => {
  const base = new Set([5])
  assert.deepEqual([...range(order, 2, 4, base)].sort(), [2, 3, 4, 5])
  assert.deepEqual([...range(order, 4, 2, base)].sort(), [2, 3, 4, 5])
  assert.deepEqual([...range(order, 2, 3, base)].sort(), [2, 3, 5])
  assert.deepEqual([...range(order, 1, 3, new Set([1, 2, 3, 4]), false)], [4])
  assert.deepEqual([...range(order, 99, 3, new Set())], [3])
  assert.deepEqual([...range(order, 1, 99, base)], [5])
})

test('retain 去掉不可见项，没变化时返回原集合', () => {
  const kept = new Set([1, 2])
  assert.equal(retain(order, kept), kept)
  assert.deepEqual([...retain([2, 3], kept)], [2])
  assert.deepEqual([...selectAll(order)], order)
})

test('多选的使用方只调用 hook 提供的方法（批量删除后曾调用不存在的 clearSelection 而崩溃）', () => {
  const read = (path) => readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8')
  const hook = read('hooks/useMultiSelect.js')
  const provided = hook.slice(hook.lastIndexOf('return {'))
  for (const file of ['components/notes/NoteList.jsx', 'components/todos/TodoList.jsx']) {
    for (const [, name] of read(file).matchAll(/\b(?:multiSelect|ms)\.(\w+)/g)) {
      assert.match(provided, new RegExp(`\\b${name}\\b`), `${file}: ${name}`)
    }
  }
})
