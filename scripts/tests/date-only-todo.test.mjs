import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const out = await build({ entryPoints: ['src/utils/timeZoneUtils.js'], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent' })
const { default: TimeZoneUtils } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

test('纯日期按本地日期解析，时刻是零点而不是按 UTC 偏移后的钟点', () => {
  const date = TimeZoneUtils.toDate('2026-12-25')
  assert.deepEqual([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()], [2026, 11, 25, 0])
  assert.equal(TimeZoneUtils.isDateOnly('2026-12-25'), true)
  assert.equal(TimeZoneUtils.isDateOnly('2026-12-25T00:00:00.000Z'), false)
})
