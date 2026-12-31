import { tr } from './tr.ts'
import { isLockedContent } from '../../electron/utils/notePrivacy.mjs'
import { extractFollowUps, isGuideNote } from './followUps.ts'
import { dayDiff } from './taskHint.ts'
import { isTodoCompletedOnDate, toDateKey } from './todoDisplayUtils.ts'
import TimeZoneUtils from './timeZoneUtils.ts'

const THREE_HOURS = 3 * 60 * 60 * 1000
const pad = value => String(value).padStart(2, '0')
const truncate = (text, length) => {
  const chars = Array.from(text)
  return chars.length > length ? `${chars.slice(0, length).join('')}…` : text
}
const nameOf = (item, fallback) => String(item.title || item.content || '').trim().replace(/\s+/g, ' ') || fallback
const quoted = title => tr('「{0}」', title)
const shortTitle = title => quoted(truncate(title, 16))

export const isGreetingVisible = item => item && !item.is_deleted && !item.archived && !item.is_archived
  && !isLockedContent(item.content) && !isLockedContent(item.title) && !isLockedContent(item.description)

function noteTime(note) {
  const value = note.updated_at || note.created_at
  if (typeof value === 'number' || /^\d+$/.test(value)) return Number(value)
  // SQLite stores timestamp strings without a zone in UTC.
  return Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value)
    ? `${value.replace(' ', 'T')}Z` : value)
}

export function timeGreeting(now = new Date()) {
  const hour = now.getHours()
  if (hour < 5 || hour >= 23) return tr('夜深了')
  if (hour < 9) return tr('早上好')
  if (hour < 12) return tr('上午好')
  if (hour < 14) return tr('中午好')
  if (hour < 18) return tr('下午好')
  return tr('晚上好')
}

function greetingNoteTitle(note) {
  return String(note.title || '').trim().replace(/\s+/g, ' ') || tr('未命名笔记')
}

function collectGreetingFacts({ now, notes, todos }) {
  const day = toDateKey(now)
  const visibleTodos = todos.filter(isGreetingVisible)
  const dated = visibleTodos.flatMap(todo => {
    if (!todo.due_date) return []
    const due = TimeZoneUtils.toDate(todo.due_date)
    const dueDay = toDateKey(due)
    if (!dueDay || isTodoCompletedOnDate(todo, due)) return []
    return [{
      todo,
      due,
      dueDay,
      timed: !TimeZoneUtils.isDateOnly(todo.due_date) && (todo.has_time == null || Boolean(Number(todo.has_time))),
      title: nameOf(todo, tr('未命名待办')),
    }]
  }).sort((a, b) => a.due - b.due)
  const today = dated.filter(entry => entry.dueDay === day)
  const overdue = dated.filter(entry => entry.dueDay < day || (entry.timed && entry.due < now))
  const imminent = today.find(entry => entry.timed && entry.due > now && entry.due - now <= THREE_HOURS)
  const visibleNotes = notes.filter(note => isGreetingVisible(note) && !isGuideNote(note))
  const recentNotes = visibleNotes.map(note => ({ note, updated: noteTime(note) }))
    .filter(entry => Number.isFinite(entry.updated) && entry.updated <= now)
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 20)
    .map(({ note, updated }) => ({ note, age: dayDiff(new Date(updated), now), title: greetingNoteTitle(note) }))
  return { today, overdue, imminent, recentNotes, visibleTodos, hasEntries: Boolean(visibleNotes.length || visibleTodos.length) }
}

const listTitles = entries => entries.map(({ title }) => quoted(title)).join(tr('、'))
const unplannedPrompt = title => tr('找出笔记{0}里还没安排的事项，把它们整理成待办，先给我确认。', quoted(title))

export function greetingTitle({ now, name, christmas }) {
  const salutation = christmas ? tr('圣诞快乐') : timeGreeting(now)
  return name?.trim() ? tr('{0}，{1}', salutation, name.trim()) : salutation
}

