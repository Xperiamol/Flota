// 本地判断一句话是不是待办，不联网。规则与手机端 data/util/TaskHint.kt 保持一致。
// 宁可漏掉也不误报：必须同时有「要做的事」（提醒语气或动作词）和「将来的时间」。

const CUE = /记得|别忘|提醒我|记一下要|需要|要去|得去|待办/
const ACTION = /交|开会|会议|发给|发送|回复|打电话|联系|约|买|取|还款|还给|缴|付款|续费|预约|出发|面试|考试|答辩|截止|[Dd][Dd][Ll]|汇报|评审|上线|复查|接|送|寄|订票|报名|体检|就诊|挂号|登机|起飞|发车|检票|开演|入住|开售|开抢|抢票|放票/
const PAST = /昨天|昨晚|前天|上周|上星期|上个月|去年|刚才|刚刚/
const QUESTION = /(吗|呢|[?？])\s*$/

const RELATIVE_DAY = /大后天|后天|明天|明早|明晚|今天|今晚|今早/
const WEEKDAY = /(下下|下个|下|本|这个|这)?(?:周|星期|礼拜)([一二三四五六日天末])/
const MONTH_DAY = /(?<!\d)(\d{1,2})月(\d{1,2})[日号]/
// 截图、短信里常见的写法：2026-12-30
const FULL_DATE = /(?<!\d)(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/
// 图片识别常把日期和时间之间的空格吃掉：2026-12-3014:00
const GLUED_TIME = /(20\d{2}[-/.]\d{1,2}[-/.](?:3[01]|[12]\d|0?[1-9]))(?=(?:[01]\d|2[0-3])[:：]\d{2})/g
export const unglueDateTime = (text) => text.replace(GLUED_TIME, '$1 ')
/** 写明了哪一天，不依赖「今天是几号」 */
export const hasAbsoluteDate = (text) => MONTH_DAY.test(text) || FULL_DATE.test(text)
const DAY_OF_MONTH = /(?<![月\d])(\d{1,2})号(?![楼线门房院厅机店桌位])/

const PERIOD = '凌晨|早上|早晨|今早|明早|上午|中午|下午|傍晚|晚上|今晚|明晚'
const SPOKEN_TIME = new RegExp(`(${PERIOD})?\\s*(\\d{1,2}|[一二两三四五六七八九十]{1,3})\\s*[点时](?![点建意想内问要看心钟])(半|一刻|三刻|([0-5]?\\d)分?)?`, 'g')
const CLOCK_TIME = new RegExp(`(${PERIOD})?\\s*(?<!\\d)([01]?\\d|2[0-3])[:：]([0-5]\\d)(?!\\d)`)

const WEEKDAY_INDEX = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 末: 5, 日: 6, 天: 6 }
const DIGITS = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

const pad = (value: number) => String(value).padStart(2, '0')
export const dateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
export const dayDiff = (from: Date, to: Date) => Math.round(((addDays(to, 0) as any) - (addDays(from, 0) as any)) / 86400000)

const dateOf = (year, month, day) => {
  const date = new Date(year, month - 1, day)
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null
}

function dateIn(line, today) {
  const full = FULL_DATE.exec(line)
  if (full) {
    const date = dateOf(Number(full[1]), Number(full[2]), Number(full[3]))
    return date && date >= today ? date : null
  }
  const relative = RELATIVE_DAY.exec(line)
  if (relative) {
    const offset = relative[0] === '大后天' ? 3 : relative[0] === '后天' ? 2 : relative[0].startsWith('明') ? 1 : 0
    return addDays(today, offset)
  }
  const weekday = WEEKDAY.exec(line)
  if (weekday) {
    const [, prefix, name] = weekday
    const target = WEEKDAY_INDEX[name]
    const current = (today.getDay() + 6) % 7
    const monday = addDays(today, -current)
    if (prefix === '下下') return addDays(monday, 14 + target)
    if (prefix === '下' || prefix === '下个') return addDays(monday, 7 + target)
    if (prefix) {
      const date = addDays(monday, target)
      return date < today ? null : date
    }
    return addDays(today, (target - current + 7) % 7)
  }
  const monthDay = MONTH_DAY.exec(line)
  if (monthDay) {
    const month = Number(monthDay[1])
    const day = Number(monthDay[2])
    const date = dateOf(today.getFullYear(), month, day)
    if (!date) return null
    return date < today ? dateOf(today.getFullYear() + 1, month, day) : date
  }
  const dayOfMonth = DAY_OF_MONTH.exec(line)
  if (dayOfMonth) {
    const day = Number(dayOfMonth[1])
    const month = new Date(today.getFullYear(), today.getMonth() + (day < today.getDate() ? 1 : 0), 1)
    return dateOf(month.getFullYear(), month.getMonth() + 1, day)
  }
  return null
}

