// 时间轴详情弹层放哪：优先贴在气泡左侧；左边放不下就放到气泡下方或上方，
// 并把高度限制在剩余空间内，任何情况下都尽量不盖住打开它的那张卡片。

const MARGIN = 12
const GAP = 8
const TOP_INSET = 40 // 让开标题栏

export function placeDetailPopover({ anchor, viewport, maxWidth = 520, minSideWidth = 360, minHeight = 160 }) {
  const fullWidth = Math.min(maxWidth, viewport.width - MARGIN * 2)
  const heightCap = Math.min(560, Math.round(viewport.height * 0.74))
  const roomLeft = anchor.left - GAP - MARGIN
  if (roomLeft >= minSideWidth) {
    return { placement: 'left-start', width: Math.min(maxWidth, roomLeft), maxHeight: heightCap, overlap: false }
  }
  const roomBelow = viewport.height - anchor.bottom - GAP - MARGIN
  const roomAbove = anchor.top - GAP - TOP_INSET
  const below = roomBelow >= Math.min(320, heightCap) || roomBelow >= roomAbove
  const room = below ? roomBelow : roomAbove
  // 卡片几乎占满窗口时上下都没地方，只能叠在上面并收进视口
  if (room < minHeight) return { placement: 'left-start', width: fullWidth, maxHeight: heightCap, overlap: true }
  return { placement: below ? 'bottom-end' : 'top-end', width: fullWidth, maxHeight: Math.min(heightCap, room), overlap: false }
}

export const detailPopoverModifiers = (overlap) => [
  { name: 'offset', options: { offset: [0, GAP] } },
  { name: 'flip', enabled: false },
  { name: 'preventOverflow', options: { altAxis: overlap, padding: { top: TOP_INSET, bottom: MARGIN, left: MARGIN, right: MARGIN } } },
]
