// 一个窗口可以同时挂载笔记、画布和嵌入编辑器，不能用一个会互相覆盖的回调。
export interface FlushOptions { reason?: string }
interface EditorSaver {
  flush: (options: FlushOptions) => unknown
  priority: number
  isPending: () => boolean
}
const savers = new Set<EditorSaver>()
const savesInFlight = new Map<unknown, Promise<unknown>>()
const failedSaves = new Map<string, unknown>()
// 卸载编辑器后，关闭/同步仍必须等待已经发出的保存。失败按笔记记：
// 重新打开后是另一个编辑器实例，它把同一篇存成功了，旧实例留下的失败就不该再拦着退出和同步。
export function trackEditorSave(key: unknown, promise: Promise<unknown>, noteId: unknown = key) {
  const note = String(noteId)
  savesInFlight.set(key, promise)
  const settle = () => { if (savesInFlight.get(key) === promise) savesInFlight.delete(key) }
  promise.then(() => { settle(); failedSaves.delete(note) }, error => { settle(); failedSaves.set(note, error) })
}
export function registerEditorSaver(flush: EditorSaver['flush'], priority = 0, isPending: () => boolean = () => false): () => void {
  const entry = { flush, priority, isPending }
  savers.add(entry)
  return () => savers.delete(entry)
}
export async function flushEditorSaves(options: FlushOptions = {}) {
  // 串行让外层元数据和内层画布各自完成；任何失败都传给关闭/同步调用者。
  do {
    for (const { flush } of [...savers].sort((a, b) => a.priority - b.priority)) await flush(options)
    while (savesInFlight.size) await Promise.all([...savesInFlight.values()])
  } while ([...savers].some(entry => entry.isPending()))
  if (failedSaves.size) throw [...failedSaves.values()][0]
}
if (typeof window !== 'undefined') {
  window.__flushEditorSaves = flushEditorSaves
  window.__saveBeforeClose = flushEditorSaves
}
