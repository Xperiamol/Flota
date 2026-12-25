const { summarizeCanvas } = require('./nativeCore')

const EMPTY = { live: 0, images: 0, shapes: 0, textCount: 0, texts: [] }
const BATCH = 4

/** 给没带正文的画布补上摘要（note.canvas）。正文没变就用上次算好的，解析在后台线程进行 */
function createCanvasSummaries(noteDAO) {
  const cache = new Map() // 笔记 id → { stamp, summary }

  const summarize = async (id, stamp) => {
    const content = noteDAO.findById(id)?.content
    const summary = (content && await summarizeCanvas(content)) || EMPTY
    cache.set(id, { stamp, summary })
    return summary
  }

  return {
    async attach(notes) {
      const missing = []
      for (const note of notes) {
        const { canvas_bytes: bytes } = note
        delete note.canvas_bytes
        if (bytes == null) continue
        const stamp = `${note.updated_at}:${bytes}`
        const cached = cache.get(note.id)
        if (cached?.stamp === stamp) note.canvas = cached.summary
        else missing.push({ note, stamp })
      }
      for (let i = 0; i < missing.length; i += BATCH) {
        await Promise.all(missing.slice(i, i + BATCH).map(async ({ note, stamp }) => {
          note.canvas = await summarize(note.id, stamp)
        }))
      }
    }
  }
}

module.exports = { createCanvasSummaries }
