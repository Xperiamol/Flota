import { tr } from '../../utils/tr.ts'
import VaultDialog from './VaultDialog'
import LockIcon from '@mui/icons-material/LockOutlined'
import { vaultPrefix } from '../../utils/noteVault.ts'
import { imageUploadName } from '../../utils/editorImageSource'
import { saveWhiteboardFiles } from '../../utils/whiteboardAI'
import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react'
import {
  Box,
  Badge,
  TextField,
  Typography,
  Paper,
  Button,
  IconButton,
  Tooltip,
  Divider,
  Popover,

  Chip,
  Alert,
  Snackbar,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  useMediaQuery,
  alpha
} from '@mui/material'
import type { AlertColor } from '@mui/material'
import {
  AutoMode as AutoSaveIcon,
  Explore as NavIcon,
  InfoOutlined as RelatedIcon,
  PushPin as PinIcon,
  PushPinOutlined as PinOutlinedIcon,
  AutoAwesome as ToolbarAIIcon,
  WebAsset as WindowIcon,
  Fullscreen as FullscreenIcon,
  FullscreenExit as FullscreenExitIcon,
  GetApp as GetAppIcon,
  CheckCircle as CheckCircleIcon,
  Error as ErrorIcon,
  Close as CloseIcon,
  KeyboardArrowUp as CollapseToolbarIcon,
  KeyboardArrowDown as ExpandToolbarIcon,
  MoreHoriz as MoreIcon,
  SwapVert as ScrollSyncIcon
} from '@mui/icons-material'
import { FlotaNoteIcon as ArticleIcon, FlotaWhiteboardIcon as WhiteboardIcon } from '../common/FlotaIcons'
import { useStore } from '../../store/useStore'
import { usePrefsStore } from '../../store/usePrefsStore'
import { useShallow } from 'zustand/react/shallow'
import { useStandaloneContext } from '../common/StandaloneProvider'
import { dateLocale } from '../../utils/dateLocale'
import { parseTags, formatTags } from '../../utils/tagUtils'
import { countEditorWords } from '../../utils/wordStats'
import { createNoteBase, saveFromBase } from '../../utils/noteBase'
import { notifyError, notifyInfo, notifySuccess, notifyWithAction, reportResult } from '../../utils/notify'
import { createTodo } from '../../api/todoAPI'
import { referenceLink } from '../../utils/todoReferences'
import { countPromotableTasks, promoteTasksInMarkdown } from '../../utils/linkedTasks'
import { AddTaskRounded as PromoteTasksIcon, HubRounded as GraphIcon } from '../common/AppIcons'
import { usePluginViewByNavId } from '../../store/usePluginViews'
import shortcutManager from '../../utils/ShortcutManager'
import TagEditorPopover from '../common/TagEditorPopover'
import useAIAutoAnnotate from '../../hooks/useAIAutoAnnotate'
import MarkdownPreview from './MarkdownPreview'
import { linkScroll } from '../../utils/previewScrollSync.ts'
import RelatedTodos from '../todos/RelatedTodos'
import useTodoReferences from '../../hooks/useTodoReferences'
import { noteTodoReferences } from '../../utils/todoReferences'
import MarkdownToolbar from './MarkdownToolbar'
import NoteTypeConversionDialog from './NoteTypeConversionDialog'
import AIAssistPanel from '../ai/AIAssistPanel'
import NoteInfoSummary from './NoteInfoSummary'
import NoteHistoryDialog from './NoteHistoryDialog'
import { HistoryOutlined } from '@mui/icons-material'
import RelatedContextPanel from './RelatedContextPanel'
import BacklinksPanel from './BacklinksPanel'
import UnlinkedMentionsPanel from './UnlinkedMentionsPanel'
import WikiLinkHoverPreview from './WikiLinkHoverPreview'
import AICommandCenter from '../ai/AICommandCenter'
import FlotaAIIcon from '../common/FlotaAIIcon'
import NoteNavigator from './NoteNavigator'
import { flushEditorSaves } from '../../utils/editorSaveRegistry'
import { useDebouncedSave } from '../../hooks/useDebouncedSave'
import { imageAPI } from '../../api/imageAPI'
import { convertMarkdownToWhiteboard, convertWhiteboardToMarkdown, extractImageUrls } from '../../utils/markdownToWhiteboardConverter'
import { useError } from '../common/ErrorProvider'
import { useTranslation } from '../../utils/i18n'
import { saveQueue } from '../../utils/SaveQueue'
import logger from '../../utils/logger'
import { formatRelativeNoteTime } from '../../utils/noteDateUtils'
import { finalizeMarkdownForStorage } from '../../markdown/index.ts'
import { pickClipboardMarkdown } from '../../utils/clipboardConversion'
import { replaceDataImagesInMarkdown } from '../../utils/dataUrlImage'
import { insertIntoTextarea, placeCursorAfterInsert } from '../../utils/textareaInsert'
import { useRecentNotes } from '../../store/useRecentNotes'
import { exportNoteAs } from '../../utils/noteExport'
import { isImeComposing } from '../../utils/imeUtils'
import { continueList } from '../../utils/continueList'
import NoteShareMenu from '../notes/NoteShareMenu'
import { editorScrollbarSx } from '../../styles/commonStyles'
import SegmentedControl from '../common/SegmentedControl'
import { glassSx, glassSxFor } from '../../styles/materials'
import PanelIconButton from '../common/PanelIconButton'

const WYSIWYGEditor = lazy(() => import('./WYSIWYGEditor'))
const WhiteboardEditor = lazy(() => import('./WhiteboardEditor'))

// 编辑器懒加载占位 — 和编辑器主背景同色，避免白屏闪
const EditorFallback = ({ fullSize = false }) => (
  <Box
    sx={{
      width: fullSize ? '100%' : undefined,
      height: fullSize ? '100%' : undefined,
      flex: fullSize ? undefined : 1,
      bgcolor: 'background.paper',
    }}
  />
)

// 放在组件外：引用稳定，预览才能跳过与它无关的重渲染
const PREVIEW_PANE_SX = {
  flex: 1,
  minHeight: 0,
  maxWidth: '100%',
  width: '100%',
  boxSizing: 'border-box',
}
// 切换编辑 / 预览 / 分屏时，新出现的那一栏短暂淡入（关键帧见 styles/motion.js）
const paneEnterSx = {
  animation: 'flota-fade-in 140ms ease backwards',
  '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
}
const SCROLL_SYNC_KEY = 'flota.splitScrollSync'

