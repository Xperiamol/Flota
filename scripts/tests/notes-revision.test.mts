import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldSkipReload } from '../../src/store/notesFreshness.ts'

const matching: any = {
  ifChanged: true,
  hasOptions: false,
  loadedRevision: 7,
  currentRevision: 7,
  noteCount: 1
}

test('skips a full reload only when a nonempty list has the same integer revision', () => {
  assert.equal(shouldSkipReload(matching), true)
})

test('reloads when ifChanged is false or query options are present', () => {
  assert.equal(shouldSkipReload({ ...matching, ifChanged: false }), false)
  assert.equal(shouldSkipReload({ ...matching, hasOptions: true }), false)
})

test('reloads when either revision is not an integer or revisions differ', () => {
  for (const loadedRevision of [null, '7', 7.5, NaN]) {
    assert.equal(shouldSkipReload({ ...matching, loadedRevision }), false)
  }
  for (const currentRevision of [null, '7', 7.5, NaN, 8]) {
    assert.equal(shouldSkipReload({ ...matching, currentRevision }), false)
  }
})

test('reloads when the current note list is empty', () => {
  assert.equal(shouldSkipReload({ ...matching, noteCount: 0 }), false)
})
