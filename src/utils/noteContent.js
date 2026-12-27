import { tr } from './tr.mjs'
import { fetchNoteById } from '../api/noteAPI'
import { normalizeTags } from './tagUtils'

// 笔记列表不带画布正文，只带摘要 note.canvas。「没加载」和「空画布」必须分清：
// 要读取、复制、改写画布正文的地方，先用 withFullContent 取到全文，否则会把空内容写回去。
export const isContentOmitted = (note) => note?.content == null && Boolean(note?.canvas)

/** 正文已在内存里就原样返回，否则从数据库取；取不到时抛错，不会返回没有正文的画布 */
export const withFullContent = async (note) => {
  if (!isContentOmitted(note)) return note
  const full = await fetchNoteById(note.id)
  if (typeof full?.content !== 'string') throw new Error(tr('画布内容没有读取成功，请重试'))
  return { ...note, ...full, tags: normalizeTags(full.tags) }
}
