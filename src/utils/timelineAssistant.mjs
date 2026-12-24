import { isLockedContent } from '../../electron/utils/notePrivacy.mjs'
import { extractFollowUps } from './followUps.mjs'
import { isTodoCompletedOnDate, toDateKey } from './todoDisplayUtils.js'
import TimeZoneUtils from './timeZoneUtils.js'

export const PREFS_KEY = 'flota.timeline.assistant'
export const REPLIES_KEY = 'flota.timeline.replies'
export const DIGEST_KEY = 'flota.timeline.digest'

const DEFAULT_PREFS = { reply: false, followUps: true, due: true, replyAsked: false }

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

export function sourceKeyOf(item) {
  const id = item.raw?.sync_id || (item.rawId ?? item.raw?.id)
  if (id == null || id === '' || item.type === 'assistant') return null
  return `${item.type === 'todo' ? 'todo' : 'note'}:${id}`
}

const assistantItem = (kind, key, time, fields = {}) => ({
  id: `assistant:${kind}:${key}`, type: 'assistant', kind, time, ...fields,
})

export function buildAssistantItems({ items, notes, todos, handled, replies, prefs, now, digestTime, aiReady }) {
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

  for (const [sourceKey, reply] of Object.entries(replies)) {
    const source = sources.get(sourceKey)
    if (source && typeof reply?.text === 'string' && reply.text && !isLockedContent(source.raw?.content)) {
      result.push(assistantItem('reply', sourceKey, source.time + 2, { sourceKey, text: reply.text, at: reply.at }))
    }
  }

  if (aiReady && !prefs.reply && !prefs.replyAsked && items.length) {
    const latest = items.reduce((a, b) => a.time > b.time ? a : b)
    result.push(assistantItem('invite', 'reply', latest.time + 3))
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
