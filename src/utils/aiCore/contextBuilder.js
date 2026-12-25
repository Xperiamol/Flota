import { buildContextPackageFromNotes } from '../aiContextUtils'
import { toListResult } from '../todoDisplayUtils'
import { applyLocation } from './uiLocation'
import { withFullContent } from '../noteContent'
import { resolveContextPolicy } from './contextPolicy'

const fetchTodos = async () => {
  try {
    const result = await window.electronAPI?.todos?.getAll?.({ includeCompleted: false, limit: 100 })
    return toListResult(result)
  } catch (_) {
    return []
  }
}

// 根据入口、可见笔记和当前问题选择上下文；长期记忆由后端相关性检索。
export const buildContext = async ({ notes = [], selectedNoteId, query = '', scene = 'chat_panel', location = null }) => {
  const policy = resolveContextPolicy({ scene, selectedNoteId, location, query })
  const todos = policy.contextEnabled.todos ? await fetchTodos() : []
  // 当前笔记是还没打开过的画布时，列表里只有摘要，这里补上全文
  const selected = notes.find((note) => String(note.id) === String(policy.selectedNoteId))
  const loaded = await withFullContent(selected).catch(() => selected)
  const available = loaded === selected ? notes : notes.map((note) => note === selected ? loaded : note)
  return applyLocation(buildContextPackageFromNotes({ notes: available, todos, memories: [], query, ...policy }), location)
}
