import { useEffect, useRef } from 'react'

// 主进程想释放隐藏着的主窗口前先问一句：现在销毁界面会不会丢东西？
// 已经落盘的内容由 __flushEditorSaves 保证；这里只管还没进磁盘的状态。

const blockers = new Set<() => unknown>()

export function addReleaseBlocker(isBusy: () => unknown): () => void {
  blockers.add(isBusy)
  return () => blockers.delete(isBusy)
}

/** 组件里有不能中断的事（录音、专注计时、没发出去的附件）时拦住释放 */
export function useReleaseBlocker(busy: unknown) {
  const ref = useRef(busy)
  ref.current = busy
  useEffect(() => addReleaseBlocker(() => ref.current), [])
}

export function isReleaseBlocked(root: ParentNode = document) {
  if ([...blockers].some((isBusy) => isBusy())) return true
  // 打开着的弹窗里通常有没提交的内容
  if (root.querySelector('[role="dialog"]')) return true
  // 标了 data-draft 的输入框：打了字还没发出去
  return [...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-draft] input, [data-draft] textarea, textarea[data-draft], input[data-draft]')]
    .some((field) => field.value.trim())
}
