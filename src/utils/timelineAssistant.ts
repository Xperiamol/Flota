import { tr } from './tr.ts'
import { isLockedContent } from '../../electron/utils/notePrivacy.mjs'
import { extractFollowUps, isGuideNote } from './followUps.ts'
import { isTodoCompletedOnDate, parseCompletions, toDateKey } from './todoDisplayUtils.ts'
import { parseNoteDate } from './noteDateUtils.ts'
import TimeZoneUtils from './timeZoneUtils.ts'
import { EVENING_HOUR, noteRefOf } from './proactiveAI.ts'

export type AssistantStorage = Pick<Storage, 'getItem' | 'setItem'>

export const PREFS_KEY = 'flota.timeline.assistant'
export const REPLIES_KEY = 'flota.timeline.replies'
export const DIGEST_KEY = 'flota.timeline.digest'
export const WEEK_KEY = 'flota.timeline.week'
export const REVIEWS_KEY = 'flota.timeline.reviews'

// 会把记录发给 AI 的几类默认关闭，用户自己打开
const DEFAULT_PREFS = { reply: 'off', evening: 'off', finding: 'off', followUps: 'normal', due: 'normal', weekly: 'normal' }
export const PACE_OPTIONS = [
  { value: 'normal', label: tr('正常') }, { value: 'less', label: tr('少一点') }, { value: 'off', label: tr('关闭') },
]
// 设置菜单里只显示当前所选那一档的说明
export const PACE_NOTES = {
  reply: { normal: tr('说说判断、解答疑问、拆出第一步'), less: tr('每天最多 2 次，只说冲突、矛盾和疑问'), off: tr('已关闭') },
  evening: { normal: tr('晚上 8 点起聊聊今天。会发送当天的记录'), less: tr('至少隔三天一次。会发送当天的记录'), off: tr('已关闭') },
  finding: { normal: tr('每周一次。会发送最近两周的记录'), less: tr('每 4 周一次。会发送最近两周的记录'), off: tr('已关闭') },
  followUps: { normal: tr('每天最多 3 张'), less: tr('每天最多 1 张，只列写了日期的事'), off: tr('已关闭') },
  due: { normal: tr('有到期或逾期时，每天一次'), less: tr('逾期、定了钟点或紧急时，至少隔 2 天'), off: tr('已关闭') },
  weekly: { normal: tr('每周一次'), less: tr('每 4 周一次'), off: tr('已关闭') },
}
// 这两类放着不理算一次忽略；小结和回复看一眼就够了
const IGNORABLE = new Set(['due', 'followUps'])
const STATE_KEY = 'flota.timeline.assistant-state'
const FAMILY = { due: 'due', week: 'weekly', followup: 'followUps', reply: 'reply', pending: 'reply', invite: 'reply', evening: 'evening', finding: 'finding' }
export const hintFamily = (item) => FAMILY[item.kind]


