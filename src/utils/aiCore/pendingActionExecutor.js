import { tr } from '../tr.mjs'
import { applyAISettings } from './appSettings'
import { createGenerationTask } from './generationTask'
// 统一的待确认动作执行器（问题2）。
//
// 固定链路：validate pending -> resolve immutable target/source -> get latest scene
//          -> execute/generate -> persist -> refresh -> mark done。
//
// 历史问题：AIChatView / AICommandCenter / whiteboardAI / WhiteboardEditor 各写一套，
// 白板动作的 claim（单次 + TTL）、目标解析、刷新规则不一致。这里把"执行"这一段收敛到
// 单一入口；UI 只负责把返回结果反映到消息状态（标记 running/done/failed），不再各自决定
// 该不该 claim、该不该刷新。
//
// 返回结构：{ success, message, error, finalAction, reloadNotes, reloadTodos }

import {
  executeCreateWhiteboardToolAction,
  executeUpdateWhiteboardToolAction,
} from '../whiteboardAI'

import { probeAllSizes } from '../widgets/widgetGeneration'
import { useWidgetActionProgress } from '../widgets/widgetActionProgress'
import { ensureActionProgressSubscription, useActionSteps } from './actionProgress'

const WHITEBOARD_ACTIONS = new Set(['create_whiteboard', 'update_whiteboard'])
// 组件生成 / 修改：在渲染层执行（生成 → 沙箱预跑 → 自动修复 → 保存），进度显示在确认卡片里
const WIDGET_ACTIONS = new Set(['create_widget', 'update_widget'])
// 白板执行器已在保存后刷新笔记。
const NOTE_REFRESH_ACTIONS = new Set(['create_note', 'edit_note', 'edit_notes', 'save_document'])
const TODO_REFRESH_ACTIONS = new Set(['create_todo', 'create_todos'])
// 单篇笔记类动作：完成后卡片可以直接“查看”结果
const SINGLE_NOTE_ACTIONS = new Set(['create_note', 'edit_note', 'create_whiteboard', 'update_whiteboard', 'save_document'])
const NOTE_CONTENT_ACTIONS = new Set(['edit_note', 'edit_notes'])

const pickResultNoteId = (name, result) => {
  if (!SINGLE_NOTE_ACTIONS.has(name)) return null
  const id = result?.noteId ?? result?.result?.id ?? result?.result?.noteId ?? null
  return id == null ? null : id
}

// 白板动作走后端 gate：先 claim（consume = 单次 + TTL 校验），拿不到就直接失败，
// 避免重复执行或动作过期后执行。以 store 里的 args/context 快照为准。
// fallback：内存条目丢失（重启 / 超 TTL）时，后端会用确认卡持久化的 {name,args,context} 重建。
const buildFallback = (action) => ({
  name: action.name,
  args: action.args || {},
  context: action.context || null,
})

const executeWhiteboardAction = async (action, overrides, deps, task) => {
  const claim = await window.electronAPI?.ai?.consumePendingAction?.(action.actionId, buildFallback(action))
  if (!claim?.success) {
    throw new Error(claim?.error || tr('待确认操作不存在或已过期'))
  }
  task?.throwIfCancelled()
  const claimedArgs = { ...(claim.action?.args || action.args || {}), ...(overrides || {}) }
  const actionContext = claim.action?.context || action.context || null
  if (task) task.referenceImages = actionContext?.referenceImages || []

  if (action.name === 'create_whiteboard') {
    return executeCreateWhiteboardToolAction({
      args: claimedArgs,
      currentNote: deps.currentNote,
      notes: deps.notes,
      actionContext,
      createNote: deps.createNote,
      deleteNote: deps.deleteNote,
      updateNote: deps.updateNote,
      loadNotes: deps.loadNotes,
      task,
    })
  }
  return executeUpdateWhiteboardToolAction({
    args: claimedArgs,
    currentNote: deps.currentNote,
    notes: deps.notes,
    actionContext,
    updateNote: deps.updateNote,
    loadNotes: deps.loadNotes,
    setSelectedNoteId: deps.setSelectedNoteId,
    task,
  })
}

