import test from 'node:test'
import assert from 'node:assert/strict'
import { holidayPlan, applyHoliday, keepUserChoice } from '../../src/utils/holiday.ts'

const day = (month, date, year = 2026) => new Date(year, month - 1, date, 12)

test('turns decorations on once during the season and off afterwards', () => {
  assert.deepEqual(holidayPlan(false, null, day(12, 24)), { enabled: true, mark: '2026:on' })
  assert.equal(holidayPlan(true, '2026:on', day(12, 25)), null)
  assert.deepEqual(holidayPlan(true, '2026:on', day(12, 28)), { enabled: false, mark: '2026' })
  assert.deepEqual(holidayPlan(true, '2026:on', day(1, 2, 2027)), { enabled: false, mark: '2026' })
  assert.equal(holidayPlan(false, null, day(12, 17)), null)
})

test('respects the choice made by the user', async () => {
  const store = new Map()
  const storage: any = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) }
  let enabled = false
  const apply = value => { enabled = value }
  await applyHoliday({ enabled, apply, storage, date: day(12, 20) })
  assert.equal(enabled, true)
  // 节日里关掉：当年不再打开
  enabled = false
  keepUserChoice(storage)
  await applyHoliday({ enabled, apply, storage, date: day(12, 21) })
  assert.equal(enabled, false)
  // 又手动打开：节后也不替他关
  enabled = true
  await applyHoliday({ enabled, apply, storage, date: day(12, 30) })
  assert.equal(enabled, true)
})

test('leaves decorations that were already on alone', () => {
  assert.deepEqual(holidayPlan(true, null, day(12, 24)), { mark: '2026' })
  assert.equal(holidayPlan(true, '2026', day(12, 28)), null)
})
