const LIST_ITEM = /^([ \t]*)(?:([-*+]) (?:\[[ xX]\] )?|(\d{1,9})([.)]) )/

export interface TextReplacement {
  start: number
  end: number
  text: string
  caret: number
}

/** 光标是否在 ``` 或 ~~~ 代码块里：代码里的 - 和 1. 不是列表 */
const insideFence = (before: string[]): boolean => {
  let fence = ''
  for (const line of before) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (!mark) continue
    if (!fence) fence = mark
    else if (mark[0] === fence[0] && mark.length >= fence.length) fence = ''
  }
  return Boolean(fence)
}

/**
 * Markdown 源码里在列表项中按回车：接着起下一项，空项则退出列表，有序列表后面的编号跟着顺延。
 * 与手机版 DocumentFormatter.continueList 规则一致。不在列表里时返回 null，交给浏览器换行。
 */
export function continueList(text: string, caret: number): TextReplacement | null {
  const start = text.lastIndexOf('\n', caret - 1) + 1
  const newline = text.indexOf('\n', caret)
  const lineEnd = newline === -1 ? text.length : newline
  const item = LIST_ITEM.exec(text.slice(start, lineEnd))
  if (!item || start + item[0].length > caret) return null
  if (insideFence(text.slice(0, start).split('\n'))) return null

  const [prefix, indent, , digits, delimiter] = item
  const leaving = start + prefix.length === lineEnd
  const nextPrefix = digits
    ? `${indent}${Number(digits) + 1}${delimiter} `
    : prefix.replace(/\[[xX]\] $/, '[ ] ')
  const head = leaving ? '' : text.slice(start, caret) + '\n' + nextPrefix
  const result = { start, end: lineEnd, text: head + text.slice(caret, lineEnd), caret: start + head.length }
  if (!digits || newline === -1) return result

  // 同一级里连续的编号整体加一（退出时减一）；子项和空行跳过，遇到别的内容停下
  const rest = text.slice(newline + 1).split('\n')
  let expected = Number(digits) + 1
  let changedLines = 0
  for (const [index, line] of rest.entries()) {
    if (!line.trim() || /^[ \t]*/.exec(line)![0].length > indent.length) continue
    const sibling = LIST_ITEM.exec(line)
    if (!sibling || sibling[1] !== indent || sibling[4] !== delimiter || Number(sibling[3]) !== expected) break
    rest[index] = `${indent}${expected + (leaving ? -1 : 1)}${line.slice(indent.length + sibling[3].length)}`
    expected++
    changedLines = index + 1
  }
  if (!changedLines) return result
  const oldTail = text.slice(newline + 1).split('\n').slice(0, changedLines).join('\n')
  return { ...result, end: newline + 1 + oldTail.length, text: result.text + '\n' + rest.slice(0, changedLines).join('\n') }
}
