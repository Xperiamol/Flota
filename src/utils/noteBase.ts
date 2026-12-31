// 编辑器记着自己是从哪一版开始改的：保存时只交改过的字段，正文再带上这一版原文，
// 主进程发现库里已经不是这一版（另一个窗口、同步、MCP、AI 写过），会把被盖掉的那份另存成笔记。
import { parseTags, formatTags } from './tagUtils.ts'

const normalTags = (tags) => formatTags(parseTags(Array.isArray(tags) ? tags.join(',') : (tags || '')))

export const createNoteBase = (note) => ({
  id: note?.id ?? null,
  title: (note?.title || '').trim(),
  content: note?.content || '',
  tags: normalTags(note?.tags),
  note_type: note?.note_type || 'markdown'
})

export const changesSince = (base, payload) => {
  const changes: Record<string, any> = {}
  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined && value !== base[key]) changes[key] = value
  }
  if (changes.content !== undefined) changes.baseContent = base.content
  return changes
}

/**
 * base 会随着成功的保存前进，但只前进这次交出去的字段：
 * 没交的字段编辑器里还是旧值，跟着前进的话下一次保存会把旧值当成修改写回去。
 */
export const saveFromBase = async (base, noteId, payload, updateNote, { keepMineAsCopy = false } = {}) => {
  if (!base || String(base.id) !== String(noteId)) return updateNote(noteId, payload)
  const changes = changesSince(base, payload)
  if (Object.keys(changes).length === 0) return { success: true, data: null }
  const result = await updateNote(noteId, keepMineAsCopy ? { ...changes, keepMineAsCopy } : changes)
  if (result?.success && !(keepMineAsCopy && result.conflictCopy)) {
    const saved = createNoteBase(result.data)
    for (const key of ['title', 'content', 'tags', 'note_type']) {
      if (changes[key] !== undefined) base[key] = result.data ? saved[key] : changes[key]
    }
  }
  return result
}
