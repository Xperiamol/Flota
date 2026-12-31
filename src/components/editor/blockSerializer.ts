import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

/**
 * 按顶层块缓存的 Markdown 序列化。整篇重转时，库会反复扫描越来越长的输出，长笔记每次保存要十几毫秒；
 * 这里只重转改过的块，结果与 serializer.serialize(doc) 逐字节一致（editor-regression 里有随机对照）。
 * 拿不准一致的块直接退回整篇转换。
 */
const blockCache = new WeakMap() // 块节点 → { key, text, closed, escape }；null 表示这一块只能整篇转换

const PROBE = { type: { name: 'flotaProbe' } }

// 库没有导出 state 类：借一个假节点把它拿出来
const createState = (serializer) => {
  let state
  const probe = Object.create(serializer, { nodes: { value: { ...serializer.nodes, flotaProbe: (current) => { state = current } } } })
  probe.serialize({ forEach: (visit) => visit(PROBE, 0, 0) })
  return state
}

// 段尾叠了几层粗斜体时，库把没整理完的标记留到后面的块再处理。
// 就地处理掉：不改动文字才算和整篇转换等价，否则返回 false。
const settleInlines = (state) => {
  while (state.inlines.length) {
    const { length } = state.inlines
    const before = state.out
    state.render(PROBE)
    if (state.out !== before) return false
    if (state.inlines.length === length) state.inlines.pop() // 不完整的记录，库也不会再用到
  }
  return true
}

export const serializeByBlock = (serializer: any, doc: ProseMirrorNode) => {
  for (let index = 0; index < doc.childCount; index += 1) {
    if (blockCache.get(doc.child(index)) === null) return serializer.serialize(doc)
  }
  const state = createState(serializer)
  const chunks = []
  let last = '' // 已输出内容的最后一个字符，换行判断只看它
  let run = 0 // 前面紧挨着几个同类型的块：相邻有序列表靠它交替用 `.` 和 `)`
  for (let index = 0; index < doc.childCount; index += 1) {
    const node = doc.child(index)
    run = index > 0 && doc.child(index - 1).type === node.type ? run + 1 : 0
    // 除了节点本身，会影响这一块输出的就是这几样
    const key = [last, state.closed ? state.closed.type.name : '', run % 2, Boolean(state.options.escapeExtraCharacters)].join('|')
    let entry = blockCache.get(node)
    if (entry?.key !== key) {
      state.out = last
      state.render(node, doc, index)
      if (!settleInlines(state) || !state.out.startsWith(last)) {
        blockCache.set(node, null)
        return serializer.serialize(doc)
      }
      entry = { key, text: state.out.slice(last.length), closed: state.closed, escape: state.options.escapeExtraCharacters }
      // 序列化出错时混进来的函数源码不缓存，下次重新转
      if (!entry.text.includes('native code')) blockCache.set(node, entry)
    }
    state.closed = entry.closed
    state.options.escapeExtraCharacters = entry.escape
    chunks.push(entry.text)
    if (entry.text) last = entry.text.at(-1)
  }
  return chunks.join('')
}
