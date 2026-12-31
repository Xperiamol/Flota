import { Extension } from '@tiptap/core'
import { TableMap } from '@tiptap/pm/tables'

// Markdown 表格没有列宽语法，拖过的列宽只记在本机，重新打开时按「表头 + 列数」对回原来的表格。
const STORAGE_KEY = 'flota:table-widths'
const MAX_NOTES = 300
const META = 'tableWidthsRestore'

const readAll = () => {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

const readNote = (noteId) => {
  const saved = readAll()[noteId]
  return Array.isArray(saved) ? saved : []
}

const writeNote = (noteId, tables) => {
  const all = readAll()
  if (!tables.length && !all[noteId]) return
  delete all[noteId]
  let entries = Object.entries(all)
  if (tables.length) entries.push([noteId, tables])
  entries = entries.slice(-MAX_NOTES)
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries))) } catch { /* 存不下就只在这次打开期间有效 */ }
}

// 只存表头的短哈希，不把笔记文字抄到别处
const hash = (text) => {
  let value = 5381
  for (let i = 0; i < text.length; i += 1) value = ((value * 33) ^ text.charCodeAt(i)) >>> 0
  return value.toString(36)
}

const collectTables = (doc) => {
  const tables = []
  doc.descendants((node, pos) => {
    if (node.type.spec.tableRole !== 'table') return !node.isTextblock
    const widths = []
    const head = []
    node.firstChild?.forEach((cell) => {
      head.push(cell.textContent.trim())
      for (let i = 0; i < (cell.attrs.colspan || 1); i += 1) widths.push(cell.attrs.colwidth?.[i] || 0)
    })
    tables.push({ node, pos, index: tables.length, key: hash(head.join('\u0000')), widths })
    return false
  })
  return tables
}

/** 先找表头相同的（重名时取位置最近的），再找同一位置、列数相同的（表头被改过） */
export const matchTableWidths = <T extends { key: string; index: number; widths: number[] }>(tables: T[], saved: any[]) => {
  const left = saved.filter((item) => item && Array.isArray(item.widths))
  const result = new Map<T, number[]>()
  const take = (table, fits) => {
    const found = left
      .filter((item) => item.widths.length === table.widths.length && fits(item))
      .sort((a, b) => Math.abs(a.index - table.index) - Math.abs(b.index - table.index))[0]
    if (!found) return
    left.splice(left.indexOf(found), 1)
    result.set(table, found.widths)
  }
  tables.forEach((table) => take(table, (item) => item.key === table.key))
  tables.forEach((table) => { if (!result.has(table)) take(table, (item) => item.index === table.index) })
  return result
}

const restore = (editor, noteId) => {
  const saved = readNote(noteId)
  if (!saved.length) return
  const { tr } = editor.state
  matchTableWidths(collectTables(tr.doc), saved).forEach((widths, { node, pos }) => {
    const map = TableMap.get(node)
    new Set(map.map).forEach((cellPos) => {
      const cell = node.nodeAt(cellPos)
      const start = map.colCount(cellPos)
      const own = widths.slice(start, start + cell.attrs.colspan)
      tr.setNodeMarkup(pos + 1 + cellPos, null, { ...cell.attrs, colwidth: own.some(Boolean) ? own : null })
    })
  })
  // 不进撤销记录，也不算改过笔记
  if (tr.docChanged) editor.view.dispatch(tr.setMeta(META, true).setMeta('addToHistory', false).setMeta('preventUpdate', true))
}

export const TableWidthMemory = Extension.create({
  name: 'tableWidthMemory',
  addOptions: () => ({ noteId: null }),
  onCreate() {
    if (this.options.noteId != null) restore(this.editor, String(this.options.noteId))
  },
  onTransaction({ transaction }) {
    if (this.options.noteId == null || !transaction.docChanged || transaction.getMeta(META)) return
    const noteId = String(this.options.noteId)
    // setContent（云同步、AI 改写载入新版）会带上 preventUpdate 标记：新内容里没有列宽，要重新套上而不是清掉
    if (transaction.getMeta('preventUpdate') !== undefined) { restore(this.editor, noteId); return }
    const next = collectTables(transaction.doc)
      .filter((table) => table.widths.some(Boolean))
      .map(({ index, key, widths }) => ({ index, key, widths }))
    if (JSON.stringify(next) !== JSON.stringify(readNote(noteId))) writeNote(noteId, next)
  },
})
