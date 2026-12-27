// 「复制文字」的转换，规则与手机版分享一致
const WIKI = /!?\[\[([^\]\r\n]+)\]\]/g
const LINK = /!?\[((?:\\.|[^\]\\\n])*)\]\([^)\n]*\)/g
const TASK = /^[ \t]*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s*/
const PREFIX = /^[ \t]*(?:#{1,6}\s+|(?:>\s*)+|[-+*]\s+|\d+[.)]\s+)/
// 星号紧贴汉字也是强调；下划线只在词边界算，免得拆掉 snake_case
const INLINE = /(\*\*|__|~~|==|\*|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}]))(\S(?:.*?\S)?)\1/gu
const FENCE = /^\s*(`{3,}|~{3,})/
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/
const TABLE_RULE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*)?$/

const plainLine = (line) => {
  const task = line.match(TASK)
  let text = task
    ? `${task[1] === ' ' ? '☐' : '☑'} ${line.slice(task[0].length)}`.trimEnd()
    : line.replace(PREFIX, '')
  // 编辑器会把正文里的记号转义存盘，先藏起来，免得被当成格式去掉
  const literals = []
  text = text.replace(/\\\[\\\[/g, '[[').replace(/\\\]\\\]/g, ']]')
    .replace(WIKI, (_, target) => target.split('|')[0].split('#')[0].trim())
    .replace(/\\([\\`*_{}[\]()#+\-.!~>|=<])/g, (_, char) => `\u0000${literals.push(char) - 1}\u0000`)
    .replace(LINK, '$1')
  for (let pass = 0; pass < 3; pass += 1) text = text.replace(INLINE, '$2')
  return text.replace(/`/g, '').replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => literals[index])
}

export const plainText = (title, markdown) => {
  let fence = null
  const lines = []
  for (const line of String(markdown || '').replace(/\r\n/g, '\n').split('\n')) {
    const marker = line.match(FENCE)?.[1][0]
    if (marker && (!fence || fence === marker)) fence = fence ? null : marker
    else if (fence) lines.push(line)
    else if (!RULE.test(line) && !TABLE_RULE.test(line)) lines.push(plainLine(line))
  }
  const body = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const heading = String(title || '').trim()
  if (!heading || body.split('\n')[0].trim() === heading) return body
  return [heading, body].filter(Boolean).join('\n\n')
}