function chineseNumber(text) {
  const ten = text.indexOf('十')
  if (ten < 0) return text.length === 1 ? DIGITS[text] ?? null : null
  const tens = ten === 0 ? 1 : DIGITS[text[0]]
  const ones = ten === text.length - 1 ? 0 : DIGITS[text[text.length - 1]]
  return tens == null || ones == null ? null : tens * 10 + ones
}

function timeOf(period, hour, minute, assumeAfternoon) {
  if (hour > 23 || minute > 59) return null
  let adjusted = hour
  if (['下午', '傍晚', '晚上', '今晚', '明晚'].includes(period) && hour < 12) adjusted = hour + 12
  else if (period === '中午' && hour < 3) adjusted = hour + 12
  else if (period === '凌晨' && hour === 12) adjusted = 0
  // 口语里的「三点开会」指下午
  else if (!period && assumeAfternoon && hour >= 1 && hour <= 6) adjusted = hour + 12
  return { hour: adjusted, minute }
}

function timeIn(line, hasDate) {
  const clock = CLOCK_TIME.exec(line)
  if (clock) return timeOf(clock[1] || '', Number(clock[2]), Number(clock[3]), false)
  for (const match of line.matchAll(SPOKEN_TIME)) {
    const period = match[1] || ''
    const raw = match[2]
    const digits = /^\d+$/.test(raw)
    // 「早一点」「改两点」不是时间：没有时段词时要求有日期或用数字书写
    if (!period && !hasDate && !digits) continue
    if (!period && raw === '一') continue
    const hour = digits ? Number(raw) : chineseNumber(raw)
    if (hour == null) continue
    const part = match[3] || ''
    const minute = !part ? 0 : part === '半' ? 30 : part === '一刻' ? 15 : part === '三刻' ? 45 : Number(match[4] ?? part.length)
    const time = timeOf(period, hour, minute, true)
    if (time) return time
  }
  return null
}

export function dayLabel(day, today) {
  const diff = dayDiff(today, day)
  if (diff === 0) return '今天'
  if (diff === 1) return '明天'
  if (diff === 2) return '后天'
  return `${day.getMonth() + 1}月${day.getDate()}日`
}

/** @returns {{ dueDate: string, hasTime: boolean, label: string } | null} */
export function detectTaskHint(text, now = new Date()) {
  const line = String(text || '').trim().replace(GLUED_TIME, '$1 ')
  if (line.length < 4 || line.length > 80 || line.includes('\n')) return null
  if (PAST.test(line) || QUESTION.test(line)) return null
  const reminding = CUE.test(line)
  if (!reminding && !ACTION.test(line)) return null
  // 没有提醒语气时，「开了」「见过」这类是在记已经发生的事
  if (!reminding && (line.includes('了') || line.includes('过'))) return null

  const today = addDays(now, 0)
  const date = dateIn(line, today)
  const time = timeIn(line, date != null)
  if (!date && !time) return null

  const afterNow = time && (time.hour * 60 + time.minute) > (now.getHours() * 60 + now.getMinutes())
  const day = date ?? (afterNow ? today : addDays(today, 1))
  if (!time) return { dueDate: dateKey(day), hasTime: false, label: dayLabel(day, today) }
  const clock = `${pad(time.hour)}:${pad(time.minute)}`
  return { dueDate: `${dateKey(day)} ${clock}:00`, hasTime: true, label: `${dayLabel(day, today)} ${clock}` }
}
