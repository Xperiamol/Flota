// 首次引导的定位计算：高亮框与说明卡片放在哪里。纯函数，便于单测。

export const TOUR_LAYOUT = { margin: 16, gap: 16, maxWidth: 360, minSideWidth: 280, holePadding: 6 }

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

/**
 * @param {object} input
 * @param {number} input.viewportWidth
 * @param {number} input.viewportHeight
 * @param {{ left: number, top: number, width: number, height: number }|null} input.rect 目标元素位置；没有目标或目标不可见时为 null
 * @param {number} input.cardHeight 卡片内容完整展开时的高度
 * @returns {{ placement: 'right'|'left'|'below'|'above'|'center', left: number, top: number, width: number, height: number,
 *   hole: { x: number, y: number, width: number, height: number }|null }}
 */
export function computeTourLayout({ viewportWidth, viewportHeight, rect, cardHeight }) {
  const { margin, gap, maxWidth, minSideWidth, holePadding } = TOUR_LAYOUT
  const fullWidth = Math.max(0, Math.min(maxWidth, viewportWidth - margin * 2))
  const height = Math.round(Math.max(0, Math.min(cardHeight, viewportHeight - margin * 2)))
  const fitX = (left, width) => Math.round(clamp(left, margin, Math.max(margin, viewportWidth - width - margin)))
  const fitY = top => Math.round(clamp(top, margin, Math.max(margin, viewportHeight - height - margin)))
  const centered = {
    placement: 'center',
    width: Math.round(fullWidth),
    height,
    left: fitX((viewportWidth - fullWidth) / 2, fullWidth),
    top: fitY((viewportHeight - height) / 2),
    hole: null,
  }

  const visible = rect && rect.width > 0 && rect.height > 0
    && rect.left < viewportWidth && rect.left + rect.width > 0
    && rect.top < viewportHeight && rect.top + rect.height > 0
  if (!visible) return centered

  const hole = {
    x: Math.round(rect.left - holePadding),
    y: Math.round(rect.top - holePadding),
    width: Math.round(rect.width + holePadding * 2),
    height: Math.round(rect.height + holePadding * 2),
  }

  const rightSpace = viewportWidth - (hole.x + hole.width) - gap - margin
  const leftSpace = hole.x - gap - margin
  if (Math.max(leftSpace, rightSpace) >= Math.min(minSideWidth, fullWidth)) {
    const placement = rightSpace >= leftSpace ? 'right' : 'left'
    const width = Math.round(Math.min(fullWidth, placement === 'right' ? rightSpace : leftSpace))
    const left = placement === 'right' ? hole.x + hole.width + gap : hole.x - gap - width
    return { placement, width, height, left: Math.round(left), top: fitY(hole.y - margin), hole }
  }

  const left = fitX(hole.x + hole.width / 2 - fullWidth / 2, fullWidth)
  const below = hole.y + hole.height + gap
  if (below + height + margin <= viewportHeight) return { ...centered, placement: 'below', left, top: Math.round(below), hole }
  const above = hole.y - gap - height
  if (above >= margin) return { ...centered, placement: 'above', left, top: Math.round(above), hole }

  // 四周都放不下：卡片居中，不画一个会被卡片盖住的高亮框
  return centered
}
