import { isLockedNote } from '../../electron/utils/notePrivacy.mjs'

export async function searchNoteList(query, { isCurrent, load, getNotes, fetchRelated, publish }) {
    const matches = await load({ query, limit: 2000 })
    if (!isCurrent()) return
    publish(matches)
    if (!query) return

    const relatedIds = await fetchRelated(query)
    if (!isCurrent()) return
    const matchedIds = new Set(getNotes().map(note => note.id))
    const ids = relatedIds.filter(id => !matchedIds.has(id))
    if (!ids.length) return

    const related = await load({ ids })
    if (!isCurrent()) return
    const current = getNotes()
    const currentIds = new Set(current.map(note => note.id))
    const extra = related.filter(note => !currentIds.has(note.id) && !note.is_deleted && !isLockedNote(note))
    if (extra.length) publish([...current, ...extra], extra.map(note => note.id))
}
