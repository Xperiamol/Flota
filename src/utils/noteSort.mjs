import { parseNoteDate } from './noteDateUtils.js'

export const DEFAULT_NOTE_SORT = 'updatedAt'
const titleCollator = new Intl.Collator('zh-CN', { numeric: true })

export function sortNotes(notes, sortBy = DEFAULT_NOTE_SORT) {
  if (sortBy !== 'createdAt' && sortBy !== 'title') return notes

  return notes.map((note) => ({
    note,
    pinned: Number(Boolean(note.is_pinned)),
    title: sortBy === 'title' ? String(note.title ?? '').trim() : '',
    created: sortBy === 'createdAt' ? parseNoteDate(note.created_at)?.getTime() ?? -Infinity : 0,
  })).sort((a, b) => {
    if (a.pinned !== b.pinned) return b.pinned - a.pinned
    if (sortBy === 'createdAt') return a.created === b.created ? 0 : a.created > b.created ? -1 : 1
    if (Boolean(a.title) !== Boolean(b.title)) return a.title ? -1 : 1
    return titleCollator.compare(a.title, b.title)
  }).map(({ note }) => note)
}