function readObject(storage: AssistantStorage, key: string): Record<string, any> {
  try {
    const value = JSON.parse(storage.getItem(key))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

function writeObject<T>(storage: AssistantStorage, key: string, value: T): T {
  try { storage.setItem(key, JSON.stringify(value)) } catch { /* Storage may be unavailable. */ }
  return value
}

export function readPrefs(storage: AssistantStorage): Record<string, any> & { replyAsked: boolean; useHistory: boolean } {
  const stored = readObject(storage, PREFS_KEY)
  const prefs = Object.fromEntries(Object.entries(DEFAULT_PREFS).map(([key, fallback]) => {
    const value = stored[key]
    const pace = typeof value === 'boolean' ? (value ? 'normal' : 'off') : value
    return [key, PACE_OPTIONS.some((option) => option.value === pace) ? pace : fallback]
  }))
  return { ...prefs, replyAsked: stored.replyAsked === true, useHistory: stored.useHistory === true }
}

export function writePrefs(storage, patch) {
  return writeObject(storage, PREFS_KEY, { ...readPrefs(storage), ...patch })
}

export const readHintState = (storage) => readObject(storage, STATE_KEY)
export const writeHintState = (storage, state) => writeObject(storage, STATE_KEY, state)

export function daysBetween(from, to) {
  const utc = (day) => Date.parse(`${day}T00:00:00Z`)
  return (utc(to) - utc(from)) / 86400000
}

export function canShowDigest(pace, day, lastDay, urgent) {
  return pace === 'normal' || (pace === 'less' && (lastDay === day || (urgent && (!lastDay || daysBetween(lastDay, day) >= 2))))
}

export function canShowWeek(pace, week, lastWeek) {
  return pace === 'normal' || (pace === 'less' && (!lastWeek || week === lastWeek || daysBetween(lastWeek, week) >= 28))
}

export function canRequestReply(pace, now, count) {
  const hour = now.getHours()
  return hour >= 7 && hour < 23 && (pace === 'normal' || (pace === 'less' && count < 2))
}

export function hintFeedback(state, id, adopted, pace) {
  const acted = { ...state.acted, [id]: true }
  const recent = Object.fromEntries(Object.entries(acted).slice(-200))
  if (adopted) return { ...state, acted: recent, ignored: 0, lastId: null }
  if (state.acted?.[id]) return state
  const ignored = (state.ignored || 0) + 1
  return { ...state, acted: recent, ignored,
    autoLess: state.autoLess || (!state.manual && pace === 'normal' && ignored >= 3) }
}

export function recordHint(state, family, id, pace, day) {
  if (state.lastId === id || state.seen?.includes(id)) return state
  // 每类每天最多记一次：同一天里接连露出的卡，前一张不算被忽略
  const missed = IGNORABLE.has(family) && state.lastDay !== day && state.lastId && !state.acted?.[state.lastId]
  const next = missed ? hintFeedback(state, state.lastId, false, pace) : state
  return { ...next, lastId: id, lastDay: day, seen: [...(state.seen || []), id].slice(-200),
    notice: next.autoLess && !state.autoLess ? id : next.autoLess && !next.notice ? id : next.notice }
}

export const effectivePace = (prefs, state, family) => state[family]?.autoLess ? 'less' : prefs[family]

export function setHintPace(storage, family, pace) {
  const prefs = readPrefs(storage)
  const state = readHintState(storage)
  const next = { ...state[family], manual: true, autoLess: false, notice: null, ignored: 0 }
  writeHintState(storage, { ...state, [family]: next })
  return writePrefs(storage, { [family]: pace, ...(family === 'reply' ? { replyAsked: true } : {}) })
}

/** 撤销只还原用户刚改的档位，期间新露出的卡片记录要留着 */
export function undoHintPace(storage, family, previousPrefs: Record<string, any>, previousState: Record<string, any> = {}) {
  const state = readHintState(storage)
  const { manual, autoLess, hiddenDay } = previousState
  writeHintState(storage, { ...state, [family]: { ...state[family], manual, autoLess, hiddenDay } })
  writePrefs(storage, { [family]: previousPrefs[family], ...(family === 'reply' ? { replyAsked: previousPrefs.replyAsked } : {}) })
}

export function readReplies(storage) {
  return readObject(storage, REPLIES_KEY)
}

export function saveReply(storage: AssistantStorage, sourceKey: string, insight: Record<string, any> | null | undefined, at?: number) {
  const replies = readReplies(storage)
  delete replies[sourceKey]
  if (insight) replies[sourceKey] = { ...insight, at }
  return writeObject(storage, REPLIES_KEY, Object.fromEntries(Object.entries(replies).slice(-500)))
}

/** 晚间回顾和每周发现：{ [id]: { family, period, at, ...insight } } */
export const readReviews = (storage) => readObject(storage, REVIEWS_KEY)

export function saveReview(storage, id, review) {
  const reviews = readReviews(storage)
  delete reviews[id]
  if (review) reviews[id] = review
  return writeObject(storage, REVIEWS_KEY, Object.fromEntries(Object.entries(reviews).slice(-30)))
}

export const reviewPeriod = (family, now) => toDateKey(family === 'evening' ? now : mondayOf(now))

/** 今天的晚间回顾、这一周的发现该不该去问 AI；问过一次（不管有没有话说）这一期就不再问 */
export function reviewDue(family, pace, now, lastPeriod) {
  if (pace === 'off' || now.getHours() < (family === 'evening' ? EVENING_HOUR : 7)) return false
  const wait = family === 'evening' ? (pace === 'less' ? 3 : 1) : pace === 'less' ? 28 : 7
  return !lastPeriod || daysBetween(lastPeriod, reviewPeriod(family, now)) >= wait
}

/** AI 读过的任何一条笔记后来上了锁，它说的话里可能带着那条的内容，一并删掉。有改动才写回，返回是否有改动 */
export function forgetLocked(storage, notes) {
  const locked = new Set(notes.filter((note) => isLockedContent(note.content)).map(noteRefOf))
  if (!locked.size) return false
  let changed = false
  for (const [key, entries] of [[REPLIES_KEY, readReplies(storage)], [REVIEWS_KEY, readReviews(storage)]] as Array<[string, Record<string, any>]>) {
    const kept = Object.entries(entries).filter(([id, entry]) => !locked.has(id.replace(/^note:/, '')) && !(entry?.seen || []).some((ref) => locked.has(ref)))
    if (kept.length === Object.keys(entries).length) continue
    writeObject(storage, key, Object.fromEntries(kept))
    changed = true
  }
  return changed
}

export function digestAt(storage, now) {
  const date = new Date(now)
  const day = toDateKey(date)
  const stored = readObject(storage, DIGEST_KEY)
  if (stored.day === day && Number.isFinite(stored.at)) return stored.at
  return writeObject(storage, DIGEST_KEY, { day, at: date.getTime() }).at
}

const mondayOf = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7))

