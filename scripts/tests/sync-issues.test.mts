import test from 'node:test'
import assert from 'node:assert/strict'
import { moduleError } from '../../src/utils/syncIssues.ts'

test('a detailed sync error only marks its module', () => {
  const v3 = {
    lastError: 'Sync failed',
    lastIssues: [{ level: 'error', kind: 'notes' }, { level: 'warning', kind: 'images' }],
  }
  assert.equal(moduleError(v3, 'notes'), 'Sync failed')
  assert.equal(moduleError(v3, 'images'), null)
  assert.equal(moduleError(v3, 'settings'), null)
})

test('a sync error without details marks every module', () => {
  for (const lastIssues of [undefined, []]) {
    assert.equal(moduleError({ lastError: 'Offline', lastIssues }, 'notes'), 'Offline')
    assert.equal(moduleError({ lastError: 'Offline', lastIssues }, 'images'), 'Offline')
  }
})

test('sync warnings alone do not mark a module as failed', () => {
  const v3 = { lastError: null, lastIssues: [{ level: 'warning', kind: 'images' }] }
  assert.equal(moduleError(v3, 'images'), null)
  assert.equal(moduleError(v3, 'notes'), null)
})
