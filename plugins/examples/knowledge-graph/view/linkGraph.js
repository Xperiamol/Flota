// 从笔记内容里提取关联：[[双链]]、应用内引用（插入链接 / 关联画布）、标签。
// 纯函数，无外部依赖；双链规则与 src/store/useLinkGraph.js 保持一致。

const WIKI_LINK_RE = /\[\[([^\]\n]+?)\]\]/g
const APP_LINK_RE = /\[(?:\\.|[^\]\\\n])*\]\(<?app:\/\/(note|whiteboard)\/([^\s)>]+)>?\)/g

const stripCodeBlocks = (text) => {
  if (!text) return ''
  return text
    .replace(/```[\s\S]*?```/g, (m) => ' '.repeat(m.length))
    .replace(/~~~[\s\S]*?~~~/g, (m) => ' '.repeat(m.length))
    .replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length))
}

const unescapeBrackets = (text) => {
  if (!text) return ''
  return text.replace(/\\([[\]])/g, '$1')
}

/** [[目标]] / [[目标|别名]] / [[目标#小节]] → 目标 */
export const extractWikiTargets = (text) => {
  if (!text || typeof text !== 'string') return []
  const cleaned = unescapeBrackets(stripCodeBlocks(text))
  const out = []
  let m
  WIKI_LINK_RE.lastIndex = 0
  while ((m = WIKI_LINK_RE.exec(cleaned)) !== null) {
    const raw = m[1]
    if (!raw) continue
    const target = raw.split('|')[0].split('#')[0].trim()
    if (target) out.push(target)
  }
  return out
}

/** [文字](app://note/<id>) / [文字](app://whiteboard/<id>) → id（sync_id 或本地 id） */
export const extractAppReferences = (text) => {
  if (!text || typeof text !== 'string') return []
  const cleaned = stripCodeBlocks(text)
  const out = []
  let m
  APP_LINK_RE.lastIndex = 0
  while ((m = APP_LINK_RE.exec(cleaned)) !== null) {
    try { out.push(decodeURIComponent(m[2])) } catch { out.push(m[2]) }
  }
  return out
}

/** 笔记的标签：逗号分隔的字符串或 JSON 数组 */
export const parseNoteTags = (value) => {
  if (Array.isArray(value)) return value.map((tag) => String(tag).trim()).filter(Boolean)
  if (!value) return []
  const text = String(value)
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text)
      if (Array.isArray(parsed)) return parsed.map((tag) => String(tag).trim()).filter(Boolean)
    } catch { /* 按逗号分隔处理 */ }
  }
  return text.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean)
}

/** 字符显示宽度：ASCII / 半角算 0.5，中文及全角算 1 */
export const charDisplayWidth = (ch) => {
  const cp = ch.codePointAt(0)
  if (cp == null) return 0
  if (cp <= 0x007f || (cp >= 0xff61 && cp <= 0xff9f)) return 0.5
  return 1
}

/** 字符串显示宽度 */
export const displayWidth = (text) => {
  let width = 0
  for (const ch of Array.from(String(text || ''))) {
    width += charDisplayWidth(ch)
  }
  return width
}

/** 超过 maxWidth（按显示宽度）截断并追加省略号 */
export const truncateLabel = (text, maxWidth = 16) => {
  const str = String(text || '')
  if (displayWidth(str) <= maxWidth) return str
  let width = 0
  let out = ''
  for (const ch of Array.from(str)) {
    const w = charDisplayWidth(ch)
    if (width + w > maxWidth) break
    width += w
    out += ch
  }
  return `${out.trimEnd()}…`
}

const boxesOverlap = (a, b) => !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2)

/**
 * 简单标签避让：
 * - 放大到 labelAllScale 以上时显示全部候选标签；
 * - 否则先放置 priorityIndices（悬停/选中/搜索命中等），再按度数从高到低依次放置，
 *   与已放标签框相交的隐藏。
 */
export const selectVisibleLabels = ({
  nodes,
  positions,
  degree,
  scale = 1,
  candidates,
  priorityIndices = [],
  fontSize,
  maxWidth = 16,
  labelAllScale = 1.4,
  nodeRadiusFn = () => 6,
}) => {
  const candidateSet = candidates instanceof Set
    ? candidates
    : new Set(candidates || nodes.map((_, i) => i))

  if (scale >= labelAllScale) {
    return new Set(candidateSet)
  }

  const safeScale = Math.max(scale, 0.2)
  const fs = fontSize ?? (11.5 / Math.max(scale, 0.6))
  const padX = 8 / safeScale
  const padY = 4 / safeScale

  const labelBoxOf = (index) => {
    const p = positions[index]
    const node = nodes[index]
    if (!p || !node) return null
    const r = nodeRadiusFn(node, degree[index] || 0)
    const raw = node.kind === 'tag' ? `#${node.title}` : node.title
    const text = truncateLabel(raw, maxWidth)
    const w = Math.max(displayWidth(text), 1) * fs + padX
    const h = fs * 1.3 + padY
    const y1 = p.y + r + 2 / safeScale
    return { x1: p.x - w / 2, x2: p.x + w / 2, y1, y2: y1 + h }
  }

  const visible = new Set()
  const placed = []

  // 优先放置悬停、选中、搜索命中等节点，确保它们始终可见
  const seenPriority = new Set()
  for (const index of priorityIndices) {
    if (index == null || index < 0 || index >= nodes.length || seenPriority.has(index)) continue
    seenPriority.add(index)
    visible.add(index)
    const box = labelBoxOf(index)
    if (box) placed.push(box)
  }

  const remaining = [...candidateSet]
    .filter((index) => !seenPriority.has(index) && index >= 0 && index < nodes.length)
    .sort((a, b) => (degree[b] || 0) - (degree[a] || 0) || a - b)

  for (const index of remaining) {
    const box = labelBoxOf(index)
    if (!box) continue
    if (placed.some((other) => boxesOverlap(box, other))) continue
    placed.push(box)
    visible.add(index)
  }

  return visible
}
