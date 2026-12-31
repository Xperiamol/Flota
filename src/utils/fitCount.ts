/**
 * 固定高度的格子里能完整放下几条。全放得下返回 total；否则要给「还有 N 项」留位置。
 * heights 可以只是前几条的实测高度：total 大于它时一定放不下全部。
 */
export function fitCount(heights, { total = heights.length, available, gap = 0, moreHeight = 0 }) {
  const all = heights.reduce((sum, h) => sum + h, 0) + gap * Math.max(0, heights.length - 1)
  if (total === heights.length && all <= available) return total
  let count = 0
  let used = 0
  for (const h of heights) {
    if (used + h + gap + moreHeight > available) break
    used += h + gap
    count += 1
  }
  return count
}
