import nativeCoreModule = require('./nativeCore')
const { summarizeCanvas } = nativeCoreModule

const EMPTY = { live: 0, images: 0, shapes: 0, textCount: 0, texts: [] }
const BATCH = 4

/** 画布的摘要（列表用）和看得见的文字（搜索用）。正文没变就用上次算好的，解析在后台线程进行 */
function createCanvasSummaries(noteDAO) {
  const cache = new Map() // 笔记 id → { revision, summary, words }

  const refresh = async (rows) => {
    const stale = rows.filter(({ id, revision }) => !cache.has(id) || cache.get(id).revision !== revision)
    for (let i = 0; i < stale.length; i += BATCH) {
      await Promise.all(stale.slice(i, i + BATCH).map(async ({ id, revision }) => {
        const content = noteDAO.findByIdIncludeDeleted(id)?.content
        const { words = '', ...summary } = (content && await summarizeCanvas(content)) || EMPTY
        cache.set(id, { revision, summary, words: words.toLowerCase() })
      }))
    }
  }

  return {
    /** 给没带正文的画布补上摘要（note.canvas） */
    async attach(notes) {
      const omitted = notes.filter((note) => note.canvas_bytes != null)
      for (const note of notes) delete note.canvas_bytes
      if (!omitted.length) return
      await refresh(noteDAO.canvasRevisions(omitted.map(({ id }) => id)))
      for (const note of omitted) note.canvas = cache.get(note.id)?.summary || EMPTY
    },

    /** 画布上写着这段话的笔记 id */
    async matching(query) {
      const rows = noteDAO.canvasRevisions()
      await refresh(rows)
      const text = String(query).toLowerCase()
      return rows.filter(({ id }) => cache.get(id)?.words.includes(text)).map(({ id }) => id)
    }
  }
}

export = { createCanvasSummaries }