// 小结固定在本周第一次打开时间轴的位置，之后像聊天记录一样往上走
export function weekAt(storage, now) {
  const date = new Date(now)
  const week = toDateKey(mondayOf(date))
  const stored = readObject(storage, WEEK_KEY)
  if (stored.week === week && Number.isFinite(stored.at)) return stored.at
  return writeObject(storage, WEEK_KEY, { week, at: date.getTime() }).at
}

/** 上周写了几条、办完哪些。只在本机数，不经过 AI。 */
function lastWeek(notes, todos, date) {
  const monday = mondayOf(date)
  const from = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7)
  const inWeek = (value) => {
    const at = parseNoteDate(value)
    return Boolean(at) && at >= from && at < monday
  }
  const fromDay = toDateKey(from)
  const toDay = toDateKey(monday)
  const written = notes.filter((note) => !note.is_deleted && !isLockedContent(note.content) && !isGuideNote(note) && inWeek(note.created_at)).length
  const done = todos.filter((todo) => {
    if (todo.is_deleted || isLockedContent(todo.content)) return false
    if (todo.repeat_type && todo.repeat_type !== 'none') {
      return parseCompletions(todo.completions).some((day) => day >= fromDay && day < toDay)
    }
    return Boolean(todo.is_completed || todo.completed) && inWeek(todo.completed_at)
  })
  return { key: toDay, written, done }
}

export function sourceKeyOf(item) {
  const id = item.raw?.sync_id || (item.rawId ?? item.raw?.id)
  if (id == null || id === '' || item.type === 'assistant') return null
  return `${item.type === 'todo' ? 'todo' : 'note'}:${id}`
}

/** 能对原记录动手的提示叠在那张卡片上；Flota 说的话单独成一条，排在左边 */
export function partitionAssistantItems(items) {
  const standalone = []
  const bySource = new Map()
  for (const item of items) {
    if (item.kind !== 'followup') standalone.push(item)
    else {
      if (!bySource.has(item.sourceKey)) bySource.set(item.sourceKey, [])
      bySource.get(item.sourceKey).push(item)
    }
  }
  return { standalone, bySource }
}

const TROUBLE = /冲突|撞|来不及|赶不上|小心|别忘|忘了|逾期|过期/
const GOOD_NEWS = /恭喜|太好了|真棒|加油|生日快乐|祝/

/** 按内容给 Flota 选表情，规则与手机版 moodOf 一致 */
export function assistantMood(item, now = new Date()) {
  const overdue = (item.entries || []).filter((entry) => entry.due_date && toDateKey(TimeZoneUtils.toDate(entry.due_date)) < toDateKey(now)).length
  switch (item.kind) {
    case 'due': return overdue + (item.more || 0) >= 3 ? 'worried' : 'attentive'
    case 'week': return item.done >= 5 ? 'proud' : 'happy'
    case 'pending': return 'thinking'
    case 'followup': return 'curious'
    case 'invite': return 'wink'
    case 'evening': return 'happy'
    case 'finding': return 'curious'
    case 'reply': {
      const byKind = { clash: 'worried', link: 'curious', plan: 'attentive' }[item.insight]
      if (byKind) return byKind
      const text = item.text || ''
      if (TROUBLE.test(text)) return 'worried'
      if (GOOD_NEWS.test(text)) return 'cheer'
      if (/[？?]\s*$/.test(text)) return 'curious'
      const hour = new Date(item.at || item.time).getHours()
      return hour >= 23 || hour < 6 ? 'sleepy' : 'calm'
    }
    default: return 'calm'
  }
}

const assistantItem = (kind, key, time, fields = {}) => ({
  id: `assistant:${kind}:${key}`, type: 'assistant', kind, time, ...fields,
})

const insightFields = ({ text, kind, refs, todos }) => ({ text, insight: kind || null, refs: refs || [], suggestions: todos || [] })

