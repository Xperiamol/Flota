import { stripMarkdownToPreviewText } from './markdownTextUtils'

// 画布内容动辄几 MB，一次保存里补图片映射、数元素、生成列表摘要都要它。
// 这里只解析一次、只留下派生结果；缓存很小，避免旧版本内容长期占内存。
const cache = new Map()
const LIMIT = 4
const PREVIEW_LENGTH = 100

const compute = content => {
  const data = JSON.parse(content)
  const elements = Array.isArray(data.elements) ? data.elements : []
  let live = 0
  let text = ''
  for (const element of elements) {
    if (element.isDeleted) continue
    live += 1
    // 摘要只要前 100 字，够了就不再清洗后面的文本元素
    if (text.length >= PREVIEW_LENGTH || element.type !== 'text' || !element.text?.trim()) continue
    const clean = stripMarkdownToPreviewText(element.text).trim()
    if (clean) text = text ? `${text} ${clean}` : clean
  }
  return { total: elements.length, live, fileMap: data.fileMap || {}, text: text.substring(0, PREVIEW_LENGTH) }
}

/** 解析失败时抛错，由调用方决定兜底 */
export const summarizeWhiteboard = content => {
  const cached = cache.get(content)
  if (cached) return cached
  const value = compute(content)
  cache.set(content, value)
  if (cache.size > LIMIT) cache.delete(cache.keys().next().value)
  return value
}
