import test from 'node:test'
import assert from 'node:assert/strict'
import { fitCount } from '../../src/utils/fitCount.mjs'

const opts = { gap: 4, moreHeight: 18 }

test('全部放得下就不留「还有」的位置', () => {
  assert.equal(fitCount([30, 30, 30], { ...opts, available: 98 }), 3)
  assert.equal(fitCount([], { ...opts, available: 0 }), 0)
})

test('放不下时只算完整的条目和「还有」那一行', () => {
  assert.equal(fitCount([30, 30, 30], { ...opts, available: 97 }), 2)
  assert.equal(fitCount([30, 30, 30], { ...opts, available: 86 }), 2)
  assert.equal(fitCount([30, 30, 30], { ...opts, available: 85 }), 1)
  assert.equal(fitCount([30, 30], { ...opts, available: 40 }), 0)
})

test('高矮不一按实际高度算', () => {
  assert.equal(fitCount([22, 22, 30, 22], { ...opts, available: 72 }), 2)
})

test('只量了前几条时仍要留「还有」', () => {
  assert.equal(fitCount([22, 22], { ...opts, total: 9, available: 60 }), 1)
})
