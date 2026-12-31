import { tr } from './tr.ts'
import { stripMarkdownToPreviewText } from './markdownTextUtils'

// 画布内容动辄几 MB，一次保存里补图片映射、生成列表摘要都要它。
// 这里只解析一次、只留下派生结果；缓存很小，避免旧版本内容长期占内存。
const cache = new Map<string, ReturnType<typeof compute>>()
const LIMIT = 4
const PREVIEW_LENGTH = 100
const TEXT_BUDGET = 400
const EMPTY = { live: 0, images: 0, shapes: 0, textCount: 0, texts: [], fileMap: {} }

// 字段和主进程给列表的 note.canvas（native/flota-core/src/canvas.rs）一致，另外多一个 fileMap
const compute = (content: string) => {
  const data = JSON.parse(content)
  const live = (Array.isArray(data.elements) ? data.elements : []).filter(element => element && !element.isDeleted)
  const allTexts = live.map(element => String(element.text || '').trim()).filter(Boolean)
  const texts: string[] = []
  let budget = TEXT_BUDGET
  for (const text of allTexts) {
    if (budget <= 0) break
    const head = Array.from(text.slice(0, budget * 2)).slice(0, budget)
    budget -= head.length
    texts.push(head.join(''))
  }
  return {
    live: live.length,
    images: live.filter(element => element.type === 'image').length,
    shapes: live.filter(element => element.type !== 'image' && element.type !== 'text').length,
    textCount: allTexts.length,
    texts,
    fileMap: data.fileMap || {},
  }
}

/** 解析失败时抛错，由调用方决定兜底 */
export const summarizeWhiteboard = (content: string) => {
  const cached = cache.get(content)
  if (cached) return cached
  const value = compute(content)
  cache.set(content, value)
  if (cache.size > LIMIT) cache.delete(cache.keys().next().value)
  return value
}

/** 画布笔记的摘要：内存里有正文就按正文算，没有就用列表带来的 */
export const canvasSummaryOf = (note: any) => {
  if (typeof note.content !== 'string') return note.canvas || EMPTY
  try { return summarizeWhiteboard(note.content) } catch { return EMPTY }
}

/** 列表里的一行说明：画布里的文字，没有文字就说有几个元素 */
export const canvasPreviewText = (note: any) => {
  const { texts, live } = canvasSummaryOf(note)
  const text = texts.map(item => stripMarkdownToPreviewText(item).trim()).filter(Boolean).join(' ').slice(0, PREVIEW_LENGTH)
  return text || (live > 0 ? tr('画布笔记 · {0} 个元素', live) : tr('画布笔记'))
}
