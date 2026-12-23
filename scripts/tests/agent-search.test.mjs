import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

function runSQLiteCase(file) {
  const run = file => fileURLToPath(new URL(file, import.meta.url))
  const result = spawnSync(process.execPath, [
    run('./run-electron-node.cjs'), run(file)
  ], { encoding: 'utf8' })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stdout + result.stderr)
}

test('Agent search ranks and filters real SQLite notes and todos', () => runSQLiteCase('./agent-search.cjs'))
test('locked notes stay inside the app across real SQLite integration surfaces', () => runSQLiteCase('./locked-note-boundaries.cjs'))
