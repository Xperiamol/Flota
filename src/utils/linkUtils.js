import { tr } from './tr.mjs'
// Never decode an entire URL: encoded &, # and / can be part of signed links.
export const normalizeLinkUrl = (value, { allowRelative = false } = {}) => {
  let text = String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
  if ((text.startsWith('<') && text.endsWith('>')) || (text.startsWith('“') && text.endsWith('”'))) text = text.slice(1, -1).trim()
  if (!text || /[\u0000-\u001F\u007F]/.test(text)) return ''
  if (/^(?:images|audio|attachments)\//i.test(text)) return `app://${text}`
  if (text.startsWith('#')) return allowRelative ? text : ''
  if (text.startsWith('//')) text = `https:${text}`
  if (/^[^\s@/:?#]+@[^\s@/:?#]+\.[^\s@/:?#]+$/.test(text)) text = `mailto:${text}`
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text) && /^(?:localhost|(?:[^\s/.:?#]+\.)+[\p{L}][\p{L}\d-]+)(?::\d+)?(?:[/?#]|$)/iu.test(text)) text = `https://${text}`
  if (!/^[a-z][a-z\d+.-]*:/i.test(text)) {
    return allowRelative && !/[<>\s]/.test(text) ? text : ''
  }
  if (!/^(?:https?:|mailto:|tel:|file:|app:)/i.test(text)) return ''
  try {
    const url = new URL(text)
    if (/^https?:$/.test(url.protocol) && !url.hostname) return ''
    if (url.protocol === 'mailto:' && !url.pathname) return ''
    return url.href
  } catch { return '' }
}

export const markdownLinkDestination = (href) => `<${String(href || '')
  .replace(/\\/g, '%5C').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/[\r\n]/g, '')}>`

export const openNoteLink = async (href) => {
  const url = normalizeLinkUrl(href)
  if (!url) return false
  if (/^app:\/\/widget\//i.test(url)) {
    // 组件实例引用：打开所属组件的主页并进入该实例
    const { openWidgetInstance } = await import('../store/useWidgetStore')
    return openWidgetInstance(decodeURIComponent(new URL(url).pathname.slice(1)))
  }
  if (/^app:\/\/todo-list\//i.test(url)) {
    window.dispatchEvent(new CustomEvent('flota:open-todo-list', { detail: decodeURIComponent(new URL(url).pathname.slice(1)) }))
    return true
  }
  if (/^app:\/\/todo\//i.test(url)) {
    const { fetchTodos } = await import('../api/todoAPI')
    const reference = decodeURIComponent(new URL(url).pathname.slice(1))
    const todo = (await fetchTodos({ includeCompleted: true })).find(item => String(item.sync_id || item.id) === reference)
    if (!todo) return false
    window.dispatchEvent(new CustomEvent('flota:open-todo', { detail: todo }))
    return true
  }
  if (/^app:\/\/(?:note|whiteboard)\//i.test(url)) {
    const { useStore } = await import('../store/useStore')
    const reference = decodeURIComponent(new URL(url).pathname.slice(1))
    const note = useStore.getState().notes.find(item => String(item.sync_id || item.id) === reference || String(item.id) === reference)
    if (!note) return false
    if (new URLSearchParams(window.location.search).get('type') === 'note' && window.electronAPI?.createNoteWindow) {
      await window.electronAPI.createNoteWindow(note.id)
      return true
    }
    useStore.getState().setCurrentView('notes')
    useStore.getState().setSelectedNoteId(note.id)
    return true
  }
  if (/^file:/i.test(url)) {
    const parsed = new URL(url)
    let path = decodeURIComponent(parsed.pathname)
    if (parsed.hostname) path = `//${parsed.hostname}${path}`
    else if (/^\/[a-z]:\//i.test(path)) path = path.slice(1)
    await window.electronAPI?.system?.openPath?.(path)
  } else if (/^app:/i.test(url)) {
    // 应用内附件：打不开（文件丢失、路径不合法）时告诉用户，不要点了没反应
    const result = await window.electronAPI?.attachments?.open?.(url.replace(/^app:\/\//i, ''))
    if (result?.success === false) {
      const { notifyError } = await import('./notify')
      notifyError(tr('打开失败：{0}', result.error || tr('未知原因')))
    }
  } else if (window.electronAPI?.system?.openExternal) {
    await window.electronAPI.system.openExternal(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
  return true
}
