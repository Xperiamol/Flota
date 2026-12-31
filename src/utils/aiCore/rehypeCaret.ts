// rehype 插件：把流式光标 <span class="reply-caret"> 插到最后一个非空白文字节点后面。
// 代码块（<pre><code>）末尾常带一个 remark 补上的换行，光标插在它前面，避免单独掉到下一行。

const VOID_TAGS = new Set(['hr', 'br', 'img', 'input', 'svg', 'path'])

function findLastTextTarget(node, insideCode = false) {
  if (!node || !Array.isArray(node.children)) return null
  const inCode = insideCode || node.tagName === 'code'
  for (let i = node.children.length - 1; i >= 0; i -= 1) {
    const child = node.children[i]
    if (!child) continue
    if (child.type === 'text') {
      if (/\S/.test(child.value || '')) {
        return { parent: node, index: i, node: child, inCode }
      }
      continue
    }
    if (child.type === 'element' && !VOID_TAGS.has(child.tagName)) {
      const found = findLastTextTarget(child, inCode)
      if (found) return found
    }
  }
  return null
}

function makeCaretNode(fading) {
  return {
    type: 'element',
    tagName: 'span',
    properties: {
      className: fading ? ['reply-caret', 'reply-caret-fading'] : ['reply-caret'],
      ariaHidden: 'true',
    },
    children: [],
  }
}

export default function rehypeCaret(options: { fading?: boolean } = {}) {
  const fading = Boolean(options?.fading)
  return (tree) => {
    if (!tree || !Array.isArray(tree.children) || tree.children.length === 0) return
    const caret = makeCaretNode(fading)
    const target = findLastTextTarget(tree, false)
    if (!target) return
    const { parent, index, node, inCode } = target
    if (inCode && typeof node.value === 'string' && node.value.endsWith('\n')) {
      node.value = node.value.slice(0, -1)
      parent.children.splice(index + 1, 0, caret, { type: 'text', value: '\n' })
    } else {
      parent.children.splice(index + 1, 0, caret)
    }
  }
}
