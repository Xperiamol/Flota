import { summarizeWhiteboard } from './whiteboardSummary'

// 这次会话里已经落盘、且上一版内容仍引用着的图片不用再传一遍（照片多的画布每次几十 MB）。
// 要求仍被引用，是因为被删掉的图片可能已被清理任务回收，撤销删除时必须重新写盘。
export function filesNeedingSave(files: Record<string, any> = {}, savedIds: Set<string> | Map<string, any>, previousContent?: string) {
  let previous = {}
  try { previous = summarizeWhiteboard(previousContent || '{}').fileMap } catch {}
  return Object.fromEntries(Object.entries(files || {}).filter(([id]) => !(savedIds.has(id) && previous[id])))
}

// 尚未下载的图片不在 Excalidraw.files 中，但仍被场景引用，保存不能删掉其路径。
export function preserveWhiteboardFileMap(elements: readonly any[], savedFiles: Record<string, any>, previousContent?: string) {
  let previous = {}
  try { previous = summarizeWhiteboard(previousContent || '{}').fileMap } catch {}
  const available = { ...previous, ...savedFiles }
  return Object.fromEntries(elements.filter(element => element.type === 'image' && element.fileId && !element.isDeleted)
    .map(element => [element.fileId, available[element.fileId]])
    .filter(([, file]) => file))
}
