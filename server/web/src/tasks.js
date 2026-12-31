const TASK = /^((?:\s*>)*\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\](?=[ \u00a0])/

/**
 * 切换正文里第 index 个勾选框。
 * total 是页面上实际画出来的个数；和正文里数出来的对不上（写在代码块等特殊位置）就不动，免得改错行。
 */
export function toggleTask(markdown, index, total) {
  const lines = markdown.split('\n')
  const tasks = []
  let fence = null
  lines.forEach((line, i) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && !fence) fence = mark
    else if (mark && mark[0] === fence?.[0] && mark.length >= fence.length && line.trim() === mark) fence = null
    else if (!fence && TASK.test(line)) tasks.push(i)
  })
  if (index < 0 || tasks.length !== total) return null
  const at = tasks[index]
  lines[at] = lines[at].replace(TASK, (_, head, mark) => `${head}[${mark === ' ' ? 'x' : ' '}]`)
  return lines.join('\n')
}
