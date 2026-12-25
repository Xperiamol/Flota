import { isLockedContent } from '../../electron/utils/notePrivacy.mjs'
import { extractFollowUps, isGuideNote } from './followUps.mjs'
import { dayDiff } from './taskHint.mjs'
import { isTodoCompletedOnDate, toDateKey } from './todoDisplayUtils.js'
import TimeZoneUtils from './timeZoneUtils.js'

const THREE_HOURS = 3 * 60 * 60 * 1000
const pad = value => String(value).padStart(2, '0')
const truncate = (text, length) => {
  const chars = Array.from(text)
  return chars.length > length ? `${chars.slice(0, length).join('')}…` : text
}
const nameOf = (item, fallback) => String(item.title || item.content || '').trim().replace(/\s+/g, ' ') || fallback
const quoted = title => `「${title}」`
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
  if (hour < 5 || hour >= 23) return '夜深了'
  if (hour < 9) return '早上好'
  if (hour < 12) return '上午好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

function greetingNoteTitle(note) {
  return String(note.title || '').trim().replace(/\s+/g, ' ') || '未命名笔记'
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
      title: nameOf(todo, '未命名待办'),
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

const listTitles = entries => entries.map(({ title }) => quoted(title)).join('、')
const unplannedPrompt = title => `找出笔记${quoted(title)}里还没安排的事项，把它们整理成待办，先给我确认。`

export function greetingTitle({ now, name, christmas }) {
  const salutation = christmas ? '圣诞快乐' : timeGreeting(now)
  return name?.trim() ? `${salutation}，${name.trim()}` : salutation
}

export function buildGreetingDetails({ now = new Date(), name, notes = [], todos = [], handled, christmas, hasHistory }) {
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
    line = `${pad(imminent.due.getHours())}:${pad(imminent.due.getMinutes())} 要${shortTitle(imminent.title)}`
    target = { filterBy: 'today' }
    suggestions.push({ id: 'imminent', label: '准备这项待办', prompt: `帮我为待办${quoted(imminent.title)}列出开始前需要准备的事项。` })
  } else if (overdue.length) {
    line = `有 ${overdue.length} 项逾期，最早的是${shortTitle(overdue[0].title)}`
    target = { filterBy: 'overdue' }
  } else if (today.length) {
    line = `今天要做 ${today.length} 件事，先从${shortTitle(today[0].title)}开始？`
    target = { filterBy: 'today' }
    if (today.length === 1) suggestions.push({ id: 'start-todo', label: '开始这项待办', prompt: `帮我把待办${quoted(today[0].title)}拆成几个可以马上开始的步骤。` })
  } else if (followUpNote) {
    const count = followUps.filter(item => item.noteRef === followUps[0].noteRef).length
    line = `${shortTitle(followUpNote.title)}里还有 ${count} 件事没安排`
    target = { noteId: followUpNote.note.id }
  } else if (recent) {
    line = `上次写到${shortTitle(recent.title)}`
    target = { noteId: recent.note.id }
  } else if (!hasEntries && !hasHistory) {
    line = '写下第一条，或者直接问我'
  } else {
    line = timeGreeting(now) === '夜深了' ? '今天没有要赶的事' : '今天没有待办，想记点什么？'
  }

  if (overdue.length) suggestions.push({ id: 'overdue', label: '重排逾期待办', prompt: `帮我重排逾期待办${listTitles(overdue)}，给出建议的顺序和新日期。` })
  if (today.length >= 2) suggestions.push({ id: 'today', label: '排一下今天的顺序', prompt: `帮我给今天的待办${listTitles(today)}排个顺序，并说明先做哪一件。` })
  if (followUpNote) suggestions.push({ id: 'followups', label: target?.noteId ? '把这些变成待办' : '安排笔记里的事', prompt: unplannedPrompt(followUpNote.title), noteId: followUpNote.note.id })
  if (recent && recent !== followUpNote) suggestions.push({
    id: 'recent',
    label: `接着写${quoted(truncate(recent.title, 8))}`,
    prompt: `读一下笔记${quoted(recent.title)}，帮我从上次停下的地方接着写。`,
    noteId: recent.note.id,
  })

  const weekday = now.getDay()
  if (weekday === 0 || weekday === 6 || (weekday === 5 && now.getHours() >= 14)) {
    const weekNotes = recentNotes.filter(entry => entry.age <= (weekday + 6) % 7).slice(0, 3)
    const context = weekNotes.length ? `，从笔记${listTitles(weekNotes)}开始` : ''
    suggestions.push({ id: weekNotes.length ? 'week-notes' : 'week', label: '写本周小结', prompt: `帮我根据本周的笔记和待办写一份简短的小结${context}。` })
  }
  if (suggestions.length < 2) {
    const context = recentNotes.length ? `，先看${listTitles(recentNotes.slice(0, 3))}` : ''
    suggestions.push({ id: context ? 'organize-notes' : 'organize', label: '整理最近的笔记', prompt: `帮我整理最近编辑的笔记${context}，提议可以合并或加标签的地方。` })
  }

  return { title, line, suggestions: suggestions.slice(0, 3), target, facts }
}

export function buildGreeting(options) {
  const { title, line, suggestions } = buildGreetingDetails(options)
  return { title, line, suggestions }
}
