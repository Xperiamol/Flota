/**
 * 圣诞装饰的节日自动开启：12 月 18–27 日自动开一次，节后自动收起。
 * 用户在节日期间关掉就不再打开；手动改过开关后也不再替他收起。
 * mark 形如 "2026:on"（本年由这里打开的）或 "2026"（本年已处理过）。
 * 返回要做的改动，null 表示不动。
 */
export function holidayPlan(enabled, mark, date) {
  const inSeason = date.getMonth() === 11 && date.getDate() >= 18 && date.getDate() <= 27
  const year = String(date.getFullYear())
  const [markYear, auto] = String(mark || '').split(':')
  if (inSeason) {
    if (markYear === year) return null
    return enabled ? { mark: year } : { enabled: true, mark: `${year}:on` }
  }
  if (auto !== 'on') return null
  return { enabled: false, mark: markYear }
}

const KEY = 'flota.christmas.auto'

export async function applyHoliday({ enabled, apply, storage = globalThis.localStorage, date = new Date() }) {
  const plan = holidayPlan(enabled, storage.getItem(KEY), date)
  if (!plan) return
  if (plan.enabled !== undefined) await apply(plan.enabled)
  storage.setItem(KEY, plan.mark)
}

/** 用户亲手拨过开关，之后以他的选择为准 */
export function keepUserChoice(storage = globalThis.localStorage) {
  const mark = storage.getItem(KEY)
  if (mark) storage.setItem(KEY, mark.split(':')[0])
}
