import { tr } from './tr.mjs'
import { stripMarkdownToPreviewText } from './markdownTextUtils'
import { isContentOmitted } from './noteContent'
import { canvasPreviewText } from './whiteboardSummary'

// 笔记预览文字缓存（模块级，笔记列表、引用选择器等共用，离开页面再回来仍有效）：正文没变就不重复清洗。
// 长笔记清洗一次要对全文跑二十多个正则，而这些列表每次渲染、每行都要用到。
const previewCache = new Map()
const computeCleanPreview = (note) => note.note_type === 'whiteboard'
  ? { whiteboard: canvasPreviewText(note) }
  : { text: stripMarkdownToPreviewText(note.content) }
/** 返回 { text }（Markdown 清洗后的全文）或 { whiteboard }（画布预览文案） */
export const getCleanPreview = (note) => {
  const cached = previewCache.get(note.id)
  if (cached && cached.content === note.content && cached.canvas === note.canvas && cached.noteType === note.note_type) return cached.value
  const value = computeCleanPreview(note)
  previewCache.set(note.id, { content: note.content, canvas: note.canvas, noteType: note.note_type, value })
  return value
}

/** 有用户写的标题（空标题和默认占位标题不算） */
export const hasRealNoteTitle = (note) => Boolean(note.title && note.title !== '无标题' && note.title !== 'Untitled')

/** 预览文字（最多 100 字）；skipChars 跳过开头（标题借用了正文开头时）。空正文返回 emptyText */
export const getNotePreviewText = (note, skipChars = 0, emptyText = tr('空笔记')) => {
  if (!note.content && !isContentOmitted(note)) return emptyText
  const cached = getCleanPreview(note)
  // 画布笔记的预览是画布里的文字，不按标题跳过开头
  if (cached.whiteboard !== undefined) return cached.whiteboard
  const clean = cached.text
  if (skipChars > 0) {
    const remaining = clean.substring(skipChars).trim()
    return remaining.substring(0, 100) || null
  }
  return clean.substring(0, 100) || null
}

const TITLE_CHARS = 18
/** 没写标题时借正文开头当标题：短的整段借用，长的断在标点处；断不开就截到字数上限并加省略号 */
const borrowTitle = (text) => {
  if (text.length <= TITLE_CHARS) return { title: text, used: text.length }
  const stop = text.slice(4, TITLE_CHARS).search(/[。！？；，,;!?]/)
  return stop >= 0
    ? { title: text.slice(0, stop + 4), used: stop + 5 }
    : { title: text.slice(0, TITLE_CHARS - 4) + '…', used: TITLE_CHARS - 4 }
}

/** 列表里显示的标题：有标题用标题，否则借用正文开头 */
export const getNoteDisplayTitle = (note, untitledText = tr('未命名笔记')) => {
  if (hasRealNoteTitle(note)) return note.title
  if (note.note_type === 'whiteboard' && (note.content || isContentOmitted(note))) return tr('画布笔记')
  if (note.content) {
    const preview = getNotePreviewText(note, 0)
    if (preview) return borrowTitle(preview).title
  }
  return untitledText
}

/** 列表行的摘要：标题借用了正文开头时，从后面接着显示 */
export const getNoteRowPreview = (note, emptyText) => {
  const borrowed = hasRealNoteTitle(note) || !note.content ? 0 : borrowTitle(getNotePreviewText(note, 0) || '').used
  return getNotePreviewText(note, borrowed, emptyText)
}