export function buildAssistantItems({ items, notes, todos, handled, replies, reviews = {}, prefs, now, digestTime, weekTime, aiReady, hintState = {} }: {
  items: any[]
  notes: any[]
  todos: any[]
  handled: Set<any>
  replies: Record<string, any>
  reviews?: Record<string, any>
  prefs: Record<string, any>
  now: number | Date
  digestTime?: number
  weekTime?: number
  aiReady?: boolean
  hintState?: Record<string, any>
}) {
  const date = new Date(now)
  const result = []
  const today = toDateKey(date)
  const pace = (family) => effectivePace(prefs, hintState, family)
  const visible = (family) => pace(family) !== 'off' && hintState[family]?.hiddenDay !== today
  const sources = new Map<string | null, any>(items.map((item) => [sourceKeyOf(item), item]))
  if (visible('followUps')) {
    const bySource = new Map<string, any>()
    for (const entry of extractFollowUps(notes, { todos, handled, now: date })) {
      if (pace('followUps') === 'less' && !entry.dueDate) continue
      const sourceKey = `note:${entry.noteRef}`
      const source = sources.get(sourceKey)
      if (!source || isLockedContent(source.raw?.content)) continue
      if (!bySource.has(sourceKey)) {
        bySource.set(sourceKey, assistantItem('followup', sourceKey, source.time + 1, { sourceKey, entries: [] }))
      }
      bySource.get(sourceKey).entries.push(entry)
    }
    const dayCounts = new Map()
    for (const card of [...bySource.values()].sort((a, b) => b.time - a.time)) {
      const day = toDateKey(new Date(card.time - 1))
      const count = dayCounts.get(day) || 0
      if (count >= (pace('followUps') === 'less' ? 1 : 3)) continue
      dayCounts.set(day, count + 1)
      result.push(card)
    }
  }

  if (visible('due')) {
    const earliest = toDateKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 7))
    const entries = todos.flatMap((todo) => {
      if (todo.is_deleted || isLockedContent(todo.content) || !todo.due_date || isTodoCompletedOnDate(todo, date)) return []
      const due = TimeZoneUtils.toDate(todo.due_date)
      const day = toDateKey(due)
      return day >= earliest && day <= today ? [{ todo, due }] : []
    }).sort((a, b) => (a.due as any) - (b.due as any)).map(({ todo }) => todo)
    const urgent = entries.some((todo) => toDateKey(TimeZoneUtils.toDate(todo.due_date)) < today
      || !TimeZoneUtils.isDateOnly(todo.due_date) || todo.is_urgent)
    if (entries.length && !handled.has(`due:${today}`) && canShowDigest(pace('due'), today, hintState.due?.lastDay, urgent)) {
      result.push(assistantItem('due', today, digestTime, { key: `due:${today}`, entries: entries.slice(0, 5), more: Math.max(0, entries.length - 5) }))
    }
  }

  if (visible('weekly')) {
    const { key, written, done } = lastWeek(notes, todos, date)
    // 记录太少时不打扰
    if (written + done.length >= 3 && canShowWeek(pace('weekly'), key, hintState.weekly?.lastWeek) && !handled.has(`week:${key}`)) {
      result.push(assistantItem('week', key, weekTime, {
        key: `week:${key}`, written, done: done.length,
        titles: done.slice(0, 3).map((todo) => todo.content), more: Math.max(0, done.length - 3),
      }))
    }
  }

  for (const [sourceKey, reply] of Object.entries(visible('reply') ? replies : {})) {
    const source = sources.get(sourceKey)
    if (source && typeof reply?.text === 'string' && reply.text && !isLockedContent(source.raw?.content)) {
      result.push(assistantItem('reply', sourceKey, source.time + 2, { sourceKey, ...insightFields(reply), at: reply.at }))
    }
  }
  for (const [id, review] of Object.entries(reviews)) {
    if (visible(review?.family) && review.text) result.push(assistantItem(review.family, id, review.at, { key: id, ...insightFields(review), at: review.at }))
  }

  if (aiReady && prefs.reply === 'off' && !prefs.replyAsked && items.length) {
    const latest = items.filter((item) => sourceKeyOf(item) && !isLockedContent(item.raw?.content))
      .reduce((a, b) => !a || b.time > a.time ? b : a, null)
    if (latest) result.push(assistantItem('invite', 'reply', latest.time + 3, { sourceKey: sourceKeyOf(latest) }))
  }

  return result.sort((a, b) => a.time - b.time)
}

export function shouldRequestReply(text) {
  if (typeof text !== 'string' || isLockedContent(text) || isLockedContent(text.trimStart())) return false
  const words = text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[[^\]]*\]\((?:[^)\s]*\.(?:png|jpe?g|gif|webp|svg|avif|bmp|heic|mp3|m4a|wav|aac|ogg|opus|flac)(?:[?#][^)]*)?|(?:app:\/\/)?audio\/[^)]+)\)/gi, '')
    .match(/[\p{L}\p{N}]/gu)
  return (words?.length || 0) >= 4
}
