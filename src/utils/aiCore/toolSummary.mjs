// 把一条消息里的工具调用归并成单行展示所需的数据结构：
// 进行中只取当前一项；全部完成后按工具名合并，失败项单独标出，悬停展示汇总 summary。

export function isToolFailed(tc) {
  return Boolean(tc && (tc.error || tc.action?.status === 'failed'))
}

export function getRunningTool(toolCalls, activeTool) {
  const list = Array.isArray(toolCalls) ? toolCalls : []
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const tc = list[i]
    if (tc && (!tc.done || tc.action?.status === 'running')) {
      return tc
    }
  }
  if (activeTool) return { name: activeTool, done: false }
  return null
}

export function groupCompletedTools(toolCalls) {
  const list = Array.isArray(toolCalls) ? toolCalls : []
  const byKey = new Map()
  const ordered = []
  for (const tc of list) {
    if (!tc?.name) continue
    const failed = isToolFailed(tc)
    const key = failed ? `${tc.name}::failed` : tc.name
    let entry = byKey.get(key)
    if (!entry) {
      entry = { key, name: tc.name, failed, count: 0, summaries: [] }
      byKey.set(key, entry)
      ordered.push(entry)
    }
    entry.count += 1
    const tip = failed ? (tc.error || tc.summary) : tc.summary
    if (tip && !entry.summaries.includes(tip)) {
      entry.summaries.push(tip)
    }
  }
  return ordered
}
