import { isLockedContent } from '../../electron/utils/notePrivacy.mjs'
import { extractFollowUps, isGuideNote } from './followUps.mjs'
import { isTodoCompletedOnDate, parseCompletions, toDateKey } from './todoDisplayUtils.js'
import { parseNoteDate } from './noteDateUtils.js'
import TimeZoneUtils from './timeZoneUtils.js'

export const PREFS_KEY = 'flota.timeline.assistant'
export const REPLIES_KEY = 'flota.timeline.replies'
export const DIGEST_KEY = 'flota.timeline.digest'
export const WEEK_KEY = 'flota.timeline.week'

const DEFAULT_PREFS = { reply: false, followUps: true, due: true, weekly: true, replyAsked: false }

function readObject(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

function writeObject(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)) } catch { /* Storage may be unavailable. */ }
  return value
}

export function readPrefs(storage) {
  const stored = readObject(storage, PREFS_KEY)
  return Object.fromEntries(Object.entries(DEFAULT_PREFS).map(([key, fallback]) => [
    key, typeof stored[key] === 'boolean' ? stored[key] : fallback,
  ]))
}

export function writePrefs(storage, patch) {
  return writeObject(storage, PREFS_KEY, { ...readPrefs(storage), ...patch })
}

export function readReplies(storage) {
  return readObject(storage, REPLIES_KEY)
}

export function saveReply(storage, sourceKey, text, at) {
  const replies = readReplies(storage)
  delete replies[sourceKey]
  if (text) replies[sourceKey] = { text, at }
  return writeObject(storage, REPLIES_KEY, Object.fromEntries(Object.entries(replies).slice(-500)))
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
  const written = notes.filter((note) => !note.is_deleted && !isGuideNote(note) && inWeek(note.created_at)).length
  const done = todos.filter((todo) => {
    if (todo.is_deleted) return false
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

export function partitionAssistantItems(items) {
  const standalone = []
  const bySource = new Map()
  for (const item of items) {
    if (!item.sourceKey) standalone.push(item)
    else {
      if (!bySource.has(item.sourceKey)) bySource.set(item.sourceKey, [])
      bySource.get(item.sourceKey).push(item)
    }
  }
  return { standalone, bySource }
}

const assistantItem = (kind, key, time, fields = {}) => ({
  id: `assistant:${kind}:${key}`, type: 'assistant', kind, time, ...fields,
})

export function buildAssistantItems({ items, notes, todos, handled, replies, prefs, now, digestTime, weekTime, aiReady }) {
  const date = new Date(now)
  const result = []
  const sources = new Map(items.map((item) => [sourceKeyOf(item), item]))
  if (prefs.followUps) {
    const bySource = new Map()
    for (const entry of extractFollowUps(notes, { todos, handled, now: date })) {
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
      if (count >= 3) continue
      dayCounts.set(day, count + 1)
      result.push(card)
    }
  }

  if (prefs.due) {
    const today = toDateKey(date)
    const earliest = toDateKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 7))
    const entries = todos.flatMap((todo) => {
      if (!todo.due_date || isTodoCompletedOnDate(todo, date)) return []
      const due = TimeZoneUtils.toDate(todo.due_date)
      const day = toDateKey(due)
      return day >= earliest && day <= today ? [{ todo, due }] : []
    }).sort((a, b) => a.due - b.due).map(({ todo }) => todo)
    if (entries.length) {
      result.push(assistantItem('due', today, digestTime, { entries: entries.slice(0, 5), more: Math.max(0, entries.length - 5) }))
    }
  }

  if (prefs.weekly) {
    const { key, written, done } = lastWeek(notes, todos, date)
    // 记录太少时不打扰
    if (written + done.length >= 3 && !handled.has(`week:${key}`)) {
      result.push(assistantItem('week', key, weekTime, {
        key: `week:${key}`, written, done: done.length,
        titles: done.slice(0, 3).map((todo) => todo.content), more: Math.max(0, done.length - 3),
      }))
    }
  }

  for (const [sourceKey, reply] of Object.entries(replies)) {
    const source = sources.get(sourceKey)
    if (source && typeof reply?.text === 'string' && reply.text && !isLockedContent(source.raw?.content)) {
      result.push(assistantItem('reply', sourceKey, source.time + 2, { sourceKey, text: reply.text, at: reply.at }))
    }
  }

  if (aiReady && !prefs.reply && !prefs.replyAsked && items.length) {
    const latest = items.filter((item) => sourceKeyOf(item) && !isLockedContent(item.raw?.content))
      .reduce((a, b) => !a || b.time > a.time ? b : a, null)
    if (latest) result.push(assistantItem('invite', 'reply', latest.time + 3, { sourceKey: sourceKeyOf(latest) }))
  }

  return result.sort((a, b) => a.time - b.time)
}

export function buildReplyMessages(text) {
  return [
    { role: 'system', content: '你是 Flota。用户刚随手记下一条内容。只有确实有帮助时回一句话（不超过 60 字）：指出时间冲突或容易忘的事、问一个关键问题、或给一个下一步。不要复述、不要夸奖、不要客套。没什么可说就只回复：无' },
    { role: 'user', content: [...text].slice(0, 2000).join('') },
  ]
}

export function parseReply(raw) {
  if (typeof raw !== 'string') return null
  const text = raw.replace(/^[\s"'“”‘’「」『』]+|[\s"'“”‘’「」『』]+$/gu, '')
  if (!text || text === '无' || text === '无。') return null
  const chars = [...text]
  return chars.length > 120 ? chars.slice(0, 120).join('') + '…' : text
}

export function shouldRequestReply(text) {
  if (typeof text !== 'string' || isLockedContent(text) || isLockedContent(text.trimStart())) return false
  const words = text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[[^\]]*\]\((?:[^)\s]*\.(?:png|jpe?g|gif|webp|svg|avif|bmp|heic|mp3|m4a|wav|aac|ogg|opus|flac)(?:[?#][^)]*)?|(?:app:\/\/)?audio\/[^)]+)\)/gi, '')
    .match(/[\p{L}\p{N}]/gu)
  return (words?.length || 0) >= 4
}
