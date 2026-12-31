import { tr } from './tr.ts'
// 应用内通知 / 确认框的全局入口。
//
// 组件外（编辑器节点视图、工具函数、事件回调）也能调用，统一由 ErrorProvider 渲染成
// 应用风格的 Snackbar / 确认对话框，替代系统原生 alert() / confirm()。
// 没有 Provider 挂载时（极早期或异常场景）退回原生弹框，保证提示不会丢。

export interface NotifyPayload {
  type: 'toast' | 'confirm' | 'prompt'
  severity?: string
  message?: string
  action?: { label: string; onClick: () => void }
  title?: string
  label?: string
  placeholder?: string
  defaultValue?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  resolve?: (value: any) => void
}
type NotifyListener = (payload: NotifyPayload) => void

const listeners = new Set<NotifyListener>()

export const subscribeNotify = (listener: NotifyListener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const emit = (payload: NotifyPayload) => {
  if (listeners.size === 0) return false
  listeners.forEach((listener) => listener(payload))
  return true
}

const notify = (severity: string) => (message: unknown) => {
  const text = String(message || '')
  if (!text) return
  if (!emit({ type: 'toast', severity, message: text })) {
    try { window.alert(text) } catch {}
  }
}

export const notifyError = notify('error')

/**
 * store 的写操作失败时返回 { success: false, error } 而不是抛错。
 * 调用方用它把失败告诉用户：成功返回 true，失败提示「<动作>失败：原因」并返回 false。
 * @param {{ success?: boolean, error?: string }|undefined} result
 * @param {string} action 例如「删除笔记」
 */
export const reportResult = (result: { success?: boolean; error?: string } | null | undefined, action: string) => {
  if (result && result.success !== false) return true
  notifyError(tr('{0}失败：{1}', action, result?.error || tr('未知原因')))
  return false
}
export const notifyWarning = notify('warning')
export const notifySuccess = notify('success')
export const notifyInfo = notify('info')

/**
 * 带一个操作按钮的提示（如「已移到 9月25日 · 撤销」）。
 * @param {string} message
 * @param {{ label: string, onClick: () => void }} action
 */
export const notifyWithAction = (message: unknown, action: { label: string; onClick: () => void }, severity = 'success') => {
  const text = String(message || '')
  if (!text) return
  emit({ type: 'toast', severity, message: text, action })
}

/**
 * 应用内确认框。
 * @returns {Promise<boolean>} 用户点确认为 true，取消 / 关闭为 false
 */
export const confirmAction = ({
  title = tr('确认操作'),
  message = '',
  confirmText = tr('确定'),
  cancelText = tr('取消'),
  danger = false
}: { title?: string; message?: string; confirmText?: string; cancelText?: string; danger?: boolean } = {}) => new Promise<boolean>((resolve) => {
  const delivered = emit({ type: 'confirm', title, message, confirmText, cancelText, danger, resolve })
  if (!delivered) {
    try { resolve(window.confirm(message || title)) } catch { resolve(false) }
  }
})

/**
 * 应用内输入框（Electron 不支持 window.prompt，调用会直接返回 null）。
 * @returns {Promise<string|null>} 确认时返回输入内容（已去除首尾空白），取消返回 null
 */
export const promptInput = ({
  title = tr('请输入'),
  message = '',
  label = '',
  placeholder = '',
  defaultValue = '',
  confirmText = tr('确定'),
  cancelText = tr('取消')
}: { title?: string; message?: string; label?: string; placeholder?: string; defaultValue?: string; confirmText?: string; cancelText?: string } = {}) => new Promise<string | null>((resolve) => {
  const delivered = emit({
    type: 'prompt',
    title,
    message,
    label,
    placeholder,
    defaultValue,
    confirmText,
    cancelText,
    resolve
  })
  if (!delivered) resolve(null)
})
