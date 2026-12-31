// Markdown 预览的性能辅助：按块增量更新 DOM、渲染节流、代码高亮与公式缓存。
// 只影响预览显示，不参与任何保存 / 序列化。
import { mathMarkup, renderMath } from '../markdown/plugins/math.ts'

const BLOCK_KEY = Symbol('flotaPreviewBlock')
const keyOf = (node: any) => (node.nodeType === 1 ? node.outerHTML : `${node.nodeType}:${node.nodeValue}`)

/** 预览里把一个顶层节点换成别的（附件卡片、播放器）时调用，下次比对仍认得它 */
export const transferPreviewBlock = (from: any, to: any) => {
  if (from[BLOCK_KEY] !== undefined) to[BLOCK_KEY] = from[BLOCK_KEY]
}

/**
 * 用新的 HTML 更新容器，只替换首尾相同部分之间的顶层节点。
 * 没变的段落保留原节点：图片不重新加载、录音不中断、折叠与表格横向滚动位置不丢。
 * @returns {{ inserted: Node[], removed: number, kept: number }}
 */
export function patchPreviewBlocks(container: HTMLElement, html: string, beforeInsert?: (node: any) => void) {
  const template = container.ownerDocument.createElement('template')
  template.innerHTML = html
  // 节点上挂着 BLOCK_KEY 这个扩展属性
  const next: any[] = Array.from((template.content || template).childNodes)
  const nextKeys = next.map(keyOf)
  const prev: any[] = Array.from(container.childNodes)

  let start = 0
  while (start < prev.length && start < next.length && prev[start][BLOCK_KEY] === nextKeys[start]) start += 1
  let end = 0
  while (end < prev.length - start && end < next.length - start
    && prev[prev.length - 1 - end][BLOCK_KEY] === nextKeys[next.length - 1 - end]) end += 1

  const anchor = end ? prev[prev.length - end] : null
  for (let i = start; i < prev.length - end; i += 1) prev[i].remove()
  const inserted = next.slice(start, next.length - end)
  inserted.forEach((node, index) => {
    node[BLOCK_KEY] = nextKeys[start + index]
    if (node.nodeType === 1) beforeInsert?.(node)
    container.insertBefore(node, anchor)
  })
  return { inserted, removed: prev.length - start - end, kept: start + end }
}

const selfAndDescendants = (node, selector) => {
  if (node.nodeType !== 1) return []
  const found = Array.from(node.querySelectorAll(selector))
  return node.matches(selector) ? [node, ...found] : found
}

export const lazyPreviewImages = (node) => {
  for (const img of selfAndDescendants(node, 'img')) {
    img.setAttribute('loading', 'lazy')
    img.setAttribute('decoding', 'async')
  }
}

/** 整篇换了（切换笔记、同步覆盖）而不是在打字：开头和结尾都对不上 */
export const isReplacedContent = (previous, next) => (
  previous.slice(0, 64) !== next.slice(0, 64) && previous.slice(-64) !== next.slice(-64)
)

/**
 * 渲染前要等多久。短而快的文档排到下一个任务（先让输入框把字画出来）；
 * 慢文档防抖，但连续输入时最多落后 maxWait，不会一直不更新。
 * @param {{ length: number, lastCost: number, waited: number, replaced?: boolean }} input
 *   内容长度、上次渲染耗时、已经欠了多久、是否整篇换了
 */
export function previewRenderDelay({ length, lastCost, waited, replaced = false }) {
  if (replaced || (length <= 5000 && lastCost < 16)) return 0
  const debounce = Math.min(300, Math.max(80, lastCost * 3))
  const maxWait = Math.max(500, lastCost * 6)
  return Math.max(0, Math.min(debounce, maxWait - waited))
}

const lruGet = (cache, key, limit, create) => {
  const hit = cache.get(key)
  if (hit !== undefined) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const value = create()
  cache.set(key, value)
  if (cache.size > limit) cache.delete(cache.keys().next().value)
  return value
}

const highlightCache = new Map()
/** 代码高亮按「语言 + 代码」缓存：打字时没动过的代码块不再重新高亮 */
export const cacheHighlight = (highlight) => (code, lang, attrs) => (
  lruGet(highlightCache, `${lang}\0${code}`, 200, () => highlight(code, lang, attrs))
)

/** 让渲染器只输出公式占位；公式等节点插进预览时再画（见 fillPreviewMath） */
export function deferPreviewMath(md) {
  const placeholder = (latex, display) => mathMarkup(latex, display, false).replace(' data-type=', ' data-preview-math=')
  md.renderer.rules.flota_math_inline = (tokens, index) => placeholder(tokens[index].content, false)
  md.renderer.rules.flota_math_block = (tokens, index) => `${placeholder(tokens[index].content, true)}\n`
  return md
}

const mathCache = new Map()
export function fillPreviewMath(node) {
  for (const element of selfAndDescendants(node, '[data-preview-math]')) {
    const display = element.getAttribute('data-preview-math') === 'math-block'
    const latex = element.getAttribute('data-latex') || ''
    element.innerHTML = lruGet(mathCache, `${display}\0${latex}`, 500, () => renderMath(latex, display))
    element.setAttribute('data-type', element.getAttribute('data-preview-math'))
    element.removeAttribute('data-preview-math')
  }
}
