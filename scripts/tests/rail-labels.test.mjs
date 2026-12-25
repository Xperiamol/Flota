import assert from 'node:assert/strict'
import { test } from 'node:test'
import { railLabels } from '../../src/utils/railLabels.mjs'

test('rail labels skip leading decoration and keep emoji and supplementary characters', () => {
  assert.deepEqual(railLabels([' …… +笔记', ' # 🚀发射', '𠮷野', ' 42']), ['笔', '🚀', '𠮷', '4'])
  assert.deepEqual(railLabels(['🚀 甲', '🚀 乙']), ['🚀甲', '🚀乙'])
})

test('rail labels distinguish titles with the same first character', () => {
  assert.deepEqual(railLabels(['灵感记录 1', '灵感记录 2', '产品周会', '产品复盘']), ['灵1', '灵2', '产周', '产复'])
  assert.deepEqual(railLabels(['项目甲一', '项目甲二', '项目乙一']), ['项甲', '项二', '项乙'])
})

test('rail labels handle empty, identical and prefix titles', () => {
  assert.deepEqual(railLabels(['', '   ', ' ·+ ', '笔', '笔  记', '笔  记']), ['·', '·', '·', '笔', '笔记', '笔记'])
  assert.deepEqual(railLabels(['笔记', '笔记二']), ['笔记', '笔二'])
})
