// 「快速输入」先建笔记再开窗口；什么都没写就关掉时，这条记录应当当作从没存在过
function isBlankNote(note) {
  if (!note || note.is_deleted || note.is_pinned || note.is_favorite) return false
  if (note.note_type && note.note_type !== 'markdown') return false
  const tags = Array.isArray(note.tags) ? note.tags : String(note.tags || '').split(',')
  return !String(note.title || '').trim() && !String(note.content || '').trim() && !tags.some(tag => String(tag?.name ?? tag).trim())
}

module.exports = { isBlankNote }
