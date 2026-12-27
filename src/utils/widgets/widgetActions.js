import { tr } from '../tr.mjs'
import { useStore } from '../../store/useStore'
import { confirmAction, notifyError, notifySuccess, promptInput } from '../notify'
import { openWidgetHome } from '../../store/useWidgetStore'

/** 实例的显示名：与组件同名时只显示一次，否则「组件 · 实例」 */
export const instanceLabel = (widgetName, instanceName) => (
  !instanceName || instanceName === widgetName ? widgetName : `${widgetName} · ${instanceName}`
)

/** 笔记里引用实例的 Markdown：[显示名](app://widget/<实例 id>) */
export const widgetEmbedMarkdown = (widgetName, instance) =>
  `[${instanceLabel(widgetName, instance.name).replace(/[[\]]/g, '')}](app://widget/${instance.id})`

/** 把实例引用追加到某篇笔记末尾 */
export const insertInstanceIntoNote = async (note, widgetName, instance) => {
  const state = useStore.getState()
  const content = String(note.content || '').replace(/\s+$/, '')
  const result = await state.updateNote(note.id, { content: `${content}${content ? '\n\n' : ''}${widgetEmbedMarkdown(widgetName, instance)}\n` })
  if (result?.success === false) throw new Error(result.error || tr('插入失败'))
  notifySuccess(tr('已插入到「{0}」', note.title || tr('未命名笔记')))
}

/** 新建实例（询问名称）并直接打开 */
export const createInstanceInteractive = async (widget) => {
  const name = await promptInput({ title: tr('新建实例'), label: tr('名称'), defaultValue: `${widget.name} ${(widget.instanceCount || 0) + 1}`, confirmText: tr('新建') })
  if (!name) return null
  const result = await window.electronAPI.widgets.createInstance(widget.id, name)
  if (!result?.success) {
    notifyError(result?.error || tr('新建失败'))
    return null
  }
  openWidgetHome(widget.id, result.data.id)
  return result.data
}

export const renameInstance = async (instance) => {
  const name = await promptInput({ title: tr('重命名实例'), label: tr('名称'), defaultValue: instance.name, confirmText: tr('保存') })
  if (!name) return
  const result = await window.electronAPI.widgets.renameInstance(instance.id, name)
  if (!result?.success) notifyError(result?.error || tr('重命名失败'))
}

/** 删除实例（进入最近删除），返回是否已删除 */
export const deleteInstance = async (instance) => {
  const refs = instance.notes?.length ? tr('引用它的 {0} 篇笔记会显示可恢复。', instance.notes.length) : ''
  const ok = await confirmAction({ title: tr('删除实例'), message: tr('删除「{0}」？30 天内可以在“最近删除”里恢复。{1}', instance.name, refs), confirmText: tr('删除'), danger: true })
  if (!ok) return false
  const result = await window.electronAPI.widgets.deleteInstance(instance.id)
  if (!result?.success) notifyError(result?.error || tr('删除失败'))
  return Boolean(result?.success)
}

/** 删除组件及其全部实例（实例进入最近删除），返回是否已删除 */
export const deleteWidget = async (widget) => {
  const ok = await confirmAction({
    title: tr('删除组件'),
    message: tr('删除「{0}」和它的 {1} 个实例？30 天内可以恢复实例。', widget.name, widget.instanceCount || 0),
    confirmText: tr('删除'), danger: true,
  })
  if (!ok) return false
  const result = await window.electronAPI.widgets.delete(widget.id)
  if (!result?.success) notifyError(result?.error || tr('删除失败'))
  return Boolean(result?.success)
}

export const exportWidget = async (widget) => {
  const result = await window.electronAPI.widgets.exportFile(widget.id)
  if (!result?.success) return notifyError(result?.error || tr('导出失败'))
  if (result.data) notifySuccess(tr('组件已导出'))
}

/**
 * 固定到桌面：首页卡片默认以卡片（compact）尺寸放到桌面，其他入口以展开（medium）尺寸；
 * 会记住位置、大小和置顶，下次启动按设置自动恢复。已经在桌面上就把它找出来。
 */
export const pinToDesktop = async (instanceId, { size = 'medium' } = {}) => {
  const result = await window.electronAPI.widgets.pinToDesktop(instanceId, { size })
  if (!result?.success) return notifyError(result?.error || tr('固定到桌面失败'))
  if (result.data?.pinned) notifySuccess(tr('已固定到桌面'))
}

/** 把首页内置卡片（今日待办、快速记录……）固定到桌面 */
export const pinHomeCardToDesktop = async (cardId) => {
  const result = await window.electronAPI.widgets.pinToDesktop({ cardId })
  if (!result?.success) return notifyError(result?.error || tr('固定到桌面失败'))
  if (result.data?.pinned) notifySuccess(tr('已固定到桌面'))
}

// 旧名字保留给其他入口：现在等同于固定到桌面
export const openMiniWindow = (instanceId) => pinToDesktop(instanceId, { size: 'medium' })

export const toggleHomeInstance = async (instanceId) => {
  const { toggleInstanceOnHome } = await import('../../store/useHomeStore')
  if (toggleInstanceOnHome(instanceId)) notifySuccess(tr('已放到首页'))
}
