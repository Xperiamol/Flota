import test from 'node:test'
import assert from 'node:assert/strict'
import { rescheduleOptions } from '../../src/utils/todoReschedule.js'

const thursday = new Date(2026, 11, 24, 10)
const days = (todo, now = thursday) => rescheduleOptions({ id: 1, ...todo }, now).map(({ day }) => day)

test('offers today, tomorrow and next Monday, skipping the current due day', () => {
  assert.deepEqual(days({}), ['2026-12-24', '2026-12-25', '2026-12-28'])
  assert.deepEqual(days({ due_date: '2026-12-24' }), ['2026-12-25', '2026-12-28'])
  assert.deepEqual(days({ due_date: new Date(2026, 11, 25, 23, 30).toISOString() }), ['2026-12-24', '2026-12-28'])
  // 周日的「明天」就是下周一，只列一次
  assert.deepEqual(days({}, new Date(2026, 11, 27)), ['2026-12-27', '2026-12-28'])
  assert.deepEqual(days({}, new Date(2026, 11, 28)), ['2026-12-28', '2026-12-29', '2027-01-04'])
})

test('offers nothing for repeating or finished todos', () => {
  assert.deepEqual(days({ repeat_type: 'daily' }), [])
  assert.deepEqual(days({ completed: true }), [])
  assert.deepEqual(days({ is_completed: 1 }), [])
  assert.deepEqual(rescheduleOptions(null), [])
})