const executeWidgetAction = async (action, task) => {
  const claim = await window.electronAPI?.ai?.consumePendingAction?.(action.actionId, buildFallback(action))
  if (!claim?.success) {
    throw new Error(claim?.error || tr('待确认操作不存在或已过期'))
  }
  const args = claim.action?.args || action.args || {}
  const report = (progress) => useWidgetActionProgress.getState().report(action.actionId, progress)
  const isUpdate = action.name === 'update_widget'

  let previewInstanceId = args.instance_id || null
  let instanceCount = 0
  if (isUpdate) {
    const list = await window.electronAPI.widgets.instances(args.id)
    if (!list?.success) throw new Error(list?.error || tr('组件不存在'))
    instanceCount = list.data.length
    if (!previewInstanceId || !list.data.some((item) => item.id === previewInstanceId)) previewInstanceId = list.data[0]?.id || null
  }

  // 对话智能体自己写好的代码：提交时已预跑通过，这里确保草稿还在（过期就重建并重新预跑）再保存
  if (typeof args.code === 'string' && args.code) {
    report({ stage: 'saving', round: 0 })
    const ensured = await window.electronAPI.widgets.ensureDraft({ draftId: args.draft_id, code: args.code, widgetId: isUpdate ? args.id : null, instanceId: previewInstanceId })
    if (!ensured?.success) throw new Error(ensured?.error || tr('组件草稿无法创建'))
    const draftId = ensured.data.draftId
    if (!ensured.data.reused) {
      report({ stage: 'testing', round: 0 })
      const problems = await probeAllSizes(draftId, ensured.data.sizes, task?.signal)
      task?.throwIfCancelled()
      if (problems.length) {
        await window.electronAPI.widgets.discardDraft(draftId).catch(() => {})
        throw new Error(tr('预览检查未通过，原组件未修改：{0}', problems.map((item) => item.message).slice(0, 3).join(tr('；'))))
      }
    }
    task?.beginCommit()
    const saved = await window.electronAPI.widgets.saveDraft(draftId, {
      instanceName: args.instance_name,
      versionNote: isUpdate ? tr('AI 修改：{0}', String(args.summary || '').slice(0, 40)) : tr('AI 生成'),
    })
    if (!saved?.success) throw new Error(saved?.error || tr('保存失败'))
    useWidgetActionProgress.getState().clear(action.actionId)
    const widgetName = saved.data.widget?.name || args.widget_name || tr('组件')
    return {
      success: true,
      message: isUpdate ? tr('已修改组件「{0}」{1}', widgetName, instanceCount > 1 ? tr('，{0} 个实例都已生效', instanceCount) : '') : tr('已生成组件「{0}」，已固定到侧边栏', widgetName),
      action: claim.action || action,
      resultData: { mode: isUpdate ? 'update' : 'create', widgetId: saved.data.widget?.id, widgetName, instanceId: isUpdate ? previewInstanceId : saved.data.instance?.id, instanceCount, version: saved.data.version, previousVersion: saved.data.previousVersion, fixedRounds: 0, remainingProblems: [] },
    }
  }

  // 旧版只有需求描述（instruction）的确认卡由已移除的生成器处理，现在给出明确说明
  throw new Error(tr('这张卡片来自旧版组件生成，已不再支持，请在对话里让 AI 重新写一次'))
}

/**
 * 执行一个待确认动作。
 * @param {object} params
 * @param {object} params.action  待确认动作（需含 actionId/name）
 * @param {object|null} params.overrides  执行时覆盖参数（如 create_todos 勾选后的 todos）
 * @param {object} params.deps  执行所需能力：currentNote/notes/createNote/deleteNote/updateNote/loadNotes/setSelectedNoteId
 * @returns {Promise<{success:boolean, message:string, error?:string, finalAction:object, resultNoteId?:any, reloadNotes:boolean, reloadTodos:boolean}>}
 */
