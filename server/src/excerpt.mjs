/** 列表里那两行摘要：去掉 Markdown 记号 */
export function excerptOf(content, title = '') {
  const text = content.slice(0, 1200)
    .replace(/^---\n[\s\S]*?\n---\n?/, '')
    .replace(/```[^\n]*\n?/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>\n]*>/g, '')
    .replace(/^(?=.*--)[ \t:|-]+$/gm, '') // 表格的分隔行
    .replace(/^\s*\|(.*)$/gm, (_, row) => row.replace(/\s*\|\s*/g, ' '))
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/(\*\*|__|~~|==|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const heading = title.trim()
  return (heading && text.startsWith(heading) ? text.slice(heading.length).trim() : text).slice(0, 160)
}
