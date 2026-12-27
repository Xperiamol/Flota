// TZ 必须在加载依赖 Date 的模块前设置，才能复现 +8 时区下 UTC 截断错日
process.env.TZ = 'Asia/Shanghai'

import test from 'node:test'
import assert from 'node:assert/strict'

const {
  dueDayKey,
  isTodoOverdue,
  isTodoDueToday,
  isFutureRecurringTodo,
  isTodoCompleted,
  shortDueLabel,
} = await import('../../src/utils/todoDisplayUtils.js')

const withFakeNow = (isoString, fn) => async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(isoString) })
  return fn(t)
}

test('dueDayKey: 纯日期原样返回，带时间的 UTC 按本地日期换算', () => {
  assert.equal(dueDayKey({ due_date: '2026-12-27' }), '2026-12-27')
  // 2026-12-26T22:00:00.000Z 在 Asia/Shanghai 是 2026-12-27 06:00
  assert.equal(dueDayKey({ due_date: '2026-12-26T22:00:00.000Z' }), '2026-12-27')
  // 2026-12-26T16:30:00.000Z 在 Asia/Shanghai 是 2026-12-27 00:30
  assert.equal(dueDayKey({ due_date: '2026-12-26T16:30:00.000Z' }), '2026-12-27')
  // 2026-12-27T16:00:00.000Z 在 Asia/Shanghai 是 2026-12-28 00:00
  assert.equal(dueDayKey({ due_date: '2026-12-27T16:00:00.000Z' }), '2026-12-28')
  assert.equal(dueDayKey({}), '')
  assert.equal(dueDayKey(null), '')
  assert.equal(dueDayKey({ due_date: 'not-a-date' }), '')
})

test('Asia/Shanghai 早上 8 点前的 UTC 到期时间按本地当天判定，不误算成前一天', withFakeNow('2026-12-27T10:00:00+08:00', () => {
  // 06:00 CST（UTC 仍是 12-26）
  const earlyMorningToday = { due_date: '2026-12-26T22:00:00.000Z', is_completed: 0 }
  assert.equal(isTodoOverdue(earlyMorningToday), false)
  assert.equal(isTodoDueToday(earlyMorningToday), true)

  // 昨天 23:59 CST
  const lateYesterday = { due_date: '2026-12-26T15:59:00.000Z', is_completed: 0 }
  assert.equal(isTodoOverdue(lateYesterday), true)
  assert.equal(isTodoDueToday(lateYesterday), false)

  // 纯日期保持一致
  assert.equal(isTodoOverdue({ due_date: '2026-12-26', is_completed: 0 }), true)
  assert.equal(isTodoOverdue({ due_date: '2026-12-27', is_completed: 0 }), false)
  assert.equal(isTodoDueToday({ due_date: '2026-12-27' }), true)

  // 重复待办：下一周期在明天 00:30 CST（UTC 仍是 12-27）
  const nextCycleEarly = {
    repeat_type: 'daily',
    due_date: '2026-12-27T16:30:00.000Z',
    completions: JSON.stringify(['2026-12-27']),
  }
  assert.equal(isFutureRecurringTodo(nextCycleEarly), true)
  assert.equal(isTodoCompleted(nextCycleEarly), false)

  // 重复待办：今天 07:00 CST（UTC 仍是 12-26）已完成
  const todayCycleEarly = {
    repeat_type: 'daily',
    due_date: '2026-12-26T23:00:00.000Z',
    completions: JSON.stringify(['2026-12-27']),
  }
  assert.equal(isFutureRecurringTodo(todayCycleEarly), false)
  assert.equal(isTodoCompleted(todayCycleEarly), true)
}))

test('shortDueLabel: 中文同一年省略年份，跨年带年份，今天/明天保持简写', withFakeNow('2026-06-15T10:00:00+08:00', () => {
  assert.equal(shortDueLabel({ due_date: '2026-06-15' }), '今天')
  assert.equal(shortDueLabel({ due_date: '2026-06-14T23:30:00.000Z' }), '今天 07:30')
  assert.equal(shortDueLabel({ due_date: '2026-06-16' }), '明天')
  assert.equal(shortDueLabel({ due_date: '2026-08-29' }), '8/29')
  assert.equal(shortDueLabel({ due_date: '2026-08-29T12:00:00.000Z' }), '8/29 20:00')
  assert.equal(shortDueLabel({ due_date: '2025-12-03' }), '2025/12/3')
  assert.equal(shortDueLabel({ due_date: '2025-12-03T12:00:00.000Z' }), '2025/12/3 20:00')
  assert.equal(shortDueLabel({ due_date: '2027-01-05' }), '2027/1/5')
  assert.equal(shortDueLabel({ due_date: '2027-01-04T23:30:00.000Z' }), '2027/1/5 07:30')
}))

test('shortDueLabel: 年末跨年明天仍显示明天，后天带年份', withFakeNow('2026-12-31T10:00:00+08:00', () => {
  assert.equal(shortDueLabel({ due_date: '2027-01-01' }), '明天')
  assert.equal(shortDueLabel({ due_date: '2027-01-02' }), '2027/1/2')
}))

test('shortDueLabel: 英文界面同样成立', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-06-15T10:00:00+08:00') })
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'window', { value: {}, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (key) => (key === 'flota-language' ? 'en-US' : null) },
    configurable: true,
    writable: true,
  })
  try {
    // 通过 esbuild 独立打包避免 Node ESM 缓存共享 zh-CN 版 tr.mjs
    const { build } = await import('esbuild')
    const out = await build({
      entryPoints: ['src/utils/todoDisplayUtils.js'],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    })
    const { shortDueLabel: enShortDueLabel } = await import(
      `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`
    )
    assert.equal(enShortDueLabel({ due_date: '2026-06-15' }), 'Today')
    assert.equal(enShortDueLabel({ due_date: '2026-06-16' }), 'Tomorrow')
    assert.equal(enShortDueLabel({ due_date: '2026-08-29' }), '8/29')
    assert.equal(enShortDueLabel({ due_date: '2026-08-29T12:00:00.000Z' }), '8/29 20:00')
    assert.equal(enShortDueLabel({ due_date: '2025-12-03' }), '2025/12/3')
    assert.equal(enShortDueLabel({ due_date: '2027-01-05' }), '2027/1/5')
  } finally {
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow)
    else delete globalThis.window
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage)
    else delete globalThis.localStorage
  }
})
