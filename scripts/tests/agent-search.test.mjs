import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

test('Agent search ranks and filters real SQLite notes and todos', () => {
  const run = file => fileURLToPath(new URL(file, import.meta.url))
  const result = spawnSync(process.execPath, [
    run('./run-electron-node.cjs'), run('./agent-search.cjs')
  ], { encoding: 'utf8' })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stdout + result.stderr)
})
