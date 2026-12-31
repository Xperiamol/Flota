const assert = require('node:assert/strict')
const { addDays, addWeeks, addMonths, addYears, format, parseISO, isValid } = require('date-fns')

const datePattern = "yyyy-MM-dd'T'HH:mm:ss"
const wallPattern = "u-MM-dd'T'HH:mm:ss"

function oldWeekly(date, days, interval) {
  const weekdays = days.split(',').map(day => parseInt(day.trim()))
    .filter(day => day >= 1 && day <= 7).map(day => day % 7).sort((a, b) => a - b)
  if (!weekdays.length) return format(addWeeks(date, interval), datePattern)
  const current = date.getDay()
  const next = weekdays.find(day => day > current)
  const offset = next === undefined
    ? 7 - current + weekdays[0] + (interval > 1 ? (interval - 1) * 7 : 0)
    : next - current
  return format(addDays(date, offset), datePattern)
}

const Legacy = {
  calculateNextDueDate(current, type, interval = 1, days = '') {
    if (!current || type === 'none') return null
    try {
      if (typeof current === 'string') {
        if (/Z$|[+-]\d{2}:\d{2}$/.test(current)) {
          const zoned = new Date(current)
          if (isValid(zoned)) current = format(zoned, wallPattern)
        }
        current = parseISO(current)
      }
      if (!isValid(current)) return null
      if (type === 'weekly' && days) return oldWeekly(current, days, interval)
      const advance = { daily: addDays, weekly: addWeeks, monthly: addMonths, yearly: addYears, custom: addDays }[type]
      return advance ? format(advance(current, interval), datePattern) : null
    } catch {
      return null
    }
  },
  gcCompletions(completions, keepDays = 90) {
    if (!completions?.length) return []
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - keepDays)
    const key = format(cutoff, 'yyyy-MM-dd')
    return completions.filter(day => day >= key)
  }
}
const Repeat = require('../../electron/utils/repeatUtils')

let seed = 0x29feb
function random(limit) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed % limit
}

const types = ['daily', 'weekly', 'monthly', 'yearly', 'custom', 'none', 'unknown']
const masks = Array.from({ length: 128 }, (_, mask) =>
  Array.from({ length: 7 }, (_, bit) => bit + 1).filter(day => mask & (1 << (day - 1))).join(','))
const specialDays = ['0,-1,8,foo', '  +2 , 4foo , 0x7 ', '0X1, 1, 7.5, 6e7', '7,7,0,２', '1,2,3,4,5,6,7', ' \uFEFF4,\u00857,2']
const edgeDates = [
  '2000-02-29T02:30:01', '2024-02-29T23:59:59', '2025-12-31T23:59:59',
  '2025-01-31T17:00:00', '2024-01-31T17:00:00', '2023-04-30T10:00:00',
  '2026-03-07T02:30:00', '2026-03-08T02:30:00', '2026-03-09T02:30:00',
  '2026-03-01T02:30:00', '2026-02-08T02:30:00', '2024-03-10T02:30:00',
  '2025-11-02T01:30:00', '2026-11-01T01:30:00', '2026-11-01T06:30:00Z',
  '2026-11-01T01:30:00-05:00', '2026-03-08T07:30:00Z', '2026-03-08T02:30:00-05:00',
  '1991-04-13T02:30:00', '1991-04-14T02:30:00', '1991-09-15T01:30:00',
  '2024-02-30', '2025-W01-1', '2024-060', 'bad', null,
  '0000-01-01T00:00:00', '0099-12-31T23:00:00', '-000001-03-01T00:00:00',
  '+275760-08-13T00:00:00', '-271821-05-21T00:00:00',
  new Date('2026-11-01T06:30:00Z'),
]
const intervals = Array.from({ length: 49 }, (_, index) => index - 24).filter(Boolean)
let count = 0

function check(date, type, interval, days) {
  const expected = Legacy.calculateNextDueDate(date, type, interval, days)
  const actual = Repeat.calculateNextDueDate(date, type, interval, days)
  assert.equal(actual, expected, JSON.stringify({ date, type, interval, days }))
  count++
}

const originalError = console.error
console.error = () => {}
try {
  for (let i = 0; i < 200_000; i++) {
    const y = 1970 + random(130)
    const m = 1 + random(12)
    const d = 1 + random(28)
    const formatNumber = n => String(n).padStart(2, '0')
    const randomDate = [y, m, d].map(formatNumber).join('-') + 'T' +
      [random(24), random(60), random(60)].map(formatNumber).join(':')
    const zone = ['', '', 'Z', '+08:00', '-04:00'][random(5)]
    const date = i % 4 === 0 ? edgeDates[random(edgeDates.length)] : randomDate + zone
    let days = masks[random(128)]
    if (i % 5 === 0) days = [days, specialDays[random(specialDays.length)]].join(',')
    check(date, types[random(types.length)], intervals[random(intervals.length)], days)
  }

  for (const date of edgeDates) {
    for (const type of types) {
      for (const interval of [-24, -1, 1, 2, 12, 24, -1.5, 0.5, undefined]) {
        check(date, type, interval, '1,7')
      }
    }
  }

  if (process.env.TZ === 'America/New_York') {
    const cases = [
      ['2026-03-07T02:30:00', 'daily', 1, '', '2026-03-08T03:30:00'],
      ['2026-03-01T02:30:00', 'weekly', 1, '7', '2026-03-08T03:30:00'],
      ['2026-02-08T02:30:00', 'monthly', 1, '', '2026-03-08T03:30:00'],
      ['2025-03-08T02:30:00', 'yearly', 1, '', '2026-03-08T03:30:00'],
      ['2026-03-08T02:30:00', 'custom', 1, '', '2026-03-09T03:30:00'],
    ]
    for (const [date, type, interval, days, expected] of cases) {
      assert.equal(Repeat.calculateNextDueDate(date, type, interval, days), expected)
      check(date, type, interval, days)
    }
  }

  const sunday = new Date(2026, 2, 8, 4, 30)
  for (const days of [...masks, ...specialDays]) {
    for (const interval of intervals) {
      check(sunday, 'weekly', interval, days)
    }
  }

  check(sunday, 'custom', 2, 'unused')
  // 间隔统一转成数字，缺失或无效时按 1
  for (const [interval, expected] of [['2', '2026-05-03T10:00:00'], [0, '2026-05-02T10:00:00'], [null, '2026-05-02T10:00:00'], ['x', '2026-05-02T10:00:00']]) {
    assert.equal(Repeat.calculateNextDueDate('2026-05-01T10:00:00', 'daily', interval), expected)
  }

  const dates = ['1900-01-01', '2024-02-29', '2040-02-01', '2025-12-31', '2026-01-01', '2024-02-29', '𠀀', '\uFFFF', '🌙', '\uD800']
  for (const keep of [undefined, -20_000, -1, 0, 1, 90, 400, 2000, 1.5, -1.5]) {
    for (const input of [dates.slice(0, 6), dates, [...dates, null, 123, true, {}], []]) {
      assert.deepEqual(Repeat.gcCompletions(input, keep), Legacy.gcCompletions(input, keep))
    }
  }
} finally {
  console.error = originalError
}
console.log('RESULT repeat parity', process.env.TZ, count, 'date cases')
