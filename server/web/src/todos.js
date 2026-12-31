import RepeatUtils from './repeat.js'
import { locale, t } from './i18n.js'

export const repeats = todo => !!todo.repeat_type && todo.repeat_type !== 'none' && !!todo.due_date
export const isDone = todo => (repeats(todo) ? RepeatUtils.isCompletedForToday(todo.completions, todo.repeat_type) : !!todo.done)
export const dueDay = todo => (todo.due_date ? String(RepeatUtils.toLocalNaive(todo.due_date)).slice(0, 10) : '')
export const dueTime = todo => (todo.has_time && todo.due_date ? String(RepeatUtils.toLocalNaive(todo.due_date)).slice(11, 16) : '')
export const todayKey = () => RepeatUtils.todayKey()

/** 与桌面端 TodoService.toggleTodoComplete、手机端 toggleComplete 相同的规则。日期按这台设备的时区算。 */
export function toggle(todo) {
  if (!repeats(todo)) return { done: !todo.done }
  const today = todayKey()
  const due = RepeatUtils.toLocalNaive(todo.due_date)
  const completions = RepeatUtils.parseCompletions(todo.completions)
  if (completions.includes(today)) return { completions: JSON.stringify(completions.filter(day => day !== today)), due_date: today + due.slice(10) }
  if (due.slice(0, 10) > today) return null
  const next = RepeatUtils.calculateNextDueDate(RepeatUtils.adjustOverdueDueDate(due), todo.repeat_type, todo.repeat_interval || 1, todo.repeat_days || '')
  return {
    completions: JSON.stringify(RepeatUtils.gcCompletions([...completions, today], 90)),
    // 全天待办只存日期，算下一次时会带上零点，去掉
    due_date: next ? (due.length > 10 ? next : next.slice(0, 10)) : todo.due_date,
  }
}

export function group(todos) {
  const today = todayKey()
  const groups = { overdue: [], today: [], next: [], none: [], done: [] }
  for (const todo of todos) {
    const day = dueDay(todo)
    if (isDone(todo)) groups.done.push(todo)
    else if (!day) groups.none.push(todo)
    else if (day < today) groups.overdue.push(todo)
    else if (day === today) groups.today.push(todo)
    else groups.next.push(todo)
  }
  const weight = todo => (todo.is_important ? 2 : 0) + (todo.is_urgent ? 1 : 0)
  const open = (a, b) => (dueDay(a) || '').localeCompare(dueDay(b) || '') || weight(b) - weight(a) || (dueTime(a) || '99').localeCompare(dueTime(b) || '99') || (b.created_at || 0) - (a.created_at || 0)
  for (const key of ['overdue', 'today', 'next', 'none']) groups[key].sort(open)
  groups.done.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))
  groups.done.length = Math.min(groups.done.length, 100)
  return groups
}

export function priority(todo) {
  if (todo.is_important && todo.is_urgent) return { label: t('重要且紧急'), color: 'red' }
  if (todo.is_important) return { label: t('重要不紧急'), color: 'orange' }
  if (todo.is_urgent) return { label: t('紧急不重要'), color: 'blue' }
  return null
}

const shift = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export function dayLabel(day) {
  if (day === shift(0)) return t('今天')
  if (day === shift(1)) return t('明天')
  if (day === shift(-1)) return t('昨天')
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(locale, { month: 'short', day: 'numeric', ...(y === new Date().getFullYear() ? {} : { year: 'numeric' }) })
}
export const repeatLabel = todo => t({ daily: '每天', weekly: '每周', monthly: '每月', yearly: '每年' }[todo.repeat_type] || '重复')