export function buildGreetingDetails({ now = new Date(), name, notes = [], todos = [], handled, christmas, hasHistory }: {
  now?: Date
  name?: string
  notes?: any[]
  todos?: any[]
  handled?: any
  christmas?: boolean
  hasHistory?: boolean
}) {
  const title = greetingTitle({ now, name, christmas })
  const facts = collectGreetingFacts({ now, notes, todos })
  const { today, overdue, imminent, recentNotes, visibleTodos, hasEntries } = facts
  const followUps = extractFollowUps(recentNotes.filter(entry => entry.age <= 1).map(entry => entry.note), {
    todos: visibleTodos, handled, now,
  })
  const recent = recentNotes.find(entry => entry.age <= 2)
  const followUpNote = followUps.length ? recentNotes.find(entry =>
    String(entry.note.sync_id || entry.note.id) === followUps[0].noteRef
  ) : undefined
  const suggestions = []
  let target
  let line

  if (imminent) {
    line = tr('{0}:{1} 要{2}', pad(imminent.due.getHours()), pad(imminent.due.getMinutes()), shortTitle(imminent.title))
    target = { filterBy: 'today' }
    suggestions.push({ id: 'imminent', label: tr('准备这项待办'), prompt: tr('帮我为待办{0}列出开始前需要准备的事项。', quoted(imminent.title)) })
  } else if (overdue.length) {
    line = tr('有 {0} 项逾期，最早的是{1}', overdue.length, shortTitle(overdue[0].title))
    target = { filterBy: 'overdue' }
  } else if (today.length) {
    line = tr('今天要做 {0} 件事，先从{1}开始？', today.length, shortTitle(today[0].title))
    target = { filterBy: 'today' }
    if (today.length === 1) suggestions.push({ id: 'start-todo', label: tr('开始这项待办'), prompt: tr('帮我把待办{0}拆成几个可以马上开始的步骤。', quoted(today[0].title)) })
  } else if (followUpNote) {
    const count = followUps.filter(item => item.noteRef === followUps[0].noteRef).length
    line = tr('{0}里还有 {1} 件事没安排', shortTitle(followUpNote.title), count)
    target = { noteId: followUpNote.note.id }
  } else if (recent) {
    line = tr('上次写到{0}', shortTitle(recent.title))
    target = { noteId: recent.note.id }
  } else if (!hasEntries && !hasHistory) {
    line = tr('写下第一条，或者直接问我')
  } else {
    line = timeGreeting(now) === tr('夜深了') ? tr('今天没有要赶的事') : tr('今天没有待办，想记点什么？')
  }

  if (overdue.length) suggestions.push({ id: 'overdue', label: tr('重排逾期待办'), prompt: tr('帮我重排逾期待办{0}，给出建议的顺序和新日期。', listTitles(overdue)) })
  if (today.length >= 2) suggestions.push({ id: 'today', label: tr('排一下今天的顺序'), prompt: tr('帮我给今天的待办{0}排个顺序，并说明先做哪一件。', listTitles(today)) })
  if (followUpNote) suggestions.push({ id: 'followups', label: target?.noteId ? tr('把这些变成待办') : tr('安排笔记里的事'), prompt: unplannedPrompt(followUpNote.title), noteId: followUpNote.note.id })
  if (recent && recent !== followUpNote) suggestions.push({
    id: 'recent',
    label: tr('接着写{0}', quoted(truncate(recent.title, 8))),
    prompt: tr('读一下笔记{0}，帮我从上次停下的地方接着写。', quoted(recent.title)),
    noteId: recent.note.id,
  })

  const weekday = now.getDay()
  if (weekday === 0 || weekday === 6 || (weekday === 5 && now.getHours() >= 14)) {
    const weekNotes = recentNotes.filter(entry => entry.age <= (weekday + 6) % 7).slice(0, 3)
    const context = weekNotes.length ? tr('，从笔记{0}开始', listTitles(weekNotes)) : ''
    suggestions.push({ id: weekNotes.length ? 'week-notes' : 'week', label: tr('写本周小结'), prompt: tr('帮我根据本周的笔记和待办写一份简短的小结{0}。', context) })
  }
  if (suggestions.length < 2) {
    const context = recentNotes.length ? tr('，先看{0}', listTitles(recentNotes.slice(0, 3))) : ''
    suggestions.push({ id: context ? 'organize-notes' : 'organize', label: tr('整理最近的笔记'), prompt: tr('帮我整理最近编辑的笔记{0}，提议可以合并或加标签的地方。', context) })
  }

  return { title, line, suggestions: suggestions.slice(0, 3), target, facts }
}

export function buildGreeting(options) {
  const { title, line, suggestions } = buildGreetingDetails(options)
  return { title, line, suggestions }
}
