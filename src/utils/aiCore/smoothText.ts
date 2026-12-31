// 流式文字平滑吐字的纯函数计算：按字素切分，避免在代理对或组合 emoji 中间截断。

export const SMOOTH_DIVISOR = 14
export const DRAIN_DURATION_MS = 200

const graphemeSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null

/** 按字素切分字符串；不支持 Intl.Segmenter 时退化到按码点切分，仍不会拆开 UTF-16 代理对 */
export function splitGraphemes(text) {
  const str = String(text || '')
  if (!str) return []
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(str), (part) => part.segment)
  }
  return Array.from(str)
}

/**
 * 计算下一帧应展示的字素数。
 * - active=true：每帧放出 max(1, ceil(积压字数 / 14))
 * - active=false（收尾中）：在 drainDurationMs (200ms) 内按经过时间匀速放完剩余字素
 */
export function nextSmoothCount({
  shownCount,
  totalCount,
  active,
  drainStartCount = shownCount,
  elapsedMs = 0,
  drainDurationMs = DRAIN_DURATION_MS,
}) {
  const shown = Math.max(0, Math.min(shownCount, totalCount))
  if (shown >= totalCount) return totalCount
  if (active) {
    const backlog = totalCount - shown
    const step = Math.max(1, Math.ceil(backlog / SMOOTH_DIVISOR))
    return Math.min(totalCount, shown + step)
  }
  if (drainDurationMs <= 0 || elapsedMs >= drainDurationMs) return totalCount
  const start = Math.max(0, Math.min(drainStartCount, totalCount))
  const remaining = totalCount - start
  if (remaining <= 0) return totalCount
  const progress = Math.max(0, Math.min(1, elapsedMs / drainDurationMs))
  const byTime = start + Math.ceil(remaining * progress)
  return Math.min(totalCount, Math.max(shown, byTime))
}
