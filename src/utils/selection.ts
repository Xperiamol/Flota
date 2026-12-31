export const toggle = (selected, id) => {
  const next = new Set(selected)
  if (!next.delete(id)) next.add(id)
  return next
}

/** 在 base 上把 anchor 到 id 这一段设为 on；划选往回拖时重新从 base 计算，划过的项自然复原 */
export const range = (order, anchor, id, base, on = true) => {
  const next = new Set(base)
  const end = order.indexOf(id)
  if (end < 0) return next
  const start = order.indexOf(anchor)
  const from = start < 0 ? end : start
  for (const item of order.slice(Math.min(from, end), Math.max(from, end) + 1)) {
    if (on) next.add(item)
    else next.delete(item)
  }
  return next
}

/** 只保留可见项；没有变化时原样返回，避免无谓的状态更新 */
export const retain = (order, selected) => {
  const visible = new Set(order)
  const next = [...selected].filter((id) => visible.has(id))
  return next.length === selected.size ? selected : new Set(next)
}

export const selectAll = (order) => new Set(order)
