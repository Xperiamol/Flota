// 「待跟进」：从最近的笔记里找出写了要做、但还没建成待办的事。纯本地，不联网、不改动笔记。
// 手机端同一套规则在 data/util/FollowUps.kt。
import { tr } from './tr.ts'
import { isLockedNote } from '../../electron/utils/notePrivacy.mjs'
import { dateKey, dayDiff, dayLabel, detectTaskHint, hasAbsoluteDate, unglueDateTime } from './taskHint.ts'

const RECENT_DAYS = 14
const EXPIRED_DAYS = 7
const PER_NOTE = 3
const FENCE = /^\s*(```|~~~)/
const TASK = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/
const SKIPPED_LINE = /^\s*(>|\||<)/
// 快递、外卖的取件短信或截图：过几天就没用了，只在刚记下时提醒
const PICKUP = /(取件码|取货码|提货码|取餐码)\s*[:：为是]?\s*([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)/
const PICKUP_DAYS = 3

const parseTime = (value) => {
  if (value == null || value === '') return null
  const text = String(value).trim()
  // SQLite 的 CURRENT_TIMESTAMP 不带时区，按 UTC 解析
  const date = /^\d+$/.test(text) ? new Date(Number(text))
    : new Date(text.includes('T') || text.includes('Z') ? text : `${text.replace(' ', 'T')}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

export const plainLine = (line) => unglueDateTime(String(line || ''))
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
  .replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1')
  .replace(/<[^>]*>/g, '')
  .replace(/^\s*(#{1,6}\s+|(?:[-*+]|\d+[.)])\s+)/, '')
  .replace(/(\*\*|__|~~|`|==)/g, '')
  .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
  .trim()

export const normalizeText = (text) => String(text || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

const tagsOf = (note) => Array.isArray(note.tags) ? note.tags : String(note.tags || '').split(',').map((tag) => tag.trim())
// 网页剪藏是别人写的话。meta 不跨端同步，所以还要认手机端的标签和电脑端写在开头的来源行
const isClip = (note) => (typeof note.meta === 'string' ? note.meta.includes('"type":"clip"') : note.meta?.source?.type === 'clip')
  || tagsOf(note).some((tag) => tag === '剪藏' || tag === '剪藏链接')
  || /^> 来源：.*剪藏于 /m.test(String(note.content || '').slice(0, 600))
/** 随应用附带的教程笔记（包括手机端同步过来的），不是用户写的 */
export const isGuideNote = (note) => {
  const tags = tagsOf(note)
  return String(note.sync_id || '').startsWith('seed-note-') ||
    tags.includes('Flota') && (tags.includes('欢迎') || tags.includes('技巧'))
}

const eligible = (note, now) => {
  if (!note || note.is_deleted || isLockedNote(note) || isClip(note) || isGuideNote(note)) return false
  if (note.note_type && note.note_type !== 'markdown') return false
  const updated = parseTime(note.updated_at || note.created_at)
  return Boolean(updated) && dayDiff(updated, now) <= RECENT_DAYS
}

/** 一篇笔记里的候选：没勾的清单项，和带将来时间的句子 */
function candidatesIn(note, now) {
  const created = parseTime(note.created_at || note.updated_at)
  const updated = parseTime(note.updated_at || note.created_at) || created
  // 隔天又改过的笔记，「明天」「周五」说的是哪天已经说不准了，只认写明月日的
  const editedLater = (updated as any) - (created as any) > 86400000
  const hintFor = (text) => (editedLater && !hasAbsoluteDate(text) ? null : detectTaskHint(text, created))
  const found = []
  let fence = null
  for (const line of String(note.content || '').split('\n')) {
    const fenceMatch = FENCE.exec(line)
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1]
      else if (fenceMatch[1] === fence) fence = null
      continue
    }
    if (fence || line.includes('app://todo')) continue
    const task = TASK.exec(line)
    if (task) {
      const text = plainLine(task[2])
      if (task[1] === ' ' && normalizeText(text).length >= 2 && text.length <= 120) {
        found.push({ kind: 'task', text, hint: hintFor(text) })
      }
      continue
    }
    if (SKIPPED_LINE.test(line)) continue
    const pickup = PICKUP.exec(line)
    if (pickup && pickup[2].length >= 3) {
      if (dayDiff(created, now) <= PICKUP_DAYS) found.push({ kind: 'pickup', text: `${pickup[1]} ${pickup[2]}`, hint: null })
      continue
    }
    // 问号留在句子里，问句才能被识别规则排除
    for (const sentence of plainLine(line).split(/[。！!；;]|(?<=[?？])/)) {
      const text = sentence.trim()
      const hint = text ? hintFor(text) : null
      if (hint) found.push({ kind: 'phrase', text, hint })
    }
  }
  return found
}

// 进一次首页就把最近的笔记全部重扫一遍，笔记多时会卡。结果只取决于正文、两个时间和当天日期。
const scanned = new Map()
function candidatesOf(note, now) {
  const key = note.sync_id || note.id
  const day = dateKey(now)
  const hit = scanned.get(key)
  if (hit && hit.day === day && hit.content === note.content && hit.updated === note.updated_at && hit.created === note.created_at) return hit.found
  const found = candidatesIn(note, now)
  scanned.set(key, { day, content: note.content, updated: note.updated_at, created: note.created_at, found })
  return found
}

/**
 * 判断一句话是否已经建成待办：相同，或一方包含另一方（太短的不算）。
 * 待办可能有几千条，按开头三个字建索引，不逐条比较
 */
function todoMatcher(todos: any[]) {
  const texts: string[] = todos.map((todo) => normalizeText(todo.content)).filter(Boolean)
  const exact = new Set(texts)
  const joined = texts.join('\n')
  const byStart = new Map<string, string[]>()
  for (const text of exact) {
    if (text.length < 3) continue
    const start = text.slice(0, 3)
    if (!byStart.has(start)) byStart.set(start, [])
    byStart.get(start).push(text)
  }
  return (sentence: string) => {
    if (exact.has(sentence) || (sentence.length >= 4 && joined.includes(sentence))) return true
    for (let i = 0; i + 3 <= sentence.length; i++) {
      if (byStart.get(sentence.slice(i, i + 3))?.some((text) => sentence.startsWith(text, i))) return true
    }
    return false
  }
}

/**
 * @param {object[]} notes 笔记列表
 * @param {{ todos?: object[], handled?: Set<string>, now?: Date }} options
 */
export function extractFollowUps(notes, { todos = [], handled = new Set(), now = new Date() } = {}) {
  const isCovered = todoMatcher(todos)
  const today = dateKey(now)
  const seen = new Set()
  const items = []
  for (const note of notes || []) {
    if (!eligible(note, now)) continue
    const noteRef = String(note.sync_id || note.id)
    const updated = parseTime(note.updated_at || note.created_at).getTime()
    let count = 0
    for (const candidate of candidatesOf(note, now)) {
      if (count >= PER_NOTE) break
      const normalized = normalizeText(candidate.text)
      const key = `${noteRef}|${normalized}`
      if (handled.has(key) || seen.has(normalized) || isCovered(normalized)) continue
      const dueDate = candidate.hint?.dueDate || null
      let label = null
      let overdue = false
      if (dueDate) {
        const [year, month, day] = dueDate.slice(0, 10).split('-').map(Number)
        const due = new Date(year, month - 1, day)
        if (dayDiff(due, now) > EXPIRED_DAYS) continue
        overdue = dueDate.slice(0, 10) < today
        label = `${dayLabel(due, now)}${dueDate.length > 10 ? ` ${dueDate.slice(11, 16)}` : ''}`
      }
      seen.add(normalized)
      count += 1
      items.push({ key, noteRef, noteId: note.id, noteTitle: String(note.title || '').trim(), text: candidate.text, kind: candidate.kind, dueDate, label, overdue, updated })
    }
  }
  // 快到期的在前，其次刚过期的，没有时间的按笔记新旧
  const rank = (item) => (!item.dueDate ? 2 : item.overdue ? 1 : 0)
  return items.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 0 ? a.dueDate.localeCompare(b.dueDate) : 0)
    || (rank(a) === 1 ? b.dueDate.localeCompare(a.dueDate) : 0)
    || b.updated - a.updated)
}

/** 转成待办时写进去的内容：原句 + 指回来源笔记的链接 */
export function followUpToTodo(item) {
  const title = (item.noteTitle && item.noteTitle !== '无标题' ? item.noteTitle : tr('来源笔记')).replace(/[\\[\]\r\n]/g, ' ')
  return {
    content: item.text,
    description: `[${title}](app://note/${encodeURIComponent(item.noteRef)})`,
    due_date: item.dueDate,
  }
}
