import { tr } from './tr.mjs'
import { toDateKey } from './todoDisplayUtils.js'

/**
 * 右键菜单里的改期选项。重复待办改截止日会挪动整个周期、已完成的没有改期的意义，都不给；
 * 本来就是那天的不列。
 */
export function rescheduleOptions(todo, now = new Date()) {
  if (!todo?.id || todo.completed || todo.is_completed || (todo.repeat_type && todo.repeat_type !== 'none')) return []
  const inDays = (days) => toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days))
  const due = todo.due_date
    ? toDateKey(/^\d{4}-\d{2}-\d{2}$/.test(todo.due_date) ? new Date(`${todo.due_date}T00:00`) : new Date(todo.due_date))
    : null
  return [
    { label: tr('改到今天'), day: inDays(0) },
    { label: tr('改到明天'), day: inDays(1) },
    { label: tr('改到下周一'), day: inDays(((8 - now.getDay()) % 7) || 7) },
  ].filter((option, index, all) => option.day !== due && all.findIndex((other) => other.day === option.day) === index)
}
