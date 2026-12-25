// 笔记列表的增量加载：主进程给出顺序和修订号，只传界面手里没有或已经过期的笔记。
import { fetchChangedNotes } from '../api/noteAPI'
import { normalizeTags } from '../utils/tagUtils'
import { isContentOmitted, withFullContent } from '../utils/noteContent'
import { reuseUnchangedNotes } from './noteReuse'

// 上次收到的每篇笔记和它当时的修订号。整体替换、不原地改：请求在途时另一次加载不会影响它
let received = { epoch: null, byId: new Map() }

/**
 * @param {() => object[]} currentNotes 读取界面此刻的笔记；请求前后各读一次
 * @param {object} options 筛选条件；query 为全文搜索
 * @returns {Promise<object[]>} 完整列表。内容没变的笔记沿用原对象，全部没变时就是原数组
 */
export const loadNoteList = async (currentNotes, options = {}) => {
  // 打开过的画布继续带全文，编辑器靠它发现别处的修改
  const fullContentIds = currentNotes()
    .filter((note) => note.note_type === 'whiteboard' && !isContentOmitted(note))
    .map((note) => note.id)
  const needsFull = new Set(fullContentIds)
  const base = received
  const revisions = {}
  for (const [id, { note, revision }] of base.byId) {
    if (!(needsFull.has(id) && isContentOmitted(note))) revisions[id] = revision
  }

  const { epoch, order, notes } = await fetchChangedNotes({ ...options, fullContentIds, known: { epoch: base.epoch, revisions } })
  const fresh = new Map(notes.map((note) => [note.id, { ...note, tags: normalizeTags(note.tags) }]))
  const list = order.map(([id]) => fresh.get(id) ?? base.byId.get(id).note)

  // 等待期间刚打开的画布已经有了全文，不能被这份只有摘要的结果盖掉
  const opened = (note) => isContentOmitted(note)
    && currentNotes().some((item) => item.id === note.id && !isContentOmitted(item))
  while (list.some(opened)) {
    for (const [index, note] of list.entries()) {
      if (opened(note)) list[index] = await withFullContent(note)
    }
  }

  const merged = reuseUnchangedNotes(currentNotes(), list)
  // 搜索和筛选只看到一部分笔记，其余的留着，清空搜索时不用重读
  const partial = Object.keys(options).length > 0
  const byId = new Map(partial && received.epoch === epoch ? received.byId : [])
  order.forEach(([id, revision], index) => byId.set(id, { note: merged[index], revision }))
  received = { epoch, byId }
  return merged
}
