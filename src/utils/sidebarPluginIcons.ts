/**
 * 提取插件/组件名称首字用于侧栏重复图标去重：
 * 中文取第一个字，英文取首字母大写，跳过前导空白和符号。
 */
export function getPluginInitial(name) {
  const trimmed = String(name || '').trim()
  if (!trimmed) return ''
  const match = trimmed.match(/[\p{L}\p{N}]/u)
  const char = match ? match[0] : Array.from(trimmed)[0] || ''
  return char.toUpperCase()
}

/**
 * 保证侧栏插件 Tooltip 包含插件名称。
 */
export function buildPluginTooltip(name, tooltip) {
  const title = String(name || '').trim()
  const tip = String(tooltip || '').trim()
  if (!tip) return title
  if (!title || tip.includes(title)) return tip
  return `${title} · ${tip}`
}

/**
 * 按显示顺序找出重复使用同一图标的插件/组件项：
 * 同一图标首次出现保留原图标，从第二个起返回其 id 以便改显示首字。
 */
export function findDuplicatePluginIconIds(items) {
  const seen = new Set()
  const duplicates = new Set()
  for (const item of items || []) {
    if (!item?.isPluginItem || item.iconKey == null) continue
    if (seen.has(item.iconKey)) {
      duplicates.add(item.id)
    } else {
      seen.add(item.iconKey)
    }
  }
  return duplicates
}
