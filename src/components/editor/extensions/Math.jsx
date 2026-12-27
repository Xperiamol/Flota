import { tr } from '../../../utils/tr.mjs'
import { useState } from 'react'
import { Node, InputRule, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material'
import mathPlugin, { readInlineMath, renderMath } from '../../../markdown/plugins/math.js'

const unwrapFormula = (value) => {
  const text = value.trim()
  for (const [open, close] of [['$$', '$$'], ['\\[', '\\]'], ['\\(', '\\)'], ['$', '$']]) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > open.length + close.length) {
      return text.slice(open.length, -close.length).trim()
    }
  }
  return text
}
const templates = [
  [tr('分数'), '\\frac{a}{b}'], [tr('上下标'), 'x_{i}^{2}'], [tr('根号'), '\\sqrt{x}'],
  [tr('求和'), '\\sum_{i=1}^{n} i'], [tr('积分'), '\\int_{a}^{b} f(x)\\,dx'],
  [tr('矩阵'), '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'],
]

const MathView = ({ node, updateAttributes, selected, editor }) => {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const display = node.type.name === 'blockMath'
  const edit = () => {
    if (!editor.isEditable) return
    setDraft(node.attrs.latex)
    setOpen(true)
  }
  const save = () => {
    if (!draft.trim()) return
    updateAttributes({ latex: unwrapFormula(draft) })
    setOpen(false)
    editor.commands.focus()
  }
  return (
    <NodeViewWrapper as={display ? 'div' : 'span'} className={`${display ? 'math-block' : 'math-inline'} math-node${selected ? ' math-selected' : ''}`}>
      <span contentEditable={false} role="button" tabIndex={0} aria-label={tr('编辑公式')}
        title={tr('点击编辑公式')} onClick={edit}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); edit() } }}
        dangerouslySetInnerHTML={{ __html: renderMath(node.attrs.latex, display) }} />
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{tr('编辑')}{display ? tr('独立') : tr('行内')}{tr('公式')}</DialogTitle>
        <DialogContent>
          <TextField autoFocus fullWidth multiline minRows={display ? 4 : 2} label={tr('LaTeX 公式')}
            value={draft} onChange={event => setDraft(event.target.value)} sx={{ mt: 1 }}
            helperText={tr('支持直接粘贴 $…$、$$…$$ 或 LaTeX。Ctrl / ⌘ + Enter 保存。')}
            onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); save() } }} />
          <Box sx={{ mt: 1.5, display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {templates.map(([label, latex]) => <Chip key={label} label={label} size="small" onClick={() => setDraft(current => `${unwrapFormula(current)}${current.trim() ? ' ' : ''}${latex}`)} />)}
          </Box>
          <Box sx={{ mt: 2, p: 2, overflowX: 'auto' }} dangerouslySetInnerHTML={{ __html: renderMath(unwrapFormula(draft), display) }} />
        </DialogContent>
        <DialogActions><Button onClick={() => setOpen(false)}>{tr('取消')}</Button><Button onClick={save} disabled={!draft.trim()}>{tr('保存')}</Button></DialogActions>
      </Dialog>
    </NodeViewWrapper>
  )
}

const createMathNode = (display) => Node.create({
  name: display ? 'blockMath' : 'inlineMath',
  group: display ? 'block' : 'inline',
  inline: !display,
  atom: true,
  selectable: true,
  draggable: display,
  addAttributes: () => ({ latex: { default: '', parseHTML: element => element.getAttribute('data-latex'), renderHTML: attrs => ({ 'data-latex': attrs.latex }) } }),
  parseHTML: () => [{ tag: `[data-type="${display ? 'math-block' : 'math-inline'}"][data-latex]` }],
  // 编辑器里由 MathView 显示；这里的 HTML 只用于复制到 Word、飞书等处，带上 LaTeX 源码，否则粘过去是空的。
  // 粘回 Flota 时按 data-latex 解析，里面的文字不会重复。
  renderHTML({ node, HTMLAttributes }) {
    const source = display ? `$$${node.attrs.latex}$$` : `$${node.attrs.latex}$`
    return [display ? 'div' : 'span', mergeAttributes(HTMLAttributes, { 'data-type': display ? 'math-block' : 'math-inline', class: display ? 'math-block' : 'math-inline' }), source]
  },
  addNodeView: () => ReactNodeViewRenderer(MathView),
  addStorage() {
    return { markdown: {
      serialize(state, node, parent, index) {
        if (display) { state.write(`$$\n${node.attrs.latex}\n$$`); state.closeBlock(node) }
        else {
          // `$a$$b$` is ambiguous after reopening. Keep adjacent formula nodes
          // visually separate and serialize them as unambiguous Markdown.
          if (index > 0 && parent?.child(index - 1)?.type === node.type) state.write(' ')
          state.write(`$${node.attrs.latex}$`)
        }
      },
      parse: { setup(md) { md.use(mathPlugin, { render: false }) } },
    } }
  },
  addInputRules() {
    return [new InputRule({
      find: display ? /^\$\$\s$/ : /(?:\$[^$\n]+\$|\\\([^\n]+\\\))$/,
      handler: ({ state, range, match }) => {
        if (state.selection.$from.parent.type.spec.code || state.selection.$from.marks().some(mark => mark.type.name === 'code')) return null
        if (display) {
          state.tr.replaceWith(range.from - 1, range.to, this.type.create({ latex: 'E = mc^2' }))
        } else {
          const source = state.selection.$from.parent.textContent.slice(0, state.selection.$from.parentOffset) + match[0].slice(-1)
          const parsed = readInlineMath(source, source.length - match[0].length)
          if (!parsed) return null
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex: parsed.latex }))
        }
      },
    })]
  },
})

export const InlineMath = createMathNode(false)
export const BlockMath = createMathNode(true)

// 正文里的 `<div>`、`&lt;` 这类字面文字：存成 Markdown 后下次加载会被当成 HTML 标签 / 实体，
// 标签整个消失、实体被解码。只转义会被这样解析的写法，`a < b` 保持原样，源码模式里仍然好读。
const escapeHtmlLikeText = (text) => text
  .replace(/&(?=#?[a-z0-9]+;)/gi, '&amp;')
  .replace(/<(?=[a-z/!?])/gi, '&lt;')

// Literal dollars (plain paste, escaped Markdown, logs) must remain literal
// after saving and reopening; math nodes write their own delimiters directly.
export const MathAwareText = Node.create({
  name: 'text',
  group: 'inline',
  addStorage() {
    return { markdown: {
      serialize(state, node, parent, index) {
        state.options.escapeExtraCharacters = /\$/g
        // 紧跟在段内换行后面的文字就在行首：`- `、`# `、`1. ` 要转义，否则重开后变成列表 / 标题
        if (index > 0 && parent?.child(index - 1).type.name === 'hardBreak') state.atBlockStart = true
        state.text(state.inAutolink ? node.text : escapeHtmlLikeText(node.text), !state.inAutolink)
      },
      parse: {},
    } }
  },
})