const NoteEditor = ({ onCollapseSidebar }: { onCollapseSidebar?: () => void }) => {
  // 检测是否在独立窗口模式下运行
  let standaloneContext = null
  let isStandaloneMode = false
  try {
    standaloneContext = useStandaloneContext()
    isStandaloneMode = true
  } catch (error) {
    // 不在独立窗口模式下，使用主应用store
    isStandaloneMode = false
  }
  const isMinibarMode = Boolean(standaloneContext?.minibarMode)

  // 根据运行环境选择状态管理
  const mainStore = useStore(useShallow((state) => ({
    selectedNoteId: state.selectedNoteId,
    notes: state.notes,
    updateNote: state.updateNote,
    togglePinNote: state.togglePinNote,
    editorMode: state.editorMode,
    currentView: state.currentView,
    setSelectedNoteId: state.setSelectedNoteId,
    createNote: state.createNote,
    setSearchQuery: state.setSearchQuery,
    setCurrentView: state.setCurrentView,
    renameWikiLinks: state.renameWikiLinks,
    aiCommandCenterEnabled: state.aiCommandCenterEnabled,
    aiCommandCenterOpen: state.aiCommandCenterOpen,
    setAiCommandCenterEnabled: state.setAiCommandCenterEnabled,
    setAiCommandCenterOpen: state.setAiCommandCenterOpen,
    aiDispatchCommand: state.aiDispatchCommand,
    noteNavigatorOpen: state.noteNavigatorOpen,
    setNoteNavigatorOpen: state.setNoteNavigatorOpen,
    initializeSettings: state.initializeSettings,
  })))
  const store = standaloneContext || mainStore
  const {
    aiCommandCenterEnabled,
    aiCommandCenterOpen,
    setAiCommandCenterEnabled,
    setAiCommandCenterOpen,
    aiDispatchCommand,
    noteNavigatorOpen,
    setNoteNavigatorOpen,
    initializeSettings: initializeMainSettings,
  } = mainStore

  const { t } = useTranslation()
  const { showError } = useError()

  const {
    selectedNoteId,
    notes,
    updateNote,
    togglePinNote,
    editorMode,
    currentView
  } = store

  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [tags, setTags] = useState('')
  const [noteType, setNoteType] = useState('markdown') // 'markdown' or 'whiteboard'
  const [isAutoSaving, setIsAutoSaving] = useState(false)
  const [lastSaved, setLastSaved] = useState(null)
  const [showSaveSuccess, setShowSaveSuccess] = useState(false)
  const [showSaveError, setShowSaveError] = useState(false)
  const [saveErrorMessage, setSaveErrorMessage] = useState('')
  const [hasUnsavedChanges, setHasUnsavedChangesState] = useState(false)
  // 切换笔记时靠这个 ref 判断旧笔记要不要先保存，必须与 state 同步写入：
  // 编辑器在切换瞬间才冲刷最后一段输入，等 effect 再同步就晚了，旧笔记会被当成"没有改动"
  const hasUnsavedChangesRef = useRef(false)
  const setHasUnsavedChanges = useCallback((value) => {
    hasUnsavedChangesRef.current = value
    setHasUnsavedChangesState(value)
  }, [])
  const [viewMode, setViewMode] = useState('edit') // 'edit', 'preview', 'split'
  const [conversionDialogOpen, setConversionDialogOpen] = useState(false)
  const [pendingNoteType, setPendingNoteType] = useState(null)
  const [whiteboardGetContentFunc, setWhiteboardGetContentFunc] = useState(null)
  const [whiteboardExportFunc, setWhiteboardExportFunc] = useState(null)
  const [wikiLinkError, setWikiLinkError] = useState('') // wiki 链接错误提示
  const [isOpenInStandaloneWindow, setIsOpenInStandaloneWindow] = useState(false) // 是否在独立窗口中打开
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [userToolbarCollapsed, setUserToolbarCollapsed] = useState(false) // 用户主动折叠工具栏（会话级，不持久化）
  const [fullscreenToolbarExpanded, setFullscreenToolbarExpanded] = useState(false)
  const [minibarToolbarExpanded, setMinibarToolbarExpanded] = useState(false)
  const [standaloneAICommandCenterOpen, setStandaloneAICommandCenterOpen] = useState(false)

  const handleOpenAIFromSelection = useCallback((prompt, options = {}) => {
    if (!prompt?.trim()) return
    if (isStandaloneMode) {
      setStandaloneAICommandCenterOpen(true)
    } else {
      setAiCommandCenterEnabled(true)
      setAiCommandCenterOpen(true)
    }
    aiDispatchCommand(prompt, options)
  }, [aiDispatchCommand, isStandaloneMode, setAiCommandCenterEnabled, setAiCommandCenterOpen])
  const [standaloneNoteNavigatorOpen, setStandaloneNoteNavigatorOpen] = useState(false)
  const [relatedAnchorEl, setRelatedAnchorEl] = useState(null)
  const [tagAnchorEl, setTagAnchorEl] = useState(null)
  // 由 useAIAutoAnnotate 推送的「AI 建议标签」按 noteId 缓存，点击采纳后从列表里移除
  const [aiTagSuggestions, setAiTagSuggestions] = useState({})
  // AI 建议标题（不再静默覆盖，改为建议条供用户采纳）：noteId -> title
  const [aiTitleSuggestion, setAiTitleSuggestion] = useState({})
  // AI 自动整理状态：noteId -> { loading, error }
  const [aiAnnotateState, setAiAnnotateState] = useState({})
  const editorContainerRef = useRef(null)
  const contentRef = useRef(null)
  const titleRef = useRef(null)
  const tagButtonRef = useRef(null)
  const typeSwitchRef = useRef(null)
  const wysiwygEditorRef = useRef(null)
  // 顶部工具栏自适应：窗口窄时把右侧操作图标收纳进“更多”菜单
  const toolbarPaperRef = useRef(null)
  const moreButtonRef = useRef(null)
  const [actionVisibleCount, setActionVisibleCount] = useState(99)
  const [actionMenuAnchor, setActionMenuAnchor] = useState(null)
  // WYSIWYG editor 实例存到 state，避免 ref 在首次渲染时为 null 导致工具栏拿不到
  const [wysiwygEditor, setWysiwygEditor] = useState(null)
  const [blockSelectActive, setBlockSelectActive] = useState(false)
  // 导出菜单锚点 + 导出中状态
  const [exportMenuAnchor, setExportMenuAnchor] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [exportNotice, setExportNotice] = useState<{ open: boolean; severity: AlertColor; message: string }>({ open: false, severity: 'success', message: '' })

  const currentNote = notes.find(note => note.id === selectedNoteId)
  const todoRecords = useTodoReferences()
  const todoReferences = useMemo(() => noteTodoReferences(
    currentNote ? { ...currentNote, content } : null, todoRecords.todos, notes
  ), [currentNote, content, todoRecords.todos, notes])
  const compactToolbar = useMediaQuery('(max-width: 1180px)')
  const resolvedAICommandCenterOpen = isStandaloneMode
    ? standaloneAICommandCenterOpen
    : aiCommandCenterOpen
  const resolvedNoteNavigatorOpen = isStandaloneMode
    ? standaloneNoteNavigatorOpen
    : noteNavigatorOpen
  const persistedNoteType = currentNote?.note_type || 'markdown'
  const selectedNoteIdRef = useRef(selectedNoteId)
  const prevNoteIdRef = useRef(null)
  const prevStateRef = useRef<{ title: string; content: string; tags: string; noteType?: string }>({ title: '', content: '', tags: '', noteType: 'markdown' })

  // 切换笔记时按设置自动 AI 生成空标题/标签「建议」（不再静默覆盖标题）
  useAIAutoAnnotate({
    selectedNoteId,
    notes,
    onSuggestTitle: (noteId, suggestedTitle) => {
      setAiTitleSuggestion((prev) => ({ ...prev, [String(noteId)]: suggestedTitle }))
    },
    onSuggestTags: (noteId, suggestions) => {
      setAiTagSuggestions((prev) => {
        const next = { ...prev }
        next[String(noteId)] = suggestions
        return next
      })
    },
    onStateChange: (noteId, state) => {
      setAiAnnotateState((prev) => ({ ...prev, [String(noteId)]: state }))
    }
  })

  useEffect(() => {
    if (isStandaloneMode) {
      initializeMainSettings?.()
    }
    if (!isStandaloneMode || !window.electronAPI?.settings?.onSettingChanged) return undefined
    const unsubscribe = window.electronAPI.settings.onSettingChanged((data) => {
      if (data?.key === 'userAvatar' || data?.key === 'userName') {
        initializeMainSettings?.()
      }
    })
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [initializeMainSettings, isStandaloneMode])

  const getSavedAtFromUpdateResult = (result) => {
    if (result?.data?.updated_at) return result.data.updated_at
    if (result?.data?.created_at) return result.data.created_at
    return null
  }

  const ensureUpdateSucceeded = (result) => {
    if (!result?.success) {
      throw new Error(result?.error || tr('保存失败，请重试'))
    }
    return result
  }

  // 当前正文是从库里哪一版改起的，每次载入换一个新对象：后台保存拿着旧对象，不会被新一轮编辑影响
  const noteBaseRef = useRef(null)
  const reportConflictCopy = (result) => {
    if (result?.conflictCopy) notifyInfo(tr('这篇笔记在别处也改过，那一份另存为「{0}」', result.conflictCopy.title))
    return result
  }

  // 切换笔记 / 关闭编辑器时的后台保存：编辑缓冲区马上会被新笔记替换，
  // 所以失败时必须告诉用户，并提供用同一份内容重试的入口，否则修改会无声丢失。
  const saveInBackground = (noteId: any, payload: any, reason: string, clearDraft?: () => any) => {
    const base = noteBaseRef.current
    const run = (retry = false) => saveQueue.add(noteId, async () => {
      // 重试的是当时的旧内容：之后又存过新版本的话，旧内容只进副本，不能倒盖回去
      reportConflictCopy(ensureUpdateSucceeded(await saveFromBase(base, noteId, payload, updateNote, { keepMineAsCopy: retry })))
      await clearDraft?.()
    })
      .catch((error) => {
        console.error(`[NoteEditor] ${reason}保存失败:`, error)
        const title = payload.title || useStore.getState().notes.find((note) => String(note.id) === String(noteId))?.title || tr('上一篇笔记')
        notifyWithAction(tr('「{0}」的修改没保存上：{1}', title, error?.message || tr('未知原因')), { label: tr('重试'), onClick: () => run(true) }, 'error')
      })
    run()
  }

  const createSavePayload = (state) => ({
    title: (state.title || '').trim(),
    content: (state.noteType || 'markdown') === 'markdown'
      ? finalizeMarkdownForStorage(state.content || '')
      : (state.content || ''),
    tags: formatTags(parseTags(state.tags || '')),
    note_type: state.noteType || 'markdown'
  })

  const refreshActiveWysiwygSnapshot = () => {
    if (prevStateRef.current.noteType !== 'markdown' || editorMode !== 'wysiwyg') return
    if (!wysiwygEditorRef.current?.isEdited?.()) return
    const latestMarkdown = wysiwygEditorRef.current?.getMarkdown?.()
    if (typeof latestMarkdown === 'string') {
      prevStateRef.current.content = latestMarkdown
    }
  }

  // 保存函数（稳定引用，带重试机制和队列管理）
  const performSave = async (retries = 3) => {
    const noteId = selectedNoteId
    if (!noteId) return
    // 防抖计时器里可能是切换前的旧闭包：此时 prevStateRef 和编辑器里已经是新笔记的内容，
    // 写回旧 id 会把旧笔记整篇替换掉。旧笔记的未保存内容由切换笔记时的保存负责。
    if (String(selectedNoteIdRef.current) !== String(noteId)) return

    refreshActiveWysiwygSnapshot()
    const stateToSave = createSavePayload({ ...prevStateRef.current })
    if (stateToSave.note_type === 'whiteboard') delete stateToSave.content
    const base = noteBaseRef.current

    // 使用保存队列避免并发冲突
    return saveQueue.add(noteId, async () => {
      setIsAutoSaving(true)

      for (let attempt = 0; attempt < retries; attempt++) {
        try {
          const result = reportConflictCopy(ensureUpdateSucceeded(await saveFromBase(base, noteId, stateToSave, updateNote)))
          const persistedSavedAt = getSavedAtFromUpdateResult(result)
          setLastSaved(persistedSavedAt || currentNote?.updated_at || currentNote?.created_at || null)
          // 保存请求发出后用户可能继续输入。只有当前内容仍与本次快照一致时，
          // 才能标记为已保存，避免旧请求覆盖“仍有未保存修改”的状态。
          const latestState = createSavePayload({ ...prevStateRef.current })
          const savedLatestState = latestState.title === stateToSave.title
            && (stateToSave.note_type === 'whiteboard' || latestState.content === stateToSave.content)
            && latestState.tags === stateToSave.tags
            && latestState.note_type === stateToSave.note_type
          if (selectedNoteIdRef.current === noteId && savedLatestState) {
            setHasUnsavedChanges(false)
            hasUnsavedChangesRef.current = false
          }
          setShowSaveError(false)
          logger.log('[NoteEditor] 自动保存成功')
          setIsAutoSaving(false)
          return // 保存成功，退出
        } catch (error) {
          console.error(`[NoteEditor] 自动保存失败 (尝试 ${attempt + 1}/${retries}):`, error)

          if (attempt === retries - 1) {
            // 最后一次尝试失败
            setShowSaveError(true)
            setSaveErrorMessage(error.message || tr('保存失败，请重试'))
            console.error('[NoteEditor] 保存失败，已达最大重试次数')
            showError(error, tr('自动保存失败，请稍后重试'))
            setIsAutoSaving(false)
            throw error; // 抛出错误让队列知道保存失败
          } else {
            // 等待一段时间后重试
            await new Promise(resolve => setTimeout(resolve, 1000))
          }
        }
      }
    });
  }

  // 停止输入 1.5 秒保存；连续输入最多等待 5 秒。
  const { debouncedSave, saveNow, cancelSave } = useDebouncedSave(performSave, 1500, 5000, () => {
    const updates = createSavePayload({ ...prevStateRef.current })
    if (updates.note_type === 'whiteboard') delete updates.content
    return { noteId: selectedNoteIdRef.current, updates }
  })

  useEffect(() => {
    selectedNoteIdRef.current = selectedNoteId
    if (selectedNoteId && !isStandaloneMode) {
      useRecentNotes.getState().visit(selectedNoteId)
    }
  }, [selectedNoteId, isStandaloneMode])

  // 跟踪当前笔记的滚动百分比，喂给侧边栏胶囊条
  useEffect(() => {
    if (isStandaloneMode || !selectedNoteId) return
    // 白板没有"阅读进度"
    if (noteType === 'whiteboard') return
    const root = editorContainerRef.current
    if (!root) return

    let scrollEl = null
    let raf = 0
    let pollTimer: ReturnType<typeof setTimeout> | number = 0
    let detached = false

    const findScrollEl = () => {
      // 优先用显式标记的滚动容器（WYSIWYG / Preview 都已挂 data-flota-scroll-source）
      const flagged = root.querySelector('[data-flota-scroll-source]')
      if (flagged && flagged.scrollHeight > flagged.clientHeight) return flagged
      // 源码模式：textarea 自身可滚
      const ta = root.querySelector('textarea')
      if (ta && ta.scrollHeight > ta.clientHeight) return ta
      // 兜底：从 .ProseMirror 向上找最近的可滚动祖先
      const pm = root.querySelector('.ProseMirror')
      if (pm) {
        let cur = pm
        while (cur && cur !== root.parentElement) {
          if (cur.scrollHeight > cur.clientHeight) return cur
          cur = cur.parentElement
        }
      }
      return null
    }

    const update = () => {
      if (!scrollEl) return
      const max = scrollEl.scrollHeight - scrollEl.clientHeight
      if (max <= 0) return
      const percent = scrollEl.scrollTop / max
      useRecentNotes.getState().setScrollPercent(selectedNoteId, percent)
    }

    const onScroll = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(update)
    }

    const attach = () => {
      if (detached) return
      const found = findScrollEl()
      if (!found) {
        pollTimer = setTimeout(attach, 200)
        return
      }
      scrollEl = found
      scrollEl.addEventListener('scroll', onScroll, { passive: true })
      // 不在 attach 时立即 update：避免 scrollTop=0 把 store 已恢复的非零值覆盖。
      // 真正的 scroll 事件（含 restore 时手动赋 scrollTop）会触发 update。
    }
    attach()

    return () => {
      detached = true
      cancelAnimationFrame(raf)
      clearTimeout(pollTimer)
      if (scrollEl) {
        scrollEl.removeEventListener('scroll', onScroll)
      }
    }
  }, [selectedNoteId, isStandaloneMode, noteType])

  // 切回笔记时恢复滚动位置：等内容渲染好后，把存的 percent 还原到滚动容器
  useEffect(() => {
    if (isStandaloneMode || !selectedNoteId) return
    const root = editorContainerRef.current
    if (!root) return
    const saved = useRecentNotes.getState().recents.find((r) => r.id === selectedNoteId)
    if (!saved || saved.scrollPercent <= 0) return

    let cancelled = false
    let attempts = 0
    const tryRestore = () => {
      if (cancelled || attempts++ > 30) return
      let scrollEl = null
      const flagged = root.querySelector('[data-flota-scroll-source]')
      if (flagged && flagged.scrollHeight > flagged.clientHeight) scrollEl = flagged
      if (!scrollEl) {
        const ta = root.querySelector('textarea')
        if (ta && ta.scrollHeight > ta.clientHeight) scrollEl = ta
      }
      if (!scrollEl) {
        const pm = root.querySelector('.ProseMirror')
        if (pm) {
          let cur = pm
          while (cur && cur !== root.parentElement) {
            if (cur.scrollHeight > cur.clientHeight) { scrollEl = cur; break }
            cur = cur.parentElement
          }
        }
      }
      if (!scrollEl) {
        setTimeout(tryRestore, 80)
        return
      }
      const max = scrollEl.scrollHeight - scrollEl.clientHeight
      scrollEl.scrollTop = max * saved.scrollPercent
    }
    // 等首帧 + 内容挂载
    const t = setTimeout(tryRestore, 60)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [selectedNoteId, isStandaloneMode, noteType])

  // 第一步：在切换笔记前保存旧笔记
  useEffect(() => {
    // 只在 selectedNoteId 真正变化时才执行
    if (prevNoteIdRef.current !== null && prevNoteIdRef.current !== selectedNoteId) {
      // 检查是否有未保存的更改
      if (hasUnsavedChangesRef.current) {
        const oldNoteId = prevNoteIdRef.current
        const stateToSave = createSavePayload({ ...prevStateRef.current })
        if (stateToSave.note_type === 'whiteboard') delete stateToSave.content

        // 先取消当前的防抖保存
        const clearDraft = cancelSave()

        // 使用保存队列立即保存，确保按顺序执行
        saveInBackground(oldNoteId, stateToSave, tr('切换笔记时'), clearDraft)
      }
    }

    // 更新 prevNoteIdRef
    prevNoteIdRef.current = selectedNoteId
  }, [selectedNoteId, updateNote, cancelSave])

  // 监听视图切换，从笔记视图切换出去时触发保存
  const prevViewRef = useRef(currentView)
  useEffect(() => {
    const prevView = prevViewRef.current

    // 如果从笔记视图切换到其他视图，且有选中的笔记且有未保存的更改，立即保存
    if (prevView === 'notes' && currentView !== 'notes' && selectedNoteId && hasUnsavedChangesRef.current) {
      logger.log('[NoteEditor] 切换视图前保存笔记，从', prevView, '切换到', currentView)
      const clearDraft = cancelSave()
      const noteId = selectedNoteId
      refreshActiveWysiwygSnapshot()
      const stateToSave = createSavePayload({ ...prevStateRef.current })
      if (stateToSave.note_type === 'whiteboard') delete stateToSave.content
      saveInBackground(noteId, stateToSave, tr('切换视图时'), clearDraft)
    }

    // 更新前一个视图
    prevViewRef.current = currentView
  }, [currentView, selectedNoteId, updateNote, cancelSave])

  // 检查笔记是否在独立窗口中打开（仅主窗口，事件驱动）
  useEffect(() => {
    if (isStandaloneMode || !selectedNoteId) {
      setIsOpenInStandaloneWindow(false)
      return
    }

    // 初始检查一次当前状态
    const checkWindowStatus = async () => {
      try {
        const result = await window.electronAPI?.isNoteOpenInWindow?.(selectedNoteId)
        if (result?.success) {
          setIsOpenInStandaloneWindow(result.isOpen)
        }
      } catch (error) {
        console.error('检查独立窗口状态失败:', error)
        showError(error, tr('检查窗口状态失败'))
      }
    }
    checkWindowStatus()

    // 通过 IPC 事件驱动更新，替代 2 秒轮询
    const unsubCreated = window.electronAPI?.window?.onWindowCreated?.((data) => {
      if (data?.noteId == selectedNoteId) {
        setIsOpenInStandaloneWindow(true)
      }
    })
    const unsubClosed = window.electronAPI?.window?.onWindowClosed?.((data) => {
      if (data?.noteId == selectedNoteId) {
        setIsOpenInStandaloneWindow(false)
      }
    })

    return () => {
      unsubCreated?.()
      unsubClosed?.()
    }
  }, [selectedNoteId, isStandaloneMode])

  // 第二步：加载新笔记的数据
  // 重要：只在 selectedNoteId 变化时加载新内容，避免同步更新时覆盖用户正在编辑的内容
  useEffect(() => {
    if (currentNote) {
      const newTitle = currentNote.title || ''
      const newContent = currentNote.content || ''
      // 处理 tags：可能是数组或逗号分隔的字符串
      const newTags = Array.isArray(currentNote.tags)
        ? currentNote.tags.join(', ')
        : (currentNote.tags || '')
      const newNoteType = currentNote.note_type || 'markdown'

      setTitle(newTitle)
      setContent(newContent)
      setTags(newTags)
      setNoteType(newNoteType)
      setLastSaved(currentNote.updated_at)
      setHasUnsavedChanges(false)
      setShowSaveError(false)

      noteBaseRef.current = createNoteBase(currentNote)
      // 保存新笔记的状态到 ref
      prevStateRef.current = {
        title: newTitle,
        content: newContent,
        tags: newTags,
        noteType: newNoteType
      }

      // 如果是新创建的笔记（内容为空），自动聚焦到内容输入框
      const noteTitle = String(currentNote.title || '').trim()
      const isNewNote = !currentNote.content && 
        (!noteTitle || noteTitle === '无标题' || noteTitle === 'Untitled' || noteTitle === '新笔记')
      if (isNewNote) {
        setTimeout(() => {
          if (contentRef.current) {
            const textarea = contentRef.current.querySelector('textarea')
            if (textarea) {
              textarea.focus()
            }
          }
        }, 100)
      }
    } else {
      setTitle('')
      setContent('')
      setTags('')
      setLastSaved(null)
      setHasUnsavedChanges(false)
      noteBaseRef.current = null
      prevStateRef.current = { title: '', content: '', tags: '' }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNoteId]) // 只依赖 selectedNoteId，不依赖 currentNote，防止同步更新覆盖编辑中的内容

  // 把数据库里的最新版本装进编辑器（AI 改写、云同步下载后用）
  const applyFreshNoteSnapshot = useCallback((freshNote) => {
    cancelSave()
    const nextTitle = freshNote.title || ''
    const nextContent = freshNote.content || ''
    const nextTags = Array.isArray(freshNote.tags) ? freshNote.tags.join(', ') : (freshNote.tags || '')
    const nextNoteType = freshNote.note_type || 'markdown'
    setTitle(nextTitle)
    setContent(nextContent)
    setTags(nextTags)
    setNoteType(nextNoteType)
    setLastSaved(freshNote.updated_at || freshNote.created_at || null)
    setHasUnsavedChanges(false)
    hasUnsavedChangesRef.current = false
    setShowSaveError(false)
    noteBaseRef.current = createNoteBase(freshNote)
    prevStateRef.current = {
      title: nextTitle,
      content: nextContent,
      tags: nextTags,
      noteType: nextNoteType
    }
  }, [cancelSave, setHasUnsavedChanges])

  // AI 在主进程直接写入数据库。列表刷新后只对明确被 AI 修改的当前笔记应用新快照，
  // 避免依赖 currentNote 的普通同步更新覆盖用户正在输入的内容。
  useEffect(() => {
    const handleAINoteUpdate = (event) => {
      const noteIds = Array.isArray(event.detail?.noteIds) ? event.detail.noteIds.map(String) : []
      const activeId = selectedNoteIdRef.current
      if (activeId == null) return

      const freshNote = useStore.getState().notes.find((note) => String(note.id) === String(activeId))
      if (!freshNote || (!noteIds.includes(String(activeId)) && !noteIds.includes(String(freshNote.sync_id)))) return
      // AI 写完时用户还在打字：手上的内容留着，保存时 AI 那一版会另存成副本，两份都在
      wysiwygEditorRef.current?.flushInput?.()
      if (hasUnsavedChangesRef.current) return
      applyFreshNoteSnapshot(freshNote)
    }
    window.addEventListener('ai-notes-updated', handleAINoteUpdate)
    return () => window.removeEventListener('ai-notes-updated', handleAINoteUpdate)
  }, [applyFreshNoteSnapshot])

  // 云同步下载了当前打开的笔记：编辑器里没有未保存的修改时换成新版本。
  // 以前编辑器一直停在旧内容，接着打字就把旧内容连同新输入一起存回去，下一轮同步再把另一台设备的修改盖掉。
  // 有未保存修改时保留本地编辑（两端都改了，交给同步冲突处理）。
  const storeContent = currentNote?.content
  const storeTitle = currentNote?.title
  const storeNoteType = currentNote?.note_type
  useEffect(() => {
    if (!currentNote || hasUnsavedChangesRef.current) return
    wysiwygEditorRef.current?.flushInput?.()
    if (hasUnsavedChangesRef.current) return
    if (String(currentNote.id) !== String(selectedNoteIdRef.current)) return
    const local = prevStateRef.current
    // 画布由 WhiteboardEditor 自己管理内容
    if ((local.noteType || 'markdown') !== 'markdown' || (storeNoteType || 'markdown') !== 'markdown') return
    const freshContent = storeContent || ''
    const freshTitle = storeTitle || ''
    const localContent = finalizeMarkdownForStorage(local.content || '')
    if (freshContent === localContent && freshTitle === (local.title || '').trim()) {
      if (noteBaseRef.current) Object.assign(noteBaseRef.current, { title: freshTitle.trim(), content: freshContent })
      return
    }
    applyFreshNoteSnapshot(currentNote)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeContent, storeTitle, storeNoteType, applyFreshNoteSnapshot])

  // 初始化快捷键管理器和注册监听器
  useEffect(() => {
    const initializeShortcuts = async () => {
      logger.log('初始化快捷键管理器...')
      await shortcutManager.initialize()

      // 只注册保存快捷键，其他快捷键使用编辑器原生实现
      const handlers = {
        save: handleManualSave
      }

      shortcutManager.registerListener(document, handlers)
      logger.log('编辑器快捷键监听器已注册')
    }

    initializeShortcuts()

    // 清理函数：组件卸载时保存未保存的内容
    return () => {
      shortcutManager.unregisterListener(document)

      // 组件卸载时立即保存（使用 ref 拿到最新值，避免闭包过期）
      const noteId = selectedNoteIdRef.current
      if (hasUnsavedChangesRef.current && noteId) {
        const latestMarkdown = wysiwygEditorRef.current?.isEdited?.() ? wysiwygEditorRef.current.getMarkdown() : null
        if (typeof latestMarkdown === 'string' && prevStateRef.current.noteType === 'markdown') {
          prevStateRef.current.content = latestMarkdown
        }
        const payload = createSavePayload(prevStateRef.current)
        if (payload.note_type === 'whiteboard') delete payload.content
        saveInBackground(noteId, payload, tr('关闭编辑器时'))
      }
    }
  }, [])

  // 双链改名：用户改 title 时，将旧 title 缓存下来，触发延后的全库 link 重写
  const renameOriginRef = useRef(null) // { id, oldTitle }
  const renameTimerRef = useRef<ReturnType<typeof setTimeout> | 0>(0)
  // 卸载时清理 renameTimer，避免卸载后再触发 setState/异步
  useEffect(() => () => {
    if (renameTimerRef.current) {
      clearTimeout(renameTimerRef.current)
      renameTimerRef.current = 0
    }
  }, [])
  const handleTitleChange = (e) => {
    const newValue = e.target.value
    // 第一次改动时记录"改名前"的 title
    if (!renameOriginRef.current && currentNote?.id && (currentNote.title || '') !== newValue) {
      renameOriginRef.current = { id: currentNote.id, oldTitle: currentNote.title || '' }
    }
    setTitle(newValue)
    setHasUnsavedChanges(true)
    prevStateRef.current.title = newValue
    debouncedSave()

    // 1.5s 内停止输入后，触发一次同步重写
    if (renameTimerRef.current) clearTimeout(renameTimerRef.current)
    renameTimerRef.current = setTimeout(async () => {
      const origin = renameOriginRef.current
      renameOriginRef.current = null
      if (!origin || !origin.oldTitle || !origin.id) return
      // 用 origin.id 取当前最新 title（防止用户已切到别的笔记后误把别人的 title 当成新名字）
      const sourceNote = store.notes.find((n) => n.id === origin.id)
      const final = String(sourceNote?.title || '').trim()
      if (!final || final === origin.oldTitle) return
      try {
        // 先把当前笔记的 title 落库（避免 rename 用旧 title 找不到自己）
        await saveNow?.()
      } catch {}
      try {
        const r = await store.renameWikiLinks?.(origin.oldTitle, final)
        if (r?.affected) {
          logger.log(`[NoteEditor] 同步更新双链：${origin.oldTitle} → ${final}，影响 ${r.affected} 篇`)
        }
      } catch (err) {
        console.warn('[NoteEditor] 双链同步失败:', err)
      }
    }, 1500)
  }

  const handleContentChange = (e) => {
    const newValue = e.target.value
    setContent(newValue)
    setHasUnsavedChanges(true)
    // 同时更新 ref，避免额外的 useEffect
    prevStateRef.current.content = newValue
    // 触发防抖保存
    debouncedSave()
  }



  // 知识图谱插件启用时，可以从笔记直接跳到图谱里看它周围的内容
  const graphView = usePluginViewByNavId('graph')
  const openInGraph = () => {
    setActionMenuAnchor(null)
    useStore.setState({ graphFocusRequest: { noteId: selectedNoteId, at: Date.now() } })
    useStore.getState().setCurrentView('graph')
  }

  // 笔记里还没关联的未完成任务，一次都加入待办（之后两边同步）
  const handlePromoteAllTasks = async () => {
    setActionMenuAnchor(null)
    try {
      let created = 0
      if (editorMode === 'wysiwyg' && wysiwygEditorRef.current?.promoteAllTasks) {
        if (!wysiwygEditorRef.current.countPromotableTasks()) { notifyInfo(tr('这篇笔记里没有可以加入待办的任务')); return }
        created = await wysiwygEditorRef.current.promoteAllTasks()
      } else {
        if (!countPromotableTasks(content)) { notifyInfo(tr('这篇笔记里没有可以加入待办的任务')); return }
        const source = useStore.getState().notes.find((note) => String(note.id) === String(selectedNoteId))
        const result = await promoteTasksInMarkdown(content, (text) => createTodo({
          content: text.slice(0, 200),
          description: source ? referenceLink('note', source) : '',
        }))
        created = result.created
        if (created) {
          setContent(result.markdown)
          setHasUnsavedChanges(true)
          prevStateRef.current.content = result.markdown
          debouncedSave()
        }
      }
      if (created) notifySuccess(tr('已把 {0} 条任务加入待办，勾选和改名会两边同步', created))
    } catch (error) {
      notifyError(tr('加入待办失败：{0}', error?.message || tr('未知原因')))
    }
  }

  const handleManualSave = async () => {
    if (!selectedNoteId) return

    try {
      await saveNow()
      await flushEditorSaves()
      setShowSaveError(false)
      setShowSaveSuccess(true)
    } catch (error) {
      console.error('保存失败:', error)
      showError(error, tr('保存失败'))
      setShowSaveError(true)
      setSaveErrorMessage(error.message || tr('保存失败'))
    }
  }

  const handleTogglePin = async () => {
    if (selectedNoteId) {
      reportResult(await togglePinNote(selectedNoteId), tr('切换置顶'))
    }
  }

  const handleExportNote = async (format) => {
    setExportMenuAnchor(null)
    if (!selectedNoteId || exporting) return
    try {
      // 导出前先把未保存内容落库，确保导出的是最新内容
      try { await saveNow?.() } catch {}
      setExporting(true)
      const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
      const result = await exportNoteAs(format, {
        title: (title || '').trim() || tr('未命名笔记'),
        content,
        tags,
        theme,
      })
      if (result?.canceled) return
      if (result?.success) {
        setExportNotice({
          open: true,
          severity: result.warning ? 'warning' : 'success',
          message: result.warning ? tr('已导出到 {0}；{1}', result.filePath, result.warning) : tr('已导出到 {0}', result.filePath),
        })
      } else {
        setExportNotice({ open: true, severity: 'error', message: result?.error || tr('导出失败') })
      }
    } catch (error) {
      setExportNotice({ open: true, severity: 'error', message: error?.message || tr('导出失败') })
    } finally {
      setExporting(false)
    }
  }

  const handleToggleRelatedContext = (event) => {
    // 必须把 currentTarget 取到本地常量；setState updater 在并发模式下可能被多次调用，
    // 而 SyntheticEvent 在事件回调结束后会被回收，直接 event.currentTarget 会变 undefined。
    const target = event?.currentTarget || null
    setRelatedAnchorEl((prev) => {
      if (prev) return null
      return target
    })
  }

  const handleCloseRelatedContext = () => {
    setRelatedAnchorEl(null)
  }

  // 跳转到笔记后定位到指定章节（按标题文本匹配，大小写不敏感）
  const scrollSectionTokenRef = useRef(0)
  useEffect(() => () => {
    // 卸载时让正在跑的 rAF tick 主动退出
    scrollSectionTokenRef.current += 1
  }, [])
  const scheduleScrollToSection = (section) => {
    if (!section) return
    const wantSlug = String(section).toLowerCase().trim()
    const start = Date.now()
    // 用一个递增的 token 取消上一次的 rAF 循环（连续点不同 section 时只保留最新）
    scrollSectionTokenRef.current += 1
    const myToken = scrollSectionTokenRef.current
    const tick = () => {
      if (myToken !== scrollSectionTokenRef.current) return // 已被取消
      const root =
        editorContainerRef.current?.querySelector('.markdown-preview, .ProseMirror, [contenteditable]') ||
        document.querySelector('.markdown-preview, .ProseMirror')
      if (root) {
        const headings = root.querySelectorAll('h1, h2, h3, h4, h5, h6')
        for (const h of headings) {
          const txt = (h.textContent || '').toLowerCase().trim()
          if (txt === wantSlug || txt.includes(wantSlug)) {
            try { h.scrollIntoView({ behavior: 'smooth', block: 'start' }) } catch { h.scrollIntoView() }
            try {
              h.classList.add('wiki-section-flash')
              setTimeout(() => h.classList.remove('wiki-section-flash'), 1500)
            } catch {}
            return
          }
        }
      }
      // 笔记尚未渲染完成；最多重试 1.5s
      if (Date.now() - start < 1500) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  // 处理 wiki 链接点击
  const handleWikiLinkClick = async (wikiTarget, section) => {
    if (!wikiTarget) return

    // 根据笔记标题查找所有匹配的笔记
    const matchingNotes = notes.filter(note =>
      note.title && note.title.toLowerCase() === wikiTarget.toLowerCase()
    )

    // 命中：跳转（多个时取最近修改）
    if (matchingNotes.length > 0) {
      const targetNote = matchingNotes.length === 1
        ? matchingNotes[0]
        : matchingNotes.reduce((latest, current) => {
          const latestTime = new Date(latest.updated_at || latest.created_at || 0)
          const currentTime = new Date(current.updated_at || current.created_at || 0)
          return currentTime > latestTime ? current : latest
        })
      store.setSelectedNoteId(targetNote.id)
      if (section) scheduleScrollToSection(section)
      return
    }

    // 未命中：用该 title 创建新笔记并跳转
    try {
      const result = await store.createNote({
        title: wikiTarget,
        content: '',
        tags: [],
        note_type: 'markdown'
      })
      if (!result?.success) {
        console.warn(`Failed to auto-create wiki target note: ${wikiTarget}`, result?.error)
        setWikiLinkError(t('common.wikiLinkNotFound', { noteTitle: wikiTarget }))
      } else if (section) {
        scheduleScrollToSection(section)
      }
      // createNote 内部已 setSelectedNoteId
    } catch (e) {
      console.error('Auto-create wiki target note failed:', e)
      setWikiLinkError(t('common.wikiLinkNotFound', { noteTitle: wikiTarget }))
    }
  }

  // 处理标签点击
  const handleTagClick = (tag) => {
    // 设置搜索查询来过滤显示该标签的笔记
    store.setSearchQuery(`tag:${tag}`)
  }

  // 给预览的回调保持同一个引用（内部总是调最新的实现），否则每次击键预览都要重渲染
  const previewHandlersRef = useRef<{ wiki?: (...args: any[]) => any; tag?: (tag: any) => any }>({})
  previewHandlersRef.current = { wiki: handleWikiLinkClick, tag: handleTagClick }
  const handlePreviewWikiLink = useCallback((...args: any[]) => previewHandlersRef.current.wiki(...args), [])
  const handlePreviewTag = useCallback((tag) => previewHandlersRef.current.tag(tag), [])

  // 分屏同步滚动（默认开，可在「更多」菜单里关掉）
  const [previewContainer, setPreviewContainer] = useState(null)
  const [splitScrollSync, setSplitScrollSync] = useState(() => localStorage.getItem(SCROLL_SYNC_KEY) !== 'off')
  const toggleSplitScrollSync = () => {
    localStorage.setItem(SCROLL_SYNC_KEY, splitScrollSync ? 'off' : 'on')
    setSplitScrollSync(!splitScrollSync)
  }
  const splitSourceMode = noteType === 'markdown' && editorMode === 'markdown' && viewMode === 'split'
  useEffect(() => {
    if (!splitScrollSync || !splitSourceMode || !previewContainer) return undefined
    const textarea = contentRef.current?.querySelector('textarea')
    return textarea ? linkScroll(textarea, previewContainer) : undefined
  }, [splitScrollSync, splitSourceMode, previewContainer])

  // 处理在独立窗口打开
  const handleOpenStandalone = async () => {
    if (!selectedNoteId) return

    try {
      await window.electronAPI.createNoteWindow(selectedNoteId)
    } catch (error) {
      console.error('打开独立窗口失败:', error)
      showError(error, tr('打开独立窗口失败'))
    }
  }

  const handleToggleFullscreen = useCallback(async () => {
    const container = editorContainerRef.current
    if (!container) return

    try {
      if (document.fullscreenElement === container) {
        await document.exitFullscreen()
      } else if (!document.fullscreenElement) {
        await container.requestFullscreen()
      } else {
        await document.exitFullscreen()
        await container.requestFullscreen()
      }
    } catch (error) {
      console.error('切换全屏失败:', error)
      showError(error, tr('切换全屏失败'))
    }
  }, [showError])

  const handleFocusMode = useCallback((event) => {
    if (event?.shiftKey) {
      void handleToggleFullscreen()
      return
    }

    if (isFullscreen) {
      setFullscreenToolbarExpanded(false)
    } else if (isMinibarMode) {
      setMinibarToolbarExpanded(false)
    } else {
      setUserToolbarCollapsed(true)
    }

    if (!isStandaloneMode) {
      onCollapseSidebar?.()
    }
  }, [handleToggleFullscreen, isFullscreen, isMinibarMode, isStandaloneMode, onCollapseSidebar])

  // 处理笔记类型切换
  const handleNoteTypeChange = async (newType) => {
    if (newType === null) return

    // 如果切换到相同类型，不做任何操作
    if (newType === noteType) return

    const shouldSkipDialog =
      (noteType === 'markdown' && newType === 'whiteboard' && isMarkdownNoteEmpty()) ||
      (noteType === 'whiteboard' && newType === 'markdown' && await isWhiteboardNoteEmpty())

    if (shouldSkipDialog) {
      setPendingNoteType(null)
      setConversionDialogOpen(false)
      if (noteType === 'markdown' && newType === 'whiteboard') {
        await convertMarkdownToWhiteboardNote()
      } else if (noteType === 'whiteboard' && newType === 'markdown') {
        await convertWhiteboardToMarkdownNote()
      }
      return
    }

    // 记录用户想要切换到的类型
    setPendingNoteType(newType)

    // 显示转换确认对话框
    setConversionDialogOpen(true)
  }

  // AI 转换 loading 状态（在 NoteTypeConversionDialog 中显示）
  const [aiConvertLoading, setAiConvertLoading] = useState(false)
  const [aiConvertStep, setAiConvertStep] = useState('')
  const conversionGuardRef = useRef(0)
  useEffect(() => () => { conversionGuardRef.current += 1 }, [])

  const beginConversion = (): { token: number; noteId: string; snapshot?: any } => ({
    token: ++conversionGuardRef.current,
    noteId: String(selectedNoteId),
  })
  const captureConversionSnapshot = (guard) => {
    assertConversionStillCurrent(guard)
    guard.snapshot = createSavePayload({ ...prevStateRef.current })
  }
  const assertConversionStillCurrent = (guard) => {
    if (guard.token !== conversionGuardRef.current || String(selectedNoteIdRef.current) !== guard.noteId) {
      throw new Error(tr('转换期间笔记内容或选择已变化，已取消旧转换结果，请重新发起转换'))
    }
    refreshActiveWysiwygSnapshot()
    if (guard.snapshot && JSON.stringify(createSavePayload(prevStateRef.current)) !== JSON.stringify(guard.snapshot)) {
      throw new Error(tr('转换期间笔记已修改，已保留新内容，请重新发起转换'))
    }
  }

  const isMarkdownNoteEmpty = useCallback(() => {
    return !String(title || '').trim() &&
      !String(content || '').trim() &&
      !String(tags || '').trim()
  }, [title, content, tags])

  const isWhiteboardNoteEmpty = useCallback(async () => {
    try {
      const rawContent = whiteboardGetContentFunc
        ? await whiteboardGetContentFunc()
        : currentNote?.content

      if (!rawContent) return true
      const parsed = JSON.parse(rawContent)
      const elements = Array.isArray(parsed?.elements) ? parsed.elements : []
      return elements.filter(element => !element?.isDeleted).length === 0
    } catch (error) {
      logger.warn('[NoteEditor] 判断画布是否为空失败，按非空处理:', error)
      return false
    }
  }, [whiteboardGetContentFunc, currentNote?.content])

  // 处理转换确认 (confirmed: false=取消, true=普通转换, 'ai'=AI转换)
  const handleConversionConfirm = async (confirmed) => {
    if (!confirmed || !pendingNoteType) {
      // 用户取消，重置
      setConversionDialogOpen(false)
      setPendingNoteType(null)
      return
    }

    try {
      if (noteType === 'markdown' && pendingNoteType === 'whiteboard') {
        if (confirmed === 'ai') {
          // 保持对话框开启，显示 loading
          setAiConvertLoading(true)
          setAiConvertStep(tr('AI 正在分析并生成图表'))
          try {
            await aiConvertMarkdownToWhiteboardNote()
          } finally {
            setAiConvertLoading(false)
            setAiConvertStep('')
            setConversionDialogOpen(false)
          }
          return
        } else {
          setConversionDialogOpen(false)
          await convertMarkdownToWhiteboardNote()
        }
      } else if (noteType === 'whiteboard' && pendingNoteType === 'markdown') {
        setConversionDialogOpen(false)
        await convertWhiteboardToMarkdownNote()
      }
    } catch (error) {
      console.error('笔记类型转换失败:', error)
      showError(error, tr('笔记类型转换失败'))
      setShowSaveSuccess(false)
    } finally {
      setPendingNoteType(null)
    }
  }

  // Markdown 转画布（支持图片）
  const convertMarkdownToWhiteboardNote = async () => {
    if (!selectedNoteId) return
    const guard = beginConversion()

    try {
      // 先保存当前 MD 内容（和画布转换逻辑一样）
      logger.log('MD转画布: 先保存当前内容...')

      if (hasUnsavedChangesRef.current) {
        logger.log('MD转画布: 检测到未保存的更改，立即保存')
        cancelSave()
        await saveNow()
      }

      // 读取保存后的编辑器快照，避免使用渲染闭包中尚未刷新的 notes。
      captureConversionSnapshot(guard)
      const markdownContent = guard.snapshot.content

      logger.log('MD转画布: 获取到MD内容长度:', markdownContent.length)

      // 提取 Markdown 中的图片 URL
      const imageUrls = extractImageUrls(markdownContent)
      logger.log('MD转画布: 提取到图片URL:', imageUrls)

      const imageDataMap = {}

      // 加载图片数据
      for (const url of imageUrls) {
        try {
          // 如果是本地图片路径，读取图片数据
          if (/^(?:Flota:\/\/|app:\/\/|images\/)/i.test(url)) {
            const dataURL = await imageAPI.getBase64(url)
            if (!dataURL) throw new Error(tr('图片数据为空'))
            if (dataURL) {
              // 从 dataURL 解析 mimeType
              const mimeMatch = dataURL.match(/^data:([^;]+);/)
              const mimeType = mimeMatch ? mimeMatch[1] : 'image/png'
              imageDataMap[url] = {
                dataURL: dataURL,
                mimeType: mimeType
              }
              logger.log('MD转画布: 加载图片成功:', url)
            }
          }
        } catch (error) {
          throw new Error(tr('图片读取失败，原笔记已保留：{0}', error.message))
        }
      }

      // 转换 Markdown 内容为画布数据（包含图片）
      logger.log('MD转画布: 开始转换，图片数据:', Object.keys(imageDataMap).length)
      const whiteboardContentStr = convertMarkdownToWhiteboard(markdownContent, imageDataMap)
      logger.log('MD转画布: 转换结果长度:', whiteboardContentStr?.length || 0)

      // 解析画布数据，将图片保存到文件系统（和画布保存逻辑一致）
      const whiteboardData = JSON.parse(whiteboardContentStr)
      let finalFileMap = {}

      if (whiteboardData.fileMap && Object.keys(whiteboardData.fileMap).length > 0) {
        logger.log('MD转画布: 保存图片到文件系统...')
        const files = whiteboardData.fileMap
        finalFileMap = await saveWhiteboardFiles(files)
      }

      // 构建最终的画布数据（使用保存后的 fileMap）
      const finalWhiteboardData = {
        ...whiteboardData,
        fileMap: finalFileMap
      }
      const finalWhiteboardContent = JSON.stringify(finalWhiteboardData)
      assertConversionStillCurrent(guard)
      logger.log('MD转画布: 最终数据长度:', finalWhiteboardContent.length)

      // 先更新笔记到数据库（在切换类型之前，确保数据已保存）
      const updateResult = await updateNote(selectedNoteId, {
        ...guard.snapshot,
        content: finalWhiteboardContent,
        note_type: 'whiteboard',
      })

      if (!updateResult || !updateResult.success) {
        throw new Error(tr('保存失败: ') + (updateResult?.error || tr('未知错误')))
      }

      logger.log('MD转画布: 数据库更新完成')
      if (String(selectedNoteIdRef.current) !== guard.noteId || guard.token !== conversionGuardRef.current) return
      noteBaseRef.current = createNoteBase(updateResult.data)

      // 然后更新本地状态，触发 WhiteboardEditor 挂载
      setNoteType('whiteboard')
      setContent('') // 清空 Markdown content 状态（画布数据存储在 note.content 中）
      prevStateRef.current.noteType = 'whiteboard'
      prevStateRef.current.content = ''
      setHasUnsavedChanges(false)
      hasUnsavedChangesRef.current = false

      logger.log('Markdown 转画布成功，处理了', imageUrls.length, '张图片')
    } catch (error) {
      console.error('Markdown 转画布失败:', error)
      showError(error, tr('Markdown 转画布失败'))
      throw error
    }
  }

  // AI 智能 Markdown 转画布
  const aiConvertMarkdownToWhiteboardNote = async () => {
    if (!selectedNoteId) return
    const guard = beginConversion()

    try {
      // 先保存当前 MD 内容
      if (hasUnsavedChangesRef.current) {
        cancelSave()
        await saveNow()
      }

      captureConversionSnapshot(guard)
      const markdownContent = guard.snapshot.content

      logger.log('AI MD转画布: 内容长度:', markdownContent.length)

      // AI 直接写画布内容并经渲染检查（动态导入以避免首屏加载 Excalidraw 依赖）
      const { composeCanvas, noteToCanvasRequest } = await import('../../utils/diagrams/composeCanvas')
      const generated = JSON.parse((await composeCanvas(noteToCanvasRequest({ title: guard.snapshot.title, content: markdownContent }))).content)
      const fileMap = await saveWhiteboardFiles(generated.fileMap || {})
      const whiteboardContentStr = JSON.stringify({ ...generated, fileMap })
      assertConversionStillCurrent(guard)

      // 更新数据库
      const updateResult = await updateNote(selectedNoteId, {
        ...guard.snapshot,
        content: whiteboardContentStr,
        note_type: 'whiteboard',
      })

      if (!updateResult || !updateResult.success) {
        throw new Error(tr('保存失败: ') + (updateResult?.error || tr('未知错误')))
      }

      // 更新本地状态
      if (String(selectedNoteIdRef.current) !== guard.noteId || guard.token !== conversionGuardRef.current) return
      noteBaseRef.current = createNoteBase(updateResult.data)
      setNoteType('whiteboard')
      setContent('')
      prevStateRef.current.noteType = 'whiteboard'
      prevStateRef.current.content = ''
      setHasUnsavedChanges(false)
      hasUnsavedChangesRef.current = false

      logger.log('AI Markdown 转画布成功')
    } catch (error) {
      console.error('AI Markdown 转画布失败:', error)
      showError(error, tr('AI 转换失败: ') + error.message)
      throw error
    }
  }

  // 画布转 Markdown（智能提取内容和图片）
  const convertWhiteboardToMarkdownNote = async () => {
    if (!selectedNoteId) return
    const guard = beginConversion()
    const conversionEvent = (active) => window.dispatchEvent(new CustomEvent('whiteboard-type-converting', {
      detail: { noteId: selectedNoteId, active }
    }))
    try {
      await flushEditorSaves()
      captureConversionSnapshot(guard)
      if (!whiteboardGetContentFunc) throw new Error(tr('画布尚未加载完成，请稍后重试'))
      const whiteboardContent = await whiteboardGetContentFunc()
      if (!whiteboardContent) throw new Error(tr('无法读取画布内容，原画布已保留'))
      const { markdown, imageMap } = convertWhiteboardToMarkdown(whiteboardContent)
      let finalMarkdown = finalizeMarkdownForStorage(markdown)
      for (const [fileName, imageData] of Object.entries<any>(imageMap)) {
        let dataURL = imageData.dataURL
        if (!dataURL && imageData.sourceFileName) {
          const result = await window.electronAPI.whiteboard.loadImage(imageData.sourceFileName)
          if (!result?.success) throw new Error(result?.error || tr('画布图片读取失败'))
          dataURL = result.data
        }
        if (!dataURL) throw new Error(tr('图片尚未就绪，原画布已保留：{0}', fileName))
        const buffer = Uint8Array.from(atob(dataURL.split(',')[1]), c => c.charCodeAt(0))
        const imagePath = await imageAPI.saveFromBuffer(buffer, fileName)
        finalMarkdown = finalMarkdown.replaceAll(`{{IMAGE_PLACEHOLDER:${fileName}}}`, imagePath)
      }
      // 图片处理期间仍允许编辑，但旧快照不能覆盖这段时间的新笔画。
      if (await whiteboardGetContentFunc() !== whiteboardContent) throw new Error(tr('转换期间画布已修改，请重新发起转换'))
      assertConversionStillCurrent(guard)
      conversionEvent(true)
      const updateResult = ensureUpdateSucceeded(await updateNote(selectedNoteId, {
        ...guard.snapshot, content: finalMarkdown, note_type: 'markdown'
      }))
      if (String(selectedNoteIdRef.current) !== guard.noteId || guard.token !== conversionGuardRef.current) return
      noteBaseRef.current = createNoteBase(updateResult.data)
      setNoteType('markdown')
      setContent(finalMarkdown)
      prevStateRef.current.noteType = 'markdown'
      prevStateRef.current.content = finalMarkdown
      setHasUnsavedChanges(false)
      hasUnsavedChangesRef.current = false
    } catch (error) {
      showError(error, tr('画布转 Markdown 失败，原画布已保留'))
      throw error
    } finally {
      conversionEvent(false)
    }
  }

  // 处理Markdown工具栏插入文本（支持撤销）
  const handleMarkdownInsert = (before, after = '', placeholder = '') => {
    const textarea = contentRef.current?.querySelector('textarea')
    if (!textarea) {
      // 预览模式下没有 textarea，直接追加到 content 末尾
      const insertedText = before + (placeholder || '') + after
      const newContent = content + (content.endsWith('\n') ? '' : '\n') + insertedText
      setContent(newContent)
      setHasUnsavedChanges(true)
      prevStateRef.current.content = newContent
      debouncedSave()
      return
    }

    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const selectedText = content.substring(start, end)
    const textToInsert = selectedText || placeholder
    const insertedText = before + textToInsert + after

    // 使用可撤销的方式插入文本
    textarea.focus()
    textarea.setSelectionRange(start, end)

    let success = false
    try {
      success = document.execCommand('insertText', false, insertedText)
    } catch (e) {
      success = false
    }

    if (!success) {
      // 回退方案：直接修改内容
      const newContent = content.substring(0, start) + insertedText + content.substring(end)
      setContent(newContent)
    }

    setHasUnsavedChanges(true)
    prevStateRef.current.content = textarea.value
    debouncedSave()

    // 设置新的光标位置
    setTimeout(() => {
      const newCursorPos = start + before.length + textToInsert.length
      textarea.focus()
      textarea.setSelectionRange(newCursorPos, newCursorPos + (selectedText ? 0 : after.length))
    }, 0)
  }

  // 处理块级格式切换（标题、列表、引用等行首前缀替换）
  const handleBlockFormat = (prefix) => {
    if (!contentRef.current) return
    const textarea = contentRef.current.querySelector('textarea')
    if (!textarea) return

    const start = textarea.selectionStart
    const text = textarea.value

    // 找到当前行的起始和结束位置
    const lineStart = text.lastIndexOf('\n', start - 1) + 1
    const lineEnd = text.indexOf('\n', start)
    const lineEndPos = lineEnd === -1 ? text.length : lineEnd
    const line = text.substring(lineStart, lineEndPos)

    // 匹配已有的块级前缀
    const blockPrefixRegex = /^(#{1,6}\s|>\s|- \[[ x]\]\s|- |\* |\d+\.\s)/
    const match = line.match(blockPrefixRegex)
    const existingPrefix = match ? match[1] : ''

    let newLine
    if (existingPrefix === prefix) {
      // 同一格式再次点击 → 取消格式（回到正文）
      newLine = line.substring(existingPrefix.length)
    } else if (existingPrefix) {
      // 已有其他块级格式 → 替换
      newLine = prefix + line.substring(existingPrefix.length)
    } else {
      // 无格式 → 添加
      newLine = prefix + line
    }

    // 选中整行并替换
    textarea.focus()
    textarea.setSelectionRange(lineStart, lineEndPos)
    let success = false
    try {
      success = document.execCommand('insertText', false, newLine)
    } catch (e) {
      success = false
    }
    if (!success) {
      const newContent = text.substring(0, lineStart) + newLine + text.substring(lineEndPos)
      setContent(newContent)
    }

    setHasUnsavedChanges(true)
    prevStateRef.current.content = textarea.value
    debouncedSave()

    // 光标放到行内容末尾
    setTimeout(() => {
      const cursorPos = lineStart + newLine.length
      textarea.focus()
      textarea.setSelectionRange(cursorPos, cursorPos)
    }, 0)
  }

  const formatLastSaved = (dateString) => {
    return formatRelativeNoteTime(dateString, { locale: dateLocale, unknownText: '' })
  }

  // 处理键盘事件
  const handleKeyDown = (e) => {
    // 只在Markdown模式下、且只对正文文本框处理特殊键盘事件。
    // 标题输入框也挂了这个处理函数：不能在标题里吞掉 Tab（应跳到正文），也不能把 Ctrl+B 插进正文。
    if (editorMode === 'markdown' && e.target?.tagName === 'TEXTAREA') {
      // 处理退格键和删除键 - 整块删除图片
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const textarea = e.target
        const start = textarea.selectionStart
        const end = textarea.selectionEnd

        // 只有在没有选中文本时才处理整块删除
        if (start === end) {
          // 匹配图片语法: ![alt](url)
          const imageRegex = /!\[[^\]]*\]\([^)]+\)/g
          let match

          while ((match = imageRegex.exec(content)) !== null) {
            const matchStart = match.index
            const matchEnd = match.index + match[0].length

            // 检查光标是否在图片块内部或紧邻图片块
            const cursorInImage = start > matchStart && start <= matchEnd
            const cursorBeforeImage = e.key === 'Delete' && start === matchStart
            const cursorAfterImage = e.key === 'Backspace' && start === matchEnd

            if (cursorInImage || cursorBeforeImage || cursorAfterImage) {
              e.preventDefault()

              // 删除整个图片块（包括前后可能的换行符）
              let deleteStart = matchStart
              let deleteEnd = matchEnd

              // 如果图片前面是换行符，也删除它
              if (deleteStart > 0 && content[deleteStart - 1] === '\n') {
                deleteStart--
              }
              // 如果图片后面是换行符，也删除它
              if (deleteEnd < content.length && content[deleteEnd] === '\n') {
                deleteEnd++
              }

              // 使用原生方式删除，保持撤销栈
              textarea.focus()
              textarea.setSelectionRange(deleteStart, deleteEnd)

              // 使用 execCommand 删除选中内容，支持 Ctrl+Z 撤销
              const deleted = document.execCommand('delete', false)

              if (!deleted) {
                // 如果 execCommand 不支持，回退到直接修改
                const newContent = content.substring(0, deleteStart) + content.substring(deleteEnd)
                setContent(newContent)
                setTimeout(() => {
                  textarea.selectionStart = textarea.selectionEnd = deleteStart
                }, 0)
              }

              setHasUnsavedChanges(true)
              prevStateRef.current.content = textarea.value
              debouncedSave()
              return
            }
          }
        }
      }

      // 列表里回车续下一项；execCommand 会触发 onChange，保存和撤销都走平常输入那条路
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isImeComposing(e)) {
        const textarea = e.target
        const edit = textarea.selectionStart === textarea.selectionEnd
          ? continueList(textarea.value, textarea.selectionStart) : null
        if (edit) {
          textarea.setSelectionRange(edit.start, edit.end)
          if (document.execCommand(edit.text ? 'insertText' : 'delete', false, edit.text)) {
            e.preventDefault()
            textarea.setSelectionRange(edit.caret, edit.caret)
          }
          return
        }
      }

      // 处理Tab键缩进（支持撤销）
      if (e.key === 'Tab') {
        e.preventDefault()
        const textarea = e.target
        const start = textarea.selectionStart
        const end = textarea.selectionEnd

        // 使用可撤销的方式插入缩进
        textarea.focus()
        textarea.setSelectionRange(start, end)

        let success = false
        try {
          success = document.execCommand('insertText', false, '  ')
        } catch (err) {
          success = false
        }

        if (!success) {
          const newContent = content.substring(0, start) + '  ' + content.substring(end)
          setContent(newContent)
        }

        setHasUnsavedChanges(true)
        prevStateRef.current.content = textarea.value
        debouncedSave()

        // 设置光标位置
        setTimeout(() => {
          textarea.selectionStart = textarea.selectionEnd = start + 2
        }, 0)
        return
      }

      // 处理Ctrl+B (粗体)
      if (e.ctrlKey && e.key === 'b') {
        e.preventDefault()
        handleMarkdownInsert('**', '**', tr('粗体文本'))
        return
      }

      // 处理Ctrl+I (斜体)
      if (e.ctrlKey && e.key === 'i') {
        e.preventDefault()
        handleMarkdownInsert('*', '*', tr('斜体文本'))
        return
      }
    }

    // 撤销/重做使用浏览器原生功能
    // 不需要阻止默认行为
  }  // 处理剪贴板粘贴（统一处理表格 / HTML 富文本 / TSV / 图片 / 纯文本）
  const handlePaste = async (e) => {
    const clipboard = e.clipboardData
    if (!clipboard) return

    const items: DataTransferItem[] = clipboard.items ? Array.from(clipboard.items) : []
    const imageItems = items.filter(item => item.type?.startsWith('image/'))

    const html = clipboard.getData('text/html') || ''
    const plain = clipboard.getData('text/plain') || ''

    // 仅当浏览器能处理纯文本本身、且没有图片/HTML 表格/复杂结构时，才完全交给浏览器默认逻辑。
    if (!imageItems.length && !html && !plain) return

    // 选取最合适的 Markdown 文本。失败时退化为 plain。
    let textForInsert = ''
    let kind = 'plain'
    try {
      const picked = pickClipboardMarkdown({ html, plain })
      textForInsert = picked.text || ''
      kind = picked.kind
    } catch (err) {
      logger.warn?.(tr('剪贴板转换失败，回退纯文本:'), err)
      textForInsert = plain
      kind = 'plain'
    }

    // 如果只有纯文本、且已是 plain 文本，让浏览器默认处理，保留原生光标 / IME / Undo 行为。
    if (!imageItems.length && kind === 'plain') return

    e.preventDefault()

    try {
      const imageMarkdowns = []
      if (imageItems.length > 0) {
        for (let i = 0; i < imageItems.length; i++) {
          const blob = imageItems[i].getAsFile()
          if (!blob) continue
          const arrayBuffer = await blob.arrayBuffer()
          const buffer = new Uint8Array(arrayBuffer)
          const fileName = imageUploadName(blob, 'clipboard')
          const imagePath = await imageAPI.saveFromBuffer(buffer, fileName)
          imageMarkdowns.push(`![${fileName}](${imagePath})`)
        }
      }

      const trimmedText = String(textForInsert || '').replace(/\s+$/g, '')
      // 若 markdown 文本里包含 ![alt](data:image/...;base64,...)（如飞书复制的图文混排）
      // 立刻把 data URL 持久化为本地图片文件，避免超长 base64 被写进笔记后续被序列化破坏
      const normalizedText = await replaceDataImagesInMarkdown(trimmedText)
      const imagesBlock = imageMarkdowns.join('\n')
      const insertText = [normalizedText, imagesBlock]
        .filter(Boolean)
        .join(normalizedText && imagesBlock ? '\n\n' : '')

      if (!insertText) return

      const textarea = contentRef.current?.querySelector('textarea')
      if (!textarea) return

      const { start, success, nextValue } = insertIntoTextarea(textarea, insertText, {
        getValue: () => content,
        onFallback: (next) => setContent(next),
      })

      setHasUnsavedChanges(true)
      prevStateRef.current.content = success ? textarea.value : nextValue
      debouncedSave()

      placeCursorAfterInsert(textarea, start, insertText.length)
    } catch (error) {
      console.error('粘贴失败:', error)
      showError(error, tr('粘贴失败'))
    }
  }

  // 处理拖拽悬停
  const handleDragOver = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }

  // 处理拖拽放置（支持文本和图片）
  const handleDrop = async (e) => {
    e.preventDefault()
    e.stopPropagation()

    const textarea = contentRef.current?.querySelector('textarea')
    if (!textarea) return

    // 使用 caretPositionFromPoint 或 caretRangeFromPoint 获取插入位置
    let position = 0
    if (document.caretPositionFromPoint) {
      const caretPos = document.caretPositionFromPoint(e.clientX, e.clientY)
      if (caretPos) position = caretPos.offset
    } else if (document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(e.clientX, e.clientY)
      if (range) position = range.startOffset
    } else {
      // 降级方案:使用当前光标位置
      position = textarea.selectionStart
    }

    // 优先处理文本/HTML（与粘贴保持一致：表格 / 富文本 / 纯文本）
    const html = e.dataTransfer.getData('text/html') || ''
    const plain = e.dataTransfer.getData('text/plain') || ''
    if (html || plain) {
      let textToInsert = plain
      try {
        const picked = pickClipboardMarkdown({ html, plain })
        textToInsert = picked.text || plain
      } catch (err) {
        logger.warn?.(tr('拖拽文本转换失败，回退纯文本:'), err)
      }
      if (!textToInsert) return

      // 把光标先放到落点位置，再用统一插入工具
      textarea.focus()
      textarea.setSelectionRange(position, position)

      const { start, success, nextValue } = insertIntoTextarea(textarea, textToInsert, {
        getValue: () => content,
        onFallback: (next) => setContent(next),
      })

      setHasUnsavedChanges(true)
      prevStateRef.current.content = success ? textarea.value : nextValue
      debouncedSave()

      placeCursorAfterInsert(textarea, start, textToInsert.length)
      return
    }

    const files: File[] = Array.from(e.dataTransfer.files)
    if (files.length === 0) return

    try {
      let insertText = ''
      for (const file of files) {
        const buffer = new Uint8Array(await file.arrayBuffer())
        if (file.type.startsWith('image/')) {
          const imagePath = await imageAPI.saveFromBuffer(buffer, file.name)
          insertText += `![${file.name}](${imagePath})\n`
        } else {
          const result = await window.electronAPI?.attachments?.saveFromBuffer?.(buffer, file.name)
          if (result?.success && result.data?.relativePath) {
            const { relativePath, displayName } = result.data
            // 用图片语法插入：渲染端检测到 attachments/ + 非图片扩展名 → 附件卡片
            insertText += `![${displayName || file.name}](${relativePath})\n`
          } else if (result?.error) {
            notifyError(tr('附件 {0} 保存失败：{1}', file.name, result.error))
          }
        }
      }

      if (!insertText) return

      // 把光标先放到落点位置，再走统一插入工具，保留撤销栈
      textarea.focus()
      textarea.setSelectionRange(position, position)

      const { start, success, nextValue } = insertIntoTextarea(textarea, insertText, {
        getValue: () => content,
        onFallback: (next) => setContent(next),
      })

      setHasUnsavedChanges(true)
      prevStateRef.current.content = success ? textarea.value : nextValue
      debouncedSave()

      placeCursorAfterInsert(textarea, start, insertText.length)
    } catch (error) {
      console.error('拖拽失败:', error)
      showError(error, tr('拖拽失败'))
    }
  }

  useEffect(() => {
    const syncFullscreenState = () => {
      const fsEl = document.fullscreenElement
      const nextIsFullscreen = Boolean(fsEl) && fsEl === editorContainerRef.current
      setIsFullscreen(nextIsFullscreen)
      if (!nextIsFullscreen) {
        setFullscreenToolbarExpanded(false)
      }
    }

    syncFullscreenState()
    document.addEventListener('fullscreenchange', syncFullscreenState)
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState)
  }, [])

  const toolbarsHidden = isFullscreen
    ? !fullscreenToolbarExpanded
    : isMinibarMode
      ? !minibarToolbarExpanded
      : userToolbarCollapsed

  // 快捷键：Cmd/Ctrl + . 按当前窗口形态切换工具栏
  useEffect(() => {
    const handleKeyDown = (e) => {
      const isToggleCombo = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === '.'
      if (!isToggleCombo) return
      e.preventDefault()
      if (isFullscreen) {
        setFullscreenToolbarExpanded(prev => !prev)
      } else if (isMinibarMode) {
        setMinibarToolbarExpanded(prev => !prev)
      } else {
        setUserToolbarCollapsed(prev => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isFullscreen, isMinibarMode])

  // 快捷键：Cmd/Ctrl + F 打开笔记导航（搜索/大纲/书签 all-in-one，仅在有选中笔记且非画布时）
  useEffect(() => {
    const handleSearchKey = (e) => {
      const isSearchCombo = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'f' || e.key === 'F')
      if (!isSearchCombo) return
      if (!selectedNoteId || noteType === 'whiteboard') return
      e.preventDefault()
      if (isStandaloneMode) {
        setStandaloneNoteNavigatorOpen(true)
      } else {
        setNoteNavigatorOpen(true)
      }
    }
    window.addEventListener('keydown', handleSearchKey)
    return () => window.removeEventListener('keydown', handleSearchKey)
  }, [selectedNoteId, noteType, isStandaloneMode, setNoteNavigatorOpen])

  useEffect(() => {
    if (!isMinibarMode) {
      setMinibarToolbarExpanded(false)
    }
  }, [isMinibarMode])


  const relatedOpen = Boolean(relatedAnchorEl)
  const noteTags = parseTags(tags)
  const tagPopoverOpen = Boolean(tagAnchorEl)
  const primaryTagLabel = noteTags.length > 0 ? `#${noteTags[0]}` : tr('# 标签')
  const hiddenTagCount = Math.max(noteTags.length - 1, 0)
  const toolbarMeasureSignature = [
    selectedNoteId,
    title,
    primaryTagLabel,
    hiddenTagCount,
    noteType,
    isStandaloneMode,
    compactToolbar,
    toolbarsHidden
  ].join('|')
  const handleTagsChange = (newTags) => {
    setTags(newTags)
    setHasUnsavedChanges(true)
    prevStateRef.current.tags = newTags
    debouncedSave()
  }
  // 字数统计不参与编辑正确性，稍后更新即可；避免长文每次击键都同步执行多轮全文正则。
  const [contentForWordStats, setContentForWordStats] = useState(content)
  useEffect(() => {
    const timer = setTimeout(() => setContentForWordStats(content), 180)
    return () => clearTimeout(timer)
  }, [content])
  const { wordCount } = useMemo(
    () => countEditorWords(contentForWordStats),
    [contentForWordStats]
  )
  const showWordCount = usePrefsStore(state => state.editorShowWordCount)
  const showReadingTime = usePrefsStore(state => state.editorShowReadingTime)
  const readingMinutes = Math.max(1, Math.round(wordCount / 400))
  const wordCountBadgeSx = {
    position: 'absolute',
    right: 14,
    bottom: 10,
    zIndex: 4,
    pointerEvents: 'none',
    px: 0.9,
    py: 0.35,
    borderRadius: '999px',
    fontSize: 11,
    fontWeight: 650,
    lineHeight: 1.2,
    letterSpacing: '0.01em',
    color: 'text.disabled',
    ...glassSxFor('chip'),
    userSelect: 'none',
  }
  const wordStatsBadge = (showWordCount || showReadingTime) && (
    <Typography component="div" sx={wordCountBadgeSx}>
      {[showWordCount && tr('{0} 字', wordCount), showReadingTime && tr('约 {0} 分钟读完', readingMinutes)].filter(Boolean).join(' · ')}
    </Typography>
  )
  const toolbarActionButtonSx = (active = false) => (theme) => ({
    width: 28,
    height: 28,
    p: 0,
    borderRadius: '8px',
    color: active ? 'text.primary' : 'text.secondary',
    bgcolor: active
      ? (theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.105)' : 'rgba(255,255,255,0.82)')
      : 'transparent',
    boxShadow: active
      ? `inset 0 0 0 1px ${alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.08 : 0.055)}`
      : 'inset 0 0 0 1px transparent',
    overflow: 'hidden',
    '& .MuiTouchRipple-root': { inset: 0, borderRadius: 'inherit', overflow: 'hidden' },
    '& .MuiTouchRipple-child': { borderRadius: '8px !important' },
    transition: 'color 160ms ease, background-color 160ms ease, box-shadow 160ms ease',
    '&:hover': {
      color: 'text.primary',
      bgcolor: active
        ? (theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.94)')
        : alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.075 : 0.055),
    },
    '&.Mui-focusVisible': {
      boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.primary.main, 0.5)}`
    },
    '@media (prefers-reduced-motion: reduce)': {
      transition: 'none',
      '& .MuiSvgIcon-root': { transition: 'none' }
    }
  })
  // 顶部工具栏右侧操作项（数据驱动，便于窗口变窄时溢出收纳）
  const [vaultId, setVaultId] = useState(null)
  const encrypted = currentNote?.content?.startsWith(vaultPrefix)
  const closeVault = () => setVaultId(null)
  useEffect(closeVault, [selectedNoteId])
  const vaultDialog = typeof currentNote?.content === 'string' && vaultId === selectedNoteId && (
    <VaultDialog key={selectedNoteId} note={currentNote} close={closeVault} save={async (patch, move) => {
      const live = useStore.getState().notes.find(item => item.id === selectedNoteId)
      if (hasUnsavedChangesRef.current || selectedNoteIdRef.current !== selectedNoteId ||
          live?.content !== currentNote.content || live?.updated_at !== currentNote.updated_at) throw Error()
      ensureUpdateSucceeded(await updateNote(selectedNoteId, { ...patch, expectedVaultContent: currentNote.content }))
      if (selectedNoteIdRef.current === selectedNoteId) applyFreshNoteSnapshot({ ...currentNote, ...patch })
      if (move) {
        const store = useStore.getState()
        if (store.notes.find(n => n.id === selectedNoteId)?.content !== patch.content) throw Error()
        ensureUpdateSucceeded(await store.deleteNote(selectedNoteId))
      }
    }} />
  )
  const toolbarActions = [
    !isStandaloneMode && noteType === 'markdown' && {
      key: 'vault',
      menuOnly: true,
      label: tr('移入密码箱'),
      icon: <LockIcon sx={{ fontSize: 18 }} />,
      onClick: () => {
        if (hasUnsavedChangesRef.current || isAutoSaving || isOpenInStandaloneWindow) return showError(tr('请先保存笔记并关闭独立窗口'))
        setVaultId(selectedNoteId)
      }
    },
    !isStandaloneMode && {
      key: 'standalone',
      menuOnly: true,
      label: t('notes.openInNewWindow'),
      icon: <WindowIcon sx={{ fontSize: 18 }} />,
      onClick: handleOpenStandalone,
    },
    {
      key: 'fullscreen',
      label: tr('收起工具栏与侧栏（Shift+点击{0}）', isFullscreen ? tr('退出全屏') : tr('全屏')),
      icon: isFullscreen ? <FullscreenExitIcon sx={{ fontSize: 18 }} /> : <FullscreenIcon sx={{ fontSize: 18 }} />,
      active: isFullscreen,
      onClick: handleFocusMode,
    },
    {
      key: 'pin',
      label: currentNote?.is_pinned ? t('notes.unpinNote') : t('notes.pinNote'),
      icon: currentNote?.is_pinned ? <PinIcon color="primary" sx={{ fontSize: 18 }} /> : <PinOutlinedIcon sx={{ fontSize: 18 }} />,
      onClick: handleTogglePin,
    },
    {
      key: 'related',
      label: `${relatedOpen ? tr('隐藏笔记详情') : tr('显示笔记详情')}${todoReferences.hasReferences ? tr('（有关联待办）') : ''}`,
      icon: <Badge variant="dot" color="error" invisible={!todoReferences.hasReferences}
        sx={{ '& .MuiBadge-badge': { width: 6, minWidth: 6, height: 6, top: 1, right: 1 } }}>
        <RelatedIcon sx={{ fontSize: 18 }} />
      </Badge>,
      active: relatedOpen,
      onClick: handleToggleRelatedContext,
    },
    {
      key: 'ai',
      label: resolvedAICommandCenterOpen ? tr('关闭 AI 小窗') : tr('打开 AI 小窗'),
      icon: <ToolbarAIIcon sx={{ fontSize: 20 }} />,
      active: resolvedAICommandCenterOpen,
      onClick: () => {
        if (isStandaloneMode) {
          setStandaloneAICommandCenterOpen(prev => !prev)
          return
        }
        if (!aiCommandCenterEnabled) setAiCommandCenterEnabled(true)
        setAiCommandCenterOpen(!aiCommandCenterOpen)
      },
    },
    noteType !== 'whiteboard' && {
      key: 'export',
      menuOnly: true,
      label: tr('导出 / 分享笔记'),
      icon: <GetAppIcon sx={{ fontSize: 18 }} />,
      active: Boolean(exportMenuAnchor),
      onClick: () => setExportMenuAnchor(moreButtonRef.current),
    },
    noteType !== 'whiteboard' && {
      key: 'navigator',
      label: resolvedNoteNavigatorOpen ? tr('关闭笔记导航/书签') : tr('打开笔记导航/书签'),
      icon: <NavIcon sx={{ fontSize: 18 }} />,
      active: resolvedNoteNavigatorOpen,
      onClick: () => {
        if (isStandaloneMode) {
          setStandaloneNoteNavigatorOpen(prev => !prev)
          return
        }
        setNoteNavigatorOpen(!noteNavigatorOpen)
      },
    },
    noteType === 'whiteboard' && {
      key: 'export-png',
      menuOnly: true,
      label: t('common.exportPngTooltip'),
      icon: <GetAppIcon sx={{ fontSize: 18 }} />,
      onClick: () => whiteboardExportFunc?.(),
    },
  ].filter(Boolean)

  // 顶部工具栏自适应：左侧标题区是 flex:1 minWidth:0，会无限压缩到 min-content，
  // 仅靠 scrollWidth 检测在中等宽度场景下永远测不到溢出，所以这里改成
  // 「实测左侧固定块宽度 + 标题最小宽度」决定剩余空间能放下多少 action。
  const inlineActions = toolbarActions.filter(action => !action.menuOnly)
  const totalToolbarActions = inlineActions.length

  const computeFromClientWidth = useCallback((clientWidth) => {
    // 实测左侧固定块（不受 flex 压缩影响，flexShrink:0）
    const tagW = tagButtonRef.current?.offsetWidth || (compactToolbar ? 80 : 110)
    const typeW = typeSwitchRef.current?.offsetWidth || (compactToolbar ? 88 : 180)
    const statusW = 32
    const dividerW = 9
    const titleMinW = 140 // 标题保留可用宽度
    const gapW = 16 // 各区块之间的 gap/padding 累计估算
    const baseline = statusW + dividerW + titleMinW + tagW + typeW + gapW

    const perAction = 36
    const reserved = 36 // 「更多」按钮
    const usable = clientWidth - baseline
    if (usable <= 0) return 0
    if (usable >= totalToolbarActions * perAction + reserved) return totalToolbarActions
    return Math.max(0, Math.min(totalToolbarActions, Math.floor((usable - reserved) / perAction)))
  }, [compactToolbar, totalToolbarActions])

  // 容器尺寸变化时按阈值映射算可见数
  // 同时观测左侧固定区（tag 按钮 / 类型切换器），它们宽度变化时也要重测——
  // 否则会出现"窗口大小没变但左侧加宽，工具栏没及时折叠"的情况
  useEffect(() => {
    const el = toolbarPaperRef.current
    if (!el || toolbarsHidden) return
    const apply = () => {
      const next = computeFromClientWidth(el.clientWidth)
      setActionMenuAnchor(null)
      setActionVisibleCount((prev) => (prev === next ? prev : next))
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    if (tagButtonRef.current) ro.observe(tagButtonRef.current)
    if (typeSwitchRef.current) ro.observe(typeSwitchRef.current)
    return () => ro.disconnect()
  }, [computeFromClientWidth, toolbarsHidden, toolbarMeasureSignature])

  // 笔记切换 / 标签 / 类型变化等左侧固定区宽度变化时也重测一次
  // 用 rAF 等浏览器布局稳定后再读 tagButtonRef/typeSwitchRef 的真实宽度
  useEffect(() => {
    const el = toolbarPaperRef.current
    if (!el || toolbarsHidden) return
    const raf = requestAnimationFrame(() => {
      const next = computeFromClientWidth(el.clientWidth)
      setActionMenuAnchor(null)
      setActionVisibleCount((prev) => (prev === next ? prev : next))
    })
    return () => cancelAnimationFrame(raf)
  }, [toolbarMeasureSignature, computeFromClientWidth, toolbarsHidden])

  const [historyOpen, setHistoryOpen] = useState(false)
  const menuOnlyActions = toolbarActions.filter(action => action.menuOnly)
  const overflowActions = [...inlineActions.slice(actionVisibleCount), ...menuOnlyActions]
  const overflowInlineCount = Math.max(0, totalToolbarActions - actionVisibleCount)
  const vaultAction = menuOnlyActions.find(action => action.key === 'vault')
  const renderActionMenuItem = (action) => (
    <MenuItem
      key={action.key}
      onClick={(event) => { action.onClick(event); setActionMenuAnchor(null) }}
      selected={action.active}
    >
      <ListItemIcon>{action.icon}</ListItemIcon>
      <ListItemText>{action.label}</ListItemText>
    </MenuItem>
  )

  if (encrypted) return <Box sx={{ height: '100%', display: 'grid', placeItems: 'center' }}>
    <Button startIcon={<LockIcon />} onClick={() => isStandaloneMode ? showError(tr('请在主窗口解锁')) : setVaultId(selectedNoteId)}>{tr('已上锁 · 解锁查看')}</Button>
    {vaultDialog}
  </Box>

  if (!selectedNoteId) {
    return (
      <Box
        sx={{
          height: '100%',
          minHeight: 0,
          p: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'text.secondary',
          overflow: 'hidden'
        }}
      >
        <Box sx={{ textAlign: 'center', maxWidth: 360 }}>
          <ArticleIcon sx={{ fontSize: 40, color: 'primary.main', mb: 2 }} />
          <Typography variant="h6" color="text.primary" gutterBottom>
            {t('common.selectNoteToEdit')}
          </Typography>
          <Typography variant="body2">
            {t('common.selectOrCreateNote')}
          </Typography>
        </Box>
      </Box>
    )
  }

  return (
    <Box
      ref={editorContainerRef}
      data-flota-note-editor="true"
      sx={(theme) => {
        return { 
          height: '100%', 
          display: 'flex', 
          flexDirection: 'column', 
          overflow: 'hidden', 
          position: 'relative',
          // 主窗口里底色由外层的主内容面板提供；独立窗口没有外层面板，自己用面板底色
          backgroundColor: standaloneContext ? theme.palette.background.paper : 'transparent',
          // 元素全屏时浏览器把它放到顶层、背后是默认纯黑的 ::backdrop，半透明底色会透出黑色，
          // 浅色模式下整屏发暗。全屏时改用与主题一致的不透明底色。
          '&:fullscreen, &::backdrop': {
            backgroundColor: theme.palette.background.paper,
            backdropFilter: 'none',
            WebkitBackdropFilter: 'none',
          },
        }
      }}
    >
      {vaultDialog}
      {noteType !== 'whiteboard' && (
        <NoteShareMenu
          anchorEl={exportMenuAnchor}
          onClose={() => setExportMenuAnchor(null)}
          loadNote={async () => {
            try { await saveNow?.() } catch {}
            return { title, content, tags, created_at: currentNote?.created_at }
          }}
        >
          <MenuItem key="png" disabled={exporting} onClick={() => handleExportNote('png')}>
            <ListItemText inset primary={tr('导出图片 (PNG)')} />
          </MenuItem>
          <MenuItem key="pdf" disabled={exporting} onClick={() => handleExportNote('pdf')}>
            <ListItemText inset primary={tr('导出 PDF')} />
          </MenuItem>
          <MenuItem key="bundle" disabled={exporting} onClick={() => handleExportNote('bundle')}>
            <ListItemText inset primary={tr('导出资料包 (.zip)')} secondary={tr('PDF、HTML、Markdown 与附件')} />
          </MenuItem>
          <MenuItem key="md" disabled={exporting} onClick={() => handleExportNote('md')}>
            <ListItemText inset primary={tr('导出 Markdown (.md)')} />
          </MenuItem>
          <MenuItem key="html" disabled={exporting} onClick={() => handleExportNote('html')}>
            <ListItemText inset primary={tr('导出 HTML')} />
          </MenuItem>
        </NoteShareMenu>
      )}
      {/* 工具栏隐藏时的浮动入口：全屏/minibar/手动折叠都先展开工具栏 */}
      {toolbarsHidden && (
        <Tooltip title={t('notes.expandToolbar')}>
          <IconButton
            onClick={() => {
              if (isFullscreen) {
                setFullscreenToolbarExpanded(true)
              } else if (isMinibarMode) {
                setMinibarToolbarExpanded(true)
              } else {
                setUserToolbarCollapsed(false)
              }
            }}
            size="small"
            sx={(theme) => ({
              position: 'absolute',
              top: 8,
              right: 8,
              zIndex: 10,
              ...glassSx(theme, 'chip', { radius: 'sm' }),
              opacity: 0.62,
              transition: 'opacity 160ms ease',
              '&:hover': {
                opacity: 1,
                backgroundColor: theme.palette.mode === 'dark'
                  ? 'rgba(22,22,24, 0.85)'
                  : 'rgba(255, 255, 255, 0.95)',
              },
            })}
          >
            <ExpandToolbarIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
      )}

      {/* 工具栏 - 调整高度 */}
      <Paper
        ref={toolbarPaperRef}
        elevation={0}
        sx={{
          px: 1,
          py: 0.5,
          // 与左侧列表的搜索框同一条中线（见 styles/listSearch）
          minHeight: '48px',
          boxSizing: 'border-box',
          borderRadius: 0,
          // 标题栏与下方格式栏之间的分隔线
          borderBottom: 1,
          borderColor: 'divider',
          display: toolbarsHidden ? 'none' : 'flex',
          alignItems: 'center',
          gap: 0.5,
          overflow: 'hidden',
          // 与所在面板同底，不单独成条
          backgroundColor: 'transparent',
        }}
      >
        <Box sx={{
          flex: '0 0 auto',
          width: 32,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}>
          {isAutoSaving ? (
            <Tooltip title={t('common.autoSaving')} arrow>
              <Box
                aria-label={t('common.autoSaving')}
                sx={{
                  width: 28,
                  height: 28,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '999px',
                  bgcolor: 'primary.main',
                  color: 'primary.contrastText'
                }}
              >
                <AutoSaveIcon fontSize="small" sx={{ fontSize: 15, animation: 'pulse 1.5s infinite' }} />
              </Box>
            </Tooltip>
          ) : showSaveError ? (
            <Tooltip title={tr('保存失败')} arrow>
              <Box
                aria-label={tr('保存失败')}
                sx={{
                  width: 28,
                  height: 28,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '999px',
                  bgcolor: 'error.main',
                  color: 'error.contrastText'
                }}
              >
                <ErrorIcon sx={{ fontSize: 16 }} />
              </Box>
            </Tooltip>
          ) : hasUnsavedChanges ? (
            <Tooltip title={t('common.editing')} arrow>
              <Box
                aria-label={t('common.editing')}
                sx={{
                  width: 28,
                  height: 28,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '999px',
                  bgcolor: (theme) => theme.palette.mode === 'dark'
                    ? 'rgba(96, 165, 250, 0.14)'
                    : 'rgba(59, 130, 246, 0.10)',
                  '@keyframes gentleBounce': {
                    '0%, 80%, 100%': {
                      transform: 'translateY(0)',
                      opacity: 0.45
                    },
                    '40%': {
                      transform: 'translateY(-2px)',
                      opacity: 1
                    }
                  }
                }}
              >
                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  {[0, 1, 2].map((index) => (
                    <Box
                      key={index}
                      sx={{
                        width: 4,
                        height: 4,
                        borderRadius: '50%',
                        bgcolor: 'primary.main',
                        opacity: 0.45,
                        animation: 'gentleBounce 1.2s ease-in-out infinite',
                        animationDelay: `${index * 0.14}s`,
                      }}
                    />
                  ))}
                </Box>
              </Box>
            </Tooltip>
          ) : lastSaved ? (
            <Tooltip title={t('common.lastSaved', { time: formatLastSaved(lastSaved) })} arrow>
              <Box
                aria-label={t('common.lastSaved', { time: formatLastSaved(lastSaved) })}
                sx={{
                  width: 28,
                  height: 28,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '999px',
                  bgcolor: (theme) => theme.palette.mode === 'dark'
                    ? 'rgba(16, 185, 129, 0.18)'
                    : 'rgba(16, 185, 129, 0.12)'
                }}
              >
                <CheckCircleIcon sx={{ fontSize: 15, color: 'success.main' }} />
              </Box>
            </Tooltip>
          ) : (
            <Tooltip title={t('common.newNote')} arrow>
              <Box
                aria-label={t('common.newNote')}
                sx={(theme) => ({
                  width: 28,
                  height: 28,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '999px',
                  bgcolor: theme.palette.mode === 'dark' ? 'rgba(157,157,165,0.12)' : 'rgba(22,22,24,0.055)'
                })}
              >
                <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'text.disabled' }} />
              </Box>
            </Tooltip>
          )}
        </Box>

        <Divider orientation="vertical" flexItem sx={{ mx: 0.25, opacity: 0.5 }} />

        <Box sx={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          '@media (max-width: 960px)': {
            gap: 0.75
          }
        }}>
          <TextField
            ref={titleRef}
            fullWidth
            variant="standard"
            placeholder={t('common.noteTitlePlaceholder')}
            value={title}
            onChange={handleTitleChange}
            onKeyDown={handleKeyDown}
            aria-label={t('common.noteTitlePlaceholder')}
            sx={{
              flex: '1 1 62%',
              minWidth: 120,
              '& .MuiInput-input': {
                fontSize: '1rem',
                fontWeight: 600,
                padding: '2px 0',
                maxWidth: '100%'
              },
              '& .MuiInput-input::placeholder': {
                opacity: 0.55,
              },
            }}
            slotProps={{
              input: {
                disableUnderline: true
              }
            }}
          />

          <Tooltip title={noteTags.length > 0 ? tr('管理标签') : tr('添加标签')}>
            <Button
              ref={tagButtonRef}
              disableRipple
              onClick={(event) => setTagAnchorEl(event.currentTarget)}
              sx={(theme) => ({
                flex: '0 0 auto',
                minWidth: 0,
                maxWidth: 156,
                height: 32,
                mr: 0.5,
                px: 1,
                gap: 0.5,
                borderRadius: '10px',
                textTransform: 'none',
                color: noteTags.length > 0 ? 'text.primary' : 'text.secondary',
                border: 'none',
                bgcolor: tagPopoverOpen ? theme.palette.action.selected : 'transparent',
                '&:hover': {
                  bgcolor: theme.palette.action.hover,
                },
                '@media (max-width: 960px)': {
                  maxWidth: 112,
                  px: 0.75,
                }
              })}
            >
              <Typography
                component="span"
                sx={{
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontSize: '0.75rem',
                  fontWeight: 650,
                  lineHeight: 1.3
                }}
              >
                {primaryTagLabel}
              </Typography>
              {hiddenTagCount > 0 && (
                <Box
                  component="span"
                  sx={(theme) => ({
                    flexShrink: 0,
                    px: 0.5,
                    py: '1px',
                    borderRadius: '999px',
                    fontSize: '0.65rem',
                    fontWeight: 750,
                    lineHeight: 1.2,
                    color: 'primary.main',
                    bgcolor: theme.palette.mode === 'dark' ? 'rgba(96,165,250,0.16)' : 'rgba(25,118,210,0.08)'
                  })}
                >
                  +{hiddenTagCount}
                </Box>
              )}
            </Button>
          </Tooltip>
        </Box>

        {/* 笔记类型切换 - 移到工具栏 */}
        <SegmentedControl
          ref={typeSwitchRef}
          ariaLabel={tr('笔记类型')}
          iconOnly={compactToolbar}
          value={noteType}
          onChange={handleNoteTypeChange}
          options={[
            { value: 'markdown', icon: ArticleIcon, label: 'Markdown' },
            { value: 'whiteboard', icon: WhiteboardIcon, label: tr('画布') },
          ]}
        />

        <Box sx={(theme) => ({
          display: 'flex', alignItems: 'center', gap: 0,
          flexShrink: 0,
          height: 32, boxSizing: 'border-box',
          p: '2px', borderRadius: '10px',
        })}>
          {inlineActions.slice(0, actionVisibleCount).map((action) => (
            <Box key={action.key} sx={{ mr: 0.5 }}>
              <Tooltip title={action.label}>
                <IconButton
                  onClick={action.onClick}
                  size="small"
                  sx={toolbarActionButtonSx(action.active)}
                >
                  {action.icon}
                </IconButton>
              </Tooltip>
            </Box>
          ))}

          <Box sx={{ mr: 0.5 }}>
            <Tooltip title={tr('更多操作')}>
              <IconButton
                disableRipple={false}
                centerRipple={false}
                ref={moreButtonRef}
                onClick={(e) => setActionMenuAnchor(e.currentTarget)}
                size="small"
                sx={toolbarActionButtonSx(Boolean(actionMenuAnchor))}
              >
                <MoreIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          </Box>

          <Menu
            anchorEl={actionMenuAnchor}
            open={Boolean(actionMenuAnchor)}
            onClose={() => setActionMenuAnchor(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          >
            {overflowActions.slice(0, overflowInlineCount).map(renderActionMenuItem)}
            {overflowInlineCount > 0 && <Divider />}
            {overflowActions.slice(overflowInlineCount).filter(action => action.key !== 'vault').map(renderActionMenuItem)}
            <MenuItem onClick={async () => {
              setActionMenuAnchor(null)
              try { await saveNow(); await flushEditorSaves(); setHistoryOpen(true) }
              catch (e) { notifyError(e.message || tr('请先保存当前内容')) }
            }}><ListItemIcon><HistoryOutlined fontSize="small" /></ListItemIcon><ListItemText>{tr('历史版本')}</ListItemText></MenuItem>
            {splitSourceMode && (
              <MenuItem onClick={() => { setActionMenuAnchor(null); toggleSplitScrollSync() }}>
                <ListItemIcon><ScrollSyncIcon fontSize="small" /></ListItemIcon>
                <ListItemText>{splitScrollSync ? tr('关闭分屏同步滚动') : tr('开启分屏同步滚动')}</ListItemText>
              </MenuItem>
            )}
            {noteType === 'markdown' && (
              <MenuItem onClick={handlePromoteAllTasks}>
                <ListItemIcon><PromoteTasksIcon fontSize="small" /></ListItemIcon>
                <ListItemText>{tr('把未完成的任务都加入待办')}</ListItemText>
              </MenuItem>
            )}
            {graphView && selectedNoteId && (
              <MenuItem onClick={openInGraph}>
                <ListItemIcon><GraphIcon fontSize="small" /></ListItemIcon>
                <ListItemText>{tr('在图谱中查看')}</ListItemText>
              </MenuItem>
            )}
            <MenuItem onClick={() => {
              setActionMenuAnchor(null)
              if (isFullscreen) {
                setFullscreenToolbarExpanded(false)
              } else if (isMinibarMode) {
                setMinibarToolbarExpanded(false)
              } else {
                setUserToolbarCollapsed(true)
              }
            }}>
              <ListItemIcon><CollapseToolbarIcon fontSize="small" /></ListItemIcon>
              <ListItemText>{t('notes.collapseToolbar')}</ListItemText>
            </MenuItem>
            {vaultAction && <Divider />}
            {vaultAction && renderActionMenuItem(vaultAction)}
          </Menu>
        </Box>
      </Paper>

      {/* AI 自动整理：加载 / 错误反馈条 */}
      {!toolbarsHidden && (() => {
        const st = aiAnnotateState[String(selectedNoteId)]
        if (!st) return null
        if (st.loading) {
          return (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                px: 1.5,
                py: 0.75,
                borderBottom: 1,
                borderColor: 'divider'
              }}
            >
              <FlotaAIIcon sx={{ fontSize: 16, opacity: 0.8 }} />
              <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{tr('AI 正在整理标题与标签…')}</Typography>
            </Box>
          )
        }
        if (st.error) {
          return (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                px: 1.5,
                py: 0.75,
                borderBottom: 1,
                borderColor: 'divider'
              }}
            >
              <ErrorIcon sx={{ fontSize: 16, color: 'error.main' }} />
              <Typography sx={{ fontSize: 12, color: 'error.main', flex: 1, minWidth: 0 }} noWrap>{tr('AI 整理失败：{0}', st.error)}</Typography>
              <PanelIconButton
                size="sm"
                title={tr('关闭')}
                onClick={() => setAiAnnotateState((prev) => {
                  const next = { ...prev }
                  delete next[String(selectedNoteId)]
                  return next
                })}
              >
                <CloseIcon />
              </PanelIconButton>
            </Box>
          )
        }
        return null
      })()}

      {/* AI 建议标题条 - 标题下方，点击采纳填入标题 */}
      {!toolbarsHidden && (() => {
        const suggested = aiTitleSuggestion[String(selectedNoteId)]
        if (!suggested) return null
        // 标题已被填写（用户已输入或采纳）则不再提示
        if (String(title || '').trim()) return null
        const dismiss = () => setAiTitleSuggestion((prev) => {
          const next = { ...prev }
          delete next[String(selectedNoteId)]
          return next
        })
        const accept = () => {
          handleTitleChange({ target: { value: suggested } })
          dismiss()
        }
        return (
          <Box
            sx={(theme) => ({
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              px: 1.5,
              py: 0.75,
              borderBottom: 1,
              borderColor: 'divider',
              ...glassSx(theme, 'bar'),
            })}
          >
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: 'text.disabled', letterSpacing: '0.04em', mr: 0.5, flexShrink: 0 }}>{tr('AI 建议标题')}</Typography>
            <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary', flex: 1, minWidth: 0 }} noWrap>
              {suggested}
            </Typography>
            <Chip
              label={tr('采纳')}
              size="small"
              onClick={accept}
              sx={(theme) => ({
                height: 24,
                fontSize: '0.75rem',
                color: theme.palette.primary.main,
                borderColor: alpha(theme.palette.primary.main, 0.5),
                bgcolor: alpha(theme.palette.primary.main, 0.06),
                '&:hover': { bgcolor: alpha(theme.palette.primary.main, 0.12) }
              })}
              variant="outlined"
            />
            <PanelIconButton size="sm" title={tr('关闭')} onClick={dismiss}>
              <CloseIcon />
            </PanelIconButton>
          </Box>
        )
      })()}

      {/* AI 建议标签条 - 标题下方常驻显示，点击采纳 */}
      {!toolbarsHidden && (() => {
        const list = (aiTagSuggestions[String(selectedNoteId)] || []).filter((s) => {
          const lower = String(s || '').toLowerCase()
          return !parseTags(tags).some((t) => t.toLowerCase() === lower)
        })
        if (list.length === 0) return null
        return (
          <Box
            sx={(theme) => ({
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 0.5,
              px: 1.5,
              py: 0.75,
              borderBottom: 1,
              borderColor: 'divider',
              ...glassSx(theme, 'bar'),
            })}
          >
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: 'text.disabled', letterSpacing: '0.04em', mr: 0.5 }}>{tr('AI 建议标签')}</Typography>
            {list.map((suggestion) => (
              <Chip
                key={suggestion}
                label={`+ ${suggestion}`}
                size="small"
                variant="outlined"
                onClick={() => {
                  const merged = [...parseTags(tags), suggestion]
                  handleTagsChange(formatTags(merged))
                  setAiTagSuggestions((prev) => {
                    const arr = (prev[String(selectedNoteId)] || []).filter((v) => v !== suggestion)
                    const next = { ...prev }
                    if (arr.length === 0) delete next[String(selectedNoteId)]
                    else next[String(selectedNoteId)] = arr
                    return next
                  })
                }}
                sx={(theme) => ({
                  height: 24,
                  fontSize: '0.75rem',
                  borderStyle: 'dashed',
                  color: theme.palette.primary.main,
                  borderColor: alpha(theme.palette.primary.main, 0.5),
                  bgcolor: alpha(theme.palette.primary.main, 0.06),
                  '&:hover': { bgcolor: alpha(theme.palette.primary.main, 0.12) }
                })}
              />
            ))}
          </Box>
        )
      })()}


      {/* 编辑区域 */}
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, position: 'relative' }}>
        {/* 独立窗口打开提示 */}
        {isOpenInStandaloneWindow && !isStandaloneMode && (
          <Alert severity="info" sx={{ m: 2, mb: 0 }}>
            {t('common.noteOpenInStandalone')}
          </Alert>
        )}
        {/* Markdown 编辑器。noteType 在加载笔记的 effect 里才跟上，打开画布的第一帧不要闪出空编辑器 */}
        {noteType === 'markdown' && persistedNoteType !== 'whiteboard' && (
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
            <Box
              sx={{
                display: toolbarsHidden ? 'none' : 'block',
              }}
            >
              <MarkdownToolbar
                sourceNote={notes.find(n => String(n.id) === String(selectedNoteId))}
                onInsert={handleMarkdownInsert}
                onBlockFormat={handleBlockFormat}
                disabled={!selectedNoteId || (editorMode === 'markdown' && viewMode === 'preview')}
                viewMode={editorMode === 'wysiwyg' ? null : viewMode}
                onViewModeChange={editorMode === 'wysiwyg' ? null : setViewMode}
                editor={wysiwygEditor}
                editorMode={editorMode}
                blockSelectActive={blockSelectActive}
                onToggleBlockSelect={() => wysiwygEditorRef.current?.toggleBlockSelect?.()}
              />
            </Box>
            {/* WYSIWYG 模式: 单一编辑器，无分屏/预览 */}
            {editorMode === 'wysiwyg' ? (
              <Box
                sx={{
                  flex: 1,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                  position: 'relative',
                }}
                onDragOver={handleDragOver}
                onDrop={async (e) => {
                  // 外层 onDrop 作为备用：TipTap 内部已处理大多数情况，
                  // 当图片文件拖入时与源码模式保持相同逻辑
                  const files = Array.from(e.dataTransfer?.files || [])
                  const imageFiles = files.filter(f => f.type.startsWith('image/'))
                  if (imageFiles.length === 0) return
                  // 如果 TipTap 内部已 preventDefault，外层不再重复将去
                  if (e.defaultPrevented) return
                  e.preventDefault()
                  e.stopPropagation()
                  // 计算鼠标落点对应的文档位置
                  let dropPos
                  try {
                    const view = wysiwygEditor?.view
                    const coords = view?.posAtCoords({ left: e.clientX, top: e.clientY })
                    if (coords) dropPos = coords.pos
                  } catch {
                    /* 边界异常，回退到当前光标 */
                  }
                  wysiwygEditorRef.current?.insertImageFiles(imageFiles, dropPos)
                }}
              >
                <Suspense fallback={<Box sx={{ flex: 1 }} />}>
                  <WYSIWYGEditor
                    ref={wysiwygEditorRef}
                    noteId={selectedNoteId}
                    content={content}
                    onEditorReady={setWysiwygEditor}
                    onBlockSelectModeChange={setBlockSelectActive}
                    onWikiLinkClick={handleWikiLinkClick}
                    onOpenAI={handleOpenAIFromSelection}
                    onChange={(newContent) => {
                      setContent(newContent)
                      setHasUnsavedChanges(true)
                      prevStateRef.current.content = newContent
                      debouncedSave()
                    }}
                    placeholder={t('common.startWriting')}
                  />
                </Suspense>
                {wordStatsBadge}
              </Box>
            ) : (
            /* Markdown 源码模式: 支持编辑/预览/分屏 */
            <Box
              sx={{
                flex: 1,
                display: 'flex',
                flexDirection: viewMode === 'split' ? 'row' : 'column',
                overflow: 'hidden',
                minHeight: 0
              }}
            >
              {/* 编辑面板 */}
              {(viewMode === 'edit' || viewMode === 'split') && (
                <Box
                  sx={{
                    flex: viewMode === 'split' ? 1 : 'auto',
                    p: 0,
                    borderRight: viewMode === 'split' ? 1 : 0,
                    borderColor: 'divider',
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    position: 'relative',
                    overflow: 'hidden',
                    ...paneEnterSx
                  }}
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                  onPaste={handlePaste}
                >
                  <TextField
                    ref={contentRef}
                    fullWidth
                    multiline
                    // 高度由下面的 CSS 撑满；给定 rows 用原生 textarea，长文打字时不再逐字量全文高度
                    rows={1}
                    variant="standard"
                    placeholder={t('common.startWritingMarkdown')}
                    value={content}
                    onChange={handleContentChange}
                    onKeyDown={handleKeyDown}
                    aria-label={t('common.startWritingMarkdown')}
                    slotProps={{
                      input: {
                        disableUnderline: true
                      }
                    }}
                    sx={{
                      flex: 1,
                      '& .MuiInput-root': {
                        height: '100%',
                        padding: 0
                      },
                      '& .MuiInput-input': {
                        fontSize: 'var(--flota-editor-font-size, 1rem)',
                        lineHeight: 1.6,
                        fontFamily: '"OPPOSans R", "OPPOSans", system-ui, -apple-system, sans-serif',
                        height: '100% !important',
                        overflow: 'auto !important',
                        padding: '16px 16px 44px', // 滚到底时最后一行在字数胶囊上方
                        boxSizing: 'border-box',
                        ...editorScrollbarSx,
                      },
                      // 防止超长无断词文本撑破布局；textarea 本身允许换行，但无空格长串会导致横向溢出
                      '& .MuiInputBase-inputMultiline': {
                        overflowWrap: 'anywhere',
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-wrap',
                        maxWidth: '100%',
                      },
                    }}
                  />
                  {wordStatsBadge}
                </Box>
              )}

              {/* 预览面板 */}
              {(viewMode === 'preview' || viewMode === 'split') && (
                <Box sx={{
                  position: 'relative',
                  flex: viewMode === 'split' ? 1 : 'auto',
                  height: viewMode === 'preview' ? '100%' : 'auto',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                  ...paneEnterSx,
                }}>
                  <MarkdownPreview
                    content={content}
                    onWikiLinkClick={handlePreviewWikiLink}
                    onTagClick={handlePreviewTag}
                    onContainerChange={setPreviewContainer}
                    sx={PREVIEW_PANE_SX}
                  />
                  {viewMode === 'preview' && wordStatsBadge}
                </Box>
              )}
            </Box>
            )}

            {/* 源码模式浮动面板 */}
            {editorMode === 'markdown' && (viewMode === 'edit' || viewMode === 'split') && (
              <AIAssistPanel textareaRef={contentRef} onInsert={handleMarkdownInsert} onOpenAI={handleOpenAIFromSelection} />
            )}

          </Box>
        )}

        {/* 画布编辑器 */}
        {persistedNoteType === 'whiteboard' && selectedNoteId && (
          <Box sx={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
            <Suspense fallback={<EditorFallback fullSize />}>
              <WhiteboardEditor
                noteId={selectedNoteId}
                isStandaloneMode={isStandaloneMode}
                onGetContent={(func) => setWhiteboardGetContentFunc(() => func)}
                onExportPNG={(func) => setWhiteboardExportFunc(() => func)}
              />
            </Suspense>
          </Box>
        )}
      </Box>

      <TagEditorPopover
        anchorEl={tagAnchorEl}
        onClose={() => setTagAnchorEl(null)}
        value={tags}
        onChange={handleTagsChange}
        placeholder={t('common.tagsPlaceholder')}
        noteContent={content}
        noteId={selectedNoteId}
      />

      <Popover
        open={relatedOpen}
        anchorEl={relatedAnchorEl}
        onClose={handleCloseRelatedContext}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        disableRestoreFocus
        slotProps={{
          paper: {
            sx: {
              mt: 0.25,
              width: 336,
              maxWidth: 'calc(100vw - 32px)',
              overflow: 'hidden',
            }
          }
        }}
      >
        {/* 笔记详情：类型与字数、创建时间（可修改）、修改时间、剪藏来源、标签 */}
        <NoteInfoSummary
          note={currentNote}
          noteType={noteType}
          wordCount={wordCount}
          tags={noteTags}
          lastSaved={lastSaved}
          onEditTags={(event) => setTagAnchorEl(event.currentTarget)}
          onClose={handleCloseRelatedContext}
        />

        <RelatedTodos references={todoReferences} loading={todoRecords.loading} error={todoRecords.error} />

        <RelatedContextPanel
          excludeTodos={todoReferences.tasks}
          embedded
          forceExpanded
          notes={notes}
          selectedNoteId={selectedNoteId}
          onSelectNote={(noteId) => {
            store.setSelectedNoteId(noteId)
            handleCloseRelatedContext()
          }}
          onOpenTodo={() => {
            store.setCurrentView?.('todo')
            handleCloseRelatedContext()
          }}
        />

        {/* 反向链接：只放在笔记详情里，不再挂在正文底部 */}
        {selectedNoteId && currentNote?.title && (
          <>
            <Divider sx={{ opacity: 0.7 }} />
            <BacklinksPanel
              embedded
              noteTitle={currentNote.title}
              currentNoteId={selectedNoteId}
            />
          </>
        )}

        {/* 未链接的提及（双链候选）：按当前笔记标题在全库扫描整词出现但未 [[]] 的笔记 */}
        {selectedNoteId && currentNote?.title && (
          <>
            <Divider sx={{ opacity: 0.7 }} />
            <UnlinkedMentionsPanel
              noteTitle={currentNote.title}
              currentNoteId={selectedNoteId}
            />
          </>
        )}
      </Popover>

      {/* 双链 hover 预览：编辑器/预览/反链/未链接提及里的所有 a[data-wiki-target] 都会触发 */}
      <WikiLinkHoverPreview />

      {/* 保存成功提示 */}
      <Snackbar
        open={showSaveSuccess}
        autoHideDuration={2000}
        onClose={() => setShowSaveSuccess(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert severity="success" onClose={() => setShowSaveSuccess(false)}>
          {t('common.noteSaved')}
        </Alert>
      </Snackbar>

      {/* 保存失败提示 */}
      <Snackbar
        open={showSaveError}
        autoHideDuration={5000}
        onClose={() => setShowSaveError(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert severity="error" onClose={() => setShowSaveError(false)}>
          {saveErrorMessage || tr('保存失败，请重试')}
        </Alert>
      </Snackbar>

      {/* Wiki 链接错误提示 */}
      <Snackbar
        open={!!wikiLinkError}
        autoHideDuration={3000}
        onClose={() => setWikiLinkError('')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="warning" onClose={() => setWikiLinkError('')}>
          {wikiLinkError}
        </Alert>
      </Snackbar>

      {/* 导出结果提示 */}
      <Snackbar
        open={exportNotice.open}
        autoHideDuration={exportNotice.severity === 'error' ? 5000 : 3000}
        onClose={() => setExportNotice((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          severity={exportNotice.severity}
          onClose={() => setExportNotice((prev) => ({ ...prev, open: false }))}
          sx={{ maxWidth: 420, wordBreak: 'break-all' }}
        >
          {exportNotice.message}
        </Alert>
      </Snackbar>

      {/* 笔记类型转换确认对话框 */}
      <NoteTypeConversionDialog
        open={conversionDialogOpen}
        onClose={handleConversionConfirm}
        conversionType={
          noteType === 'markdown' && pendingNoteType === 'whiteboard'
            ? 'markdown-to-whiteboard'
            : 'whiteboard-to-markdown'
        }
        noteTitle={title}
        loading={aiConvertLoading}
        loadingText={aiConvertStep}
      />

      {historyOpen && <NoteHistoryDialog key={selectedNoteId} noteId={selectedNoteId} onClose={() => setHistoryOpen(false)} onRestored={async (freshNote) => {
        applyFreshNoteSnapshot(freshNote)
        if (standaloneContext?.loadNote) await standaloneContext.loadNote(selectedNoteId)
        else await useStore.getState().loadNotes()
      }} />}

      {isStandaloneMode && (
        <AICommandCenter
          open={standaloneAICommandCenterOpen}
          onClose={() => setStandaloneAICommandCenterOpen(false)}
          portalContainer={editorContainerRef.current}
          notesOverride={notes}
          selectedNoteIdOverride={selectedNoteId}
          updateNoteOverride={updateNote}
          loadNotesOverride={standaloneContext?.loadNote ? () => standaloneContext.loadNote(selectedNoteId) : undefined}
          positionPersistKey="flota.aiCommandCenter.standalone.position"
        />
      )}

      {isStandaloneMode && noteType !== 'whiteboard' && (
        <NoteNavigator
          open={standaloneNoteNavigatorOpen}
          onClose={() => setStandaloneNoteNavigatorOpen(false)}
          portalContainer={editorContainerRef.current}
          noteId={selectedNoteId}
          noteContent={content}
          noteContainerRef={editorContainerRef}
          positionPersistKey="flota.noteNavigator.standalone.position"
        />
      )}

    </Box>
  )
}

export default NoteEditor