export const runPendingAction = async ({ action, overrides = null, deps = {} }) => {
  // validate pending
  if (!action?.actionId) {
    return { success: false, error: tr('待确认操作无效'), finalAction: action, message: '', reloadNotes: false, reloadTodos: false }
  }

  // 长文写作等耗时动作：执行期间接收主进程推来的步骤进度，卡片上实时显示
  ensureActionProgressSubscription()
  let task
  try {
    // AI 改笔记前先把编辑器里还没落盘的输入保存下来：修改基于数据库里的最新正文，
    // 载入编辑器时也不会丢掉刚刚输入、尚未自动保存的文字。
    if (NOTE_CONTENT_ACTIONS.has(action.name) || (TODO_REFRESH_ACTIONS.has(action.name) && action.args?.embed_in_note)) {
      try {
        await window.__flushEditorSaves?.()
      } catch (error) {
        return { success: false, error: tr('当前笔记有未保存的修改且保存失败，已暂停 AI 修改：{0}', error.message), finalAction: action, message: '', reloadNotes: false, reloadTodos: false }
      }
    }
    // 每张执行中的卡片都可以停止：画布、组件在渲染层执行，其余（长文写作等）在主进程执行，停止时通知主进程中止
    const runsInMain = !WHITEBOARD_ACTIONS.has(action.name) && !WIDGET_ACTIONS.has(action.name)
    task = createGenerationTask(action.actionId, runsInMain ? { onCancel: () => window.electronAPI?.ai?.cancelPendingAction?.(action.actionId) } : {})
    const result = WHITEBOARD_ACTIONS.has(action.name)
      ? await executeWhiteboardAction(action, overrides, deps, task)
      : WIDGET_ACTIONS.has(action.name)
        ? await executeWidgetAction(action, task)
        : await window.electronAPI?.ai?.executePendingAction?.(action.actionId, overrides, buildFallback(action))
    if (runsInMain && task.signal.aborted) {
      // 主进程已中止；长文写作停止时会把已写完的章节保存下来，结果里带着说明
      return { success: false, cancelled: true, message: result?.error || tr('已停止'), error: result?.error || tr('已停止'), finalAction: action, resultNoteId: result?.result?.note_id ?? null, reloadNotes: Boolean(result?.result?.note_id), reloadTodos: false }
    }
    if (result?.success && action.name === 'update_settings') {
      await applyAISettings(result.result.settingsChanges)
      result.message = result.result.message
    }
    // 步骤进度只在执行期间显示，完成后由结果卡片接管
    useActionSteps.getState().clear(action.actionId)

    const finalAction = result?.action || action
    const success = Boolean(result?.success)
    const message = success
      ? (result?.message || result?.result?.message || tr('操作已完成'))
      : tr('操作失败：{0}', result?.error || tr('未知错误'))

    return {
      success,
      message,
      error: success ? undefined : (result?.error || tr('未知错误')),
      finalAction,
      resultNoteId: success ? pickResultNoteId(finalAction.name, result) : null,
      resultData: success
        ? (result.resultData || (result.result?.undoable ? { undoable: true, actionId: result.result.actionId } : null))
        : null,
      reloadNotes: success && (NOTE_REFRESH_ACTIONS.has(finalAction.name) || (TODO_REFRESH_ACTIONS.has(finalAction.name) && Boolean(finalAction.args?.embed_in_note))),
      reloadTodos: success && TODO_REFRESH_ACTIONS.has(finalAction.name),
    }
  } catch (error) {
    return {
      success: false,
      cancelled: task?.signal.aborted || error?.name === 'AbortError',
      message: task?.signal.aborted ? tr('已停止生成') : tr('操作失败：{0}', error?.message || tr('未知错误')),
      error: error?.message || tr('未知错误'),
      finalAction: action,
      resultData: null,
      reloadNotes: false,
      reloadTodos: false,
    }
  } finally {
    task?.dispose()
    useWidgetActionProgress.getState().clear(action.actionId)
    useActionSteps.getState().clear(action.actionId)
  }
}

export default runPendingAction
