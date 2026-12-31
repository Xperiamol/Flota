import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { sharePages } = createRequire(import.meta.url)('../../electron/utils/sharePages.js')

test('keeps a short note on one image', () => {
  assert.deepEqual(sharePages(900, 1000, [[0, 900]], []), [[0, 900]])
})

test('moves a whole paragraph to the next image', () => {
  const blocks = [[0, 600], [610, 1210], [1220, 1500]]
  assert.deepEqual(sharePages(1500, 1000, blocks, []), [[0, 610], [610, 1500]])
})

test('splits a paragraph taller than one image between lines only', () => {
  const lines = Array.from({ length: 100 }, (_, i) => [i * 30 + 4, i * 30 + 26])
  const pages = sharePages(3000, 1000, [[0, 3000]], lines)
  assert.ok(pages.length > 3)
  assert.equal(pages.at(-1)[1], 3000)
  pages.forEach(([start, end], i) => {
    assert.equal(start, i ? pages[i - 1][1] : 0)
    assert.ok(end > start && end - start <= 1000)
    assert.ok(lines.every(([top, bottom]) => end <= top || end >= bottom), `cut through a line at ${end}`)
  })
})

test('steps above overlapping lines in neighbouring table cells', () => {
  assert.deepEqual(sharePages(1500, 1000, [[0, 1500]], [[990, 1010], [975, 995]]), [[0, 975], [975, 1500]])
})

test('still makes progress on an image taller than a page', () => {
  assert.deepEqual(sharePages(2500, 1000, [[0, 2500]], [[0, 2500]]), [[0, 1000], [1000, 2000], [2000, 2500]])
})
