import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const script = fileURLToPath(new URL('./native-repeat.cjs', import.meta.url))
for (const timezone of ['Asia/Shanghai', 'America/New_York', 'UTC']) {
  test('repeat parity in ' + timezone, () => {
    const result = execFileSync(process.execPath, [script], {
      env: { ...process.env, TZ: timezone },
      encoding: 'utf8',
    })
    assert.match(result, /^RESULT repeat parity/m)
  })
}
