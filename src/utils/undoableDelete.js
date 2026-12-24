import { batchDeleteTodos, deleteTodo, restoreTodos } from '../api/todoAPI'
import { useStore } from '../store/useStore'
import { notifyError, notifyWithAction, reportResult } from './notify'

// 删除立即生效，提示里带「撤销」。笔记和待办都是软删除，撤销就是恢复。

const shorten = (text) => {
  const value = String(text || '').trim().replace(/\s+/g, ' ')
  return value.length > 16 ? `${value.slice(0, 16)}…` : value
}

const deletedMessage = (ids, label, unit) => (
  ids.length === 1 && shorten(label) ? `已删除「${shorten(label)}」` : `已删除 ${ids.length} ${unit}`
)

export async function deleteTodosWithUndo(ids, label, message) {
  const targets = [...ids]
  if (targets.length === 0) return
  if (targets.length === 1) await deleteTodo(targets[0])
  else await batchDeleteTodos(targets)
  notifyWithAction(message || deletedMessage(targets, label, '项待办'), {
    label: '撤销',
    onClick: async () => {
      try {
        await restoreTodos(targets)
      } catch (error) {
        notifyError(`撤销失败：${error.message || '未知原因'}`)
      }
    },
  })
}

/** 笔记已经删掉（进了回收站）后调用，给一个撤销入口 */
export function offerNoteUndo(ids, label) {
  const targets = [...ids]
  notifyWithAction(deletedMessage(targets, label, '篇笔记'), {
    label: '撤销',
    onClick: async () => {
      const store = useStore.getState()
      reportResult(
        targets.length === 1 ? await store.restoreNote(targets[0]) : await store.batchRestoreNotes(targets),
        '撤销删除',
      )
    },
  })
}
