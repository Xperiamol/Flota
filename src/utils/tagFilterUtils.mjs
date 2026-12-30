/**
 * 将平铺的筛选标签列表整理为渲染单元：
 * 虚拟分组前缀（如 `项目/`）与其紧随的第一个子标签（如 `/Flota`）绑定为不可拆单元，
 * 防止换行时分组前缀孤立悬在行尾。
 */
export function groupTagsForDisplay(tags = []) {
  const result = []
  for (let i = 0; i < tags.length; i += 1) {
    const tag = tags[i]
    const next = tags[i + 1]
    if (tag?.isVirtual && next && !next.isVirtual && next.depth === 1) {
      result.push({ type: 'groupHead', prefix: tag, firstChild: next })
      i += 1
    } else {
      result.push({ type: 'single', tag })
    }
  }
  return result
}
