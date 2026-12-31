import { tr } from './utils/tr.ts'
import React, { useEffect, useState, lazy, Suspense, useCallback, useRef, useMemo } from 'react'
import ReactDOM from 'react-dom/client'
import * as MaterialUI from '@mui/material'
import { CacheProvider } from '@emotion/react'
import createCache from '@emotion/cache'
import {
  ThemeProvider,
  CssBaseline,
  Box,
  useMediaQuery,
  Dialog,
  DialogTitle,
  DialogContent,
  IconButton,
  CircularProgress
} from '@mui/material'
import {
  Restore as RestoreIcon,
  DeleteForever as DeleteForeverIcon,
  CheckCircle as CheckCircleIcon,
  Close as CloseIcon
} from './components/common/AppIcons'
import { useStore } from './store/useStore'
import { applyHoliday } from './utils/holiday.ts'
import { getVisibleNoteId } from './utils/aiCore/uiLocation'
import { useShallow } from 'zustand/react/shallow'
import { usePluginViewByNavId } from './store/usePluginViews'
import { createAppTheme } from './styles/theme'
import { generatePatternCSS } from './utils/patternStyles'
import { PANE_GAP, paneOpacity, liquidGlassSx, paneBackgroundSx } from './styles/paneStyles'
import { initI18n } from './utils/i18n'
import { usePluginIcons } from './plugins/pluginIcons'
import Toolbar from './components/layout/Toolbar'
import NoteEditor from './components/editor/NoteEditor'
import { TrashNotePreview } from './components/notes/TrashView'
import { usePageTitle, useSyncDocumentTitle } from './utils/pageTitle'
import { useAISessionSync } from './hooks/useAISessionSync'
import { usePrefsStore, useApplyEditorPrefs, useRememberedState } from './store/usePrefsStore'
import WidgetHomeView from './components/widgets/WidgetHomeView'
import WidgetProbeHost from './components/widgets/WidgetProbeHost'
import { openWidgetHome, parseWidgetViewId } from './store/useWidgetStore'
import { useHomeStore, isRestorableView } from './store/useHomeStore'
import Sidebar from './components/layout/Sidebar'
import MultiSelectToolbar from './components/layout/MultiSelectToolbar'
import TagSelectionDialog from './components/layout/TagSelectionDialog'
import DragAnimationProvider from './components/common/DragAnimationProvider'
import TodoReferenceDialogs from './components/todos/TodoReferenceDialogs'
import TodoEditDialog from './components/todos/TodoEditDialog'
import CreateTodoModal from './components/todos/CreateTodoModal'
import CommandPalette from './components/layout/CommandPalette'
import AICommandCenter from './components/ai/AICommandCenter'
import NoteNavigator from './components/editor/NoteNavigator'
import { ErrorProvider } from './components/common/ErrorProvider'
import logger from './utils/logger'
import { confirmAction, notifyWithAction, reportResult } from './utils/notify'
import { ABOUT_TAB } from './components/settings/settingsCategories'
import { deleteTodosWithUndo, offerNoteUndo } from './utils/undoableDelete'
import { isReleaseBlocked } from './utils/releaseGuard'
import { hasRunningGenerationTask } from './utils/aiCore/generationTask'

// 懒加载非首屏组件，减少初始bundle大小
const TodoView = lazy(() => import('./components/todos/TodoView'))
const CalendarView = lazy(() => import('./components/notes/CalendarView'))
const TimelineView = lazy(() => import('./components/notes/TimelineView'))
const Settings = lazy(() => import('./components/settings/Settings'))
const PluginStore = lazy(() => import('./components/plugins/PluginStore'))
const VaultView = lazy(() => import('./components/vault/VaultView'))
const SecondarySidebar = lazy(() => import('./components/layout/SecondarySidebar'))
const Profile = lazy(() => import('./components/settings/Profile'))
const AIChatView = lazy(() => import('./components/ai/AIChatView'))
const ConflictResolutionDialog = lazy(() => import('./components/sync/ConflictResolutionDialog'))
const OnboardingTour = lazy(() => import('./components/common/OnboardingTour'))
const WhatsNew = lazy(() => import('./components/common/WhatsNew'))
const StarPrompt = lazy(() => import('./components/common/StarPrompt'))

// 加载指示器组件
// 多数懒加载几十毫秒就好，转圈延后出现，避免一闪而过
const LoadingFallback = () => (
  <Box display="flex" justifyContent="center" alignItems="center" height="100%">
    <CircularProgress size={28} sx={{ opacity: 1, '& svg': { animation: 'flota-fade-in 160ms 200ms backwards' } }} />
  </Box>
)

import { refreshTodoReferences } from './hooks/useTodoReferences'
import { createTodo as createTodoAPI } from './api/todoAPI'
import TimeZoneUtils from './utils/timeZoneUtils'
import { subscribePluginEvents, subscribePluginUiRequests, subscribePluginWindowRequests, loadPluginFile, executePluginCommand } from './api/pluginAPI'
import { injectUIBridge } from './utils/pluginUIBridge'
import themeManager from './utils/pluginThemeManager'
import { PluginNotificationListener } from './utils/PluginNotificationListener'
import WebReminders from './components/todos/WebReminders'
import { isWeb } from './utils/isWeb'
import shortcutManager from './utils/ShortcutManager'
import { showOpenExternalFileDialog } from './utils/externalFiles'
import { reportVaultInUse } from './utils/vaultPresence'
import { notifyAINoteIdsUpdated } from './utils/aiCore/noteRefresh'

// 有二级侧栏的页面：标题栏上显示收起按钮
const LIST_PANE_VIEWS = new Set(['notes', 'todo', 'calendar', 'timeline', 'settings', 'plugins', 'ai'])

function App() {
  const { theme, primaryColor, loadNotes, currentView, initializeSettings, setCurrentView, createNote, batchDeleteNotes, batchCompleteTodos, batchRestoreNotes, batchPermanentDeleteNotes, getAllTags, batchSetTags, selectedNoteId, setSelectedNoteId, updateNoteInList, aiDeleteConvs, aiCommandCenterEnabled, aiCommandCenterOpen, setAiCommandCenterOpen, noteNavigatorOpen, setNoteNavigatorOpen, maskOpacity, backgroundPattern, patternOpacity, wallpaperPath } = useStore(useShallow((state) => ({
    theme: state.theme,
    primaryColor: state.primaryColor,
    loadNotes: state.loadNotes,
    currentView: state.currentView,
    initializeSettings: state.initializeSettings,
    setCurrentView: state.setCurrentView,
    createNote: state.createNote,
    batchDeleteNotes: state.batchDeleteNotes,
    batchCompleteTodos: state.batchCompleteTodos,
    batchRestoreNotes: state.batchRestoreNotes,
    batchPermanentDeleteNotes: state.batchPermanentDeleteNotes,
    getAllTags: state.getAllTags,
    batchSetTags: state.batchSetTags,
    selectedNoteId: state.selectedNoteId,
    setSelectedNoteId: state.setSelectedNoteId,
    updateNoteInList: state.updateNoteInList,
    aiDeleteConvs: state.aiDeleteConvs,
    aiCommandCenterEnabled: state.aiCommandCenterEnabled,
    aiCommandCenterOpen: state.aiCommandCenterOpen,
    setAiCommandCenterOpen: state.setAiCommandCenterOpen,
    noteNavigatorOpen: state.noteNavigatorOpen,
    setNoteNavigatorOpen: state.setNoteNavigatorOpen,
    maskOpacity: state.maskOpacity,
    backgroundPattern: state.backgroundPattern,
    patternOpacity: state.patternOpacity,
    wallpaperPath: state.wallpaperPath,
  })))
  const currentPluginView = usePluginViewByNavId(currentView)

  // 当用户处于某个插件视图、但插件被禁用/卸载导致视图消失时，自动切回笔记
  useEffect(() => {
    if (currentView === 'graph' && !currentPluginView) {
      setCurrentView('notes')
    }
  }, [currentView, currentPluginView, setCurrentView])
  const refreshPluginCommands = useStore((state) => state.refreshPluginCommands)
  const addPluginCommand = useStore((state) => state.addPluginCommand)
  const removePluginCommand = useStore((state) => state.removePluginCommand)
  const setAppVersion = useStore((state) => state.setAppVersion)
  const checkForUpdates = useStore((state) => state.checkForUpdates)
  const [appReady, setAppReady] = useState(false)
  const [secondarySidebarOpen, setSecondarySidebarOpen] = useRememberedState('sidebarDefault', 'sidebarLastOpen')
  const [compactSidebarOpen, setCompactSidebarOpen] = useState(false)
  const selectedSettingsTab = useStore(state => state.settingsTabValue)
  const activeConversationId = useStore(state => state.aiActiveConvId)
  // 回收站开关放在 store 里：标题栏要显示「回收站」
  const showDeleted = useStore((state) => state.noteTrashOpen)
  const setShowDeleted = useStore((state) => state.setNoteTrashOpen)
  useSyncDocumentTitle(usePageTitle())
  // AI 会话由主进程持有，这里订阅它的广播（会话内容、生成中的草稿）
  useAISessionSync()
  useApplyEditorPrefs()
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [aiCommandCenterPortalContainer, setAiCommandCenterPortalContainer] = useState(null)

  // TODO视图相关状态
  const [todoViewMode, setTodoViewMode] = useRememberedState('todoDefaultView', 'todoLastView')
  const [todoShowCompleted, setTodoShowCompleted] = useRememberedState('todoShowCompleted', 'todoLastShowCompleted')
  const [selectedTodo, setSelectedTodo] = useState(null)
  const [showTodoCreateForm, setShowTodoCreateForm] = useState(false)
  // 关闭时先让弹窗淡出，退场结束再卸载
  const [createTodoMounted, setCreateTodoMounted] = useState(false)
  if (showTodoCreateForm && !createTodoMounted) setCreateTodoMounted(true)
  const todoSortBy = usePrefsStore((state) => state.todoSortBy) || 'priority'
  const setTodoSortBy = (value) => usePrefsStore.getState().setPref('todoSortBy', value)
  const [initialTodoData, setInitialTodoData] = useState(null) // 用于预设初始todo数据

  // 初始todo状态定义
  // 设置 → 待办 → 新建待办默认截止：今天
  const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const initialTodoState = {
    content: '',
    description: '',
    is_important: false,
    is_urgent: false,
    due_date: usePrefsStore.getState().todoDefaultDue === 'today' ? todayKey() : '',
    due_time: '',
    repeat_type: 'none',
    repeat_interval: 1,
    repeat_days: '',
    tags: ''
  };

  const [newTodo, setNewTodo] = useState(initialTodoState);

  // 日历视图相关状态
  const [calendarCurrentDate, setCalendarCurrentDate] = useState(new Date())

  // 点击组件的通知或定时提醒：打开对应实例
  useEffect(() => window.electronAPI?.widgets?.onOpenInstance?.(({ widgetId, instanceId } = {}) => {
    if (widgetId) openWidgetHome(widgetId, instanceId || null)
  }), [])

  // 暴露正在显示的笔记给主进程（AI 工具兜底用）；不在笔记页时为 null
  const visibleNoteId = useStore(getVisibleNoteId)
  useEffect(() => reportVaultInUse(), [])

  useEffect(() => { window.__flotaVisibleNoteId = visibleNoteId }, [visibleNoteId])
  // 桌面卡片被点击：打开对应页面（与首页卡片点击去往的地方一致）
  useEffect(() => window.electronAPI?.widgets?.onOpenView?.((target = {}) => {
    const store = useStore.getState()
    if (target.pluginStore) return store.openPluginStore?.({ type: 'plugin', tab: 'installed' })
    if (target.filterBy) store.setTodoNavigationRequest?.({ filterBy: target.filterBy, viewMode: 'focus', showCompleted: false })
    if (target.view === 'settings' && Number.isInteger(target.settingsTab)) {
      store.setSettingsTabValue(target.settingsTab)
    }
    if (target.view) store.setCurrentView?.(target.view)
  }), [])

  // 定时任务的通知被点击：打开这条任务的对话
  useEffect(() => window.electronAPI?.ai?.onOpenConversation?.(async ({ conversationId } = {}) => {
    if (!conversationId) return
    const store = useStore.getState()
    await store.loadAiConversations?.()
    useStore.setState({ aiActiveConvId: conversationId })
    store.setCurrentView?.('ai')
  }), [])

  // 对话智能体提交画布时，主进程调用它用真实排版引擎试渲染（按需加载，不影响首屏）
  useEffect(() => {
    window.__flotaCanvasCheck = (payload) => import('./utils/diagrams/canvasCheck').then(m => m.checkCanvasProposal(payload))
    window.__flotaWidgetCheck = (payload) => import('./utils/widgets/widgetCheck').then(m => m.checkWidgetDraft(payload))
    return () => { delete window.__flotaCanvasCheck; delete window.__flotaWidgetCheck }
  }, [])
  const [selectedDate, setSelectedDate] = useState(null)
  const [calendarShowCompleted, setCalendarShowCompleted] = useState(false)
  const [calendarViewMode, setCalendarViewMode] = useRememberedState('calendarDefaultView', 'calendarLastView') // 'todos', 'notes', 'focus'

  // 日历视图模式变化处理（带调试）
  const handleCalendarViewModeChange = useCallback((mode) => {
    logger.log('Calendar view mode changing from', calendarViewMode, 'to', mode);
    setCalendarViewMode(mode);
  }, [calendarViewMode])

  // 多选状态管理
  const [multiSelectState, setMultiSelectState] = useState({
    isActive: false,
    selectedIds: [],
    selectedCount: 0,
    totalCount: 0,
    itemType: ''
  })

  // 插件窗口状态
  const [pluginWindow, setPluginWindow] = useState(null)
  const pluginIcons = usePluginIcons(Boolean(pluginWindow))

  // 存储当前多选实例的引用
  const [currentMultiSelectRef, setCurrentMultiSelectRef] = useState(null)

  // 待办事项刷新触发器
  const [todoRefreshTrigger, setTodoRefreshTrigger] = useState(0)
  const [calendarRefreshTrigger, setCalendarRefreshTrigger] = useState(0)
  const [hasOpenedAI, setHasOpenedAI] = useState(false)
  const appUpdateCheckedRef = useRef(false)
  const handleTodoDialogClose = () => setSelectedTodo(null)
  const handleTodoUpdated = () => {
    refreshTodoReferences()
    setTodoRefreshTrigger(prev => prev + 1)
    setCalendarRefreshTrigger(prev => prev + 1)
  }

  useEffect(() => {
    if (currentView === 'ai') {
      setHasOpenedAI(true)
    }
  }, [currentView])

  useEffect(() => {
    const syncNoteEditorFullscreen = () => {
      const fullscreenElement = document.fullscreenElement
      setAiCommandCenterPortalContainer(
        fullscreenElement?.getAttribute?.('data-flota-note-editor') === 'true'
          ? fullscreenElement
          : null
      )
    }

    syncNoteEditorFullscreen()
    document.addEventListener('fullscreenchange', syncNoteEditorFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncNoteEditorFullscreen)
  }, [])

  // 永久删除确认状态
  const [permanentDeleteConfirm, setPermanentDeleteConfirm] = useState(false)

  // 标签选择对话框状态
  const [tagSelectionDialogOpen, setTagSelectionDialogOpen] = useState(false)
  const [selectedNotesForTagging, setSelectedNotesForTagging] = useState([])

  // 同步冲突解决对话框状态
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false)
  const [currentConflict, setCurrentConflict] = useState(null)

  // 解析实际显示的主题（保持用户偏好 'system' 不变，仅用于渲染）
  const resolveDisplayTheme = (pref) => {
    if (pref === 'system') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    }
    return pref === 'dark' ? 'dark' : 'light'
  }
  const [resolvedTheme, setResolvedTheme] = useState(() => resolveDisplayTheme(theme))

  const appTheme = useMemo(
    () => createAppTheme(resolvedTheme, primaryColor, { onWallpaper: backgroundPattern === 'custom' && Boolean(wallpaperPath) }),
    [resolvedTheme, primaryColor, backgroundPattern, wallpaperPath]
  )

  const canShowNoteNavigator = currentView === 'notes' && Boolean(selectedNoteId)
  useEffect(() => {
    if (noteNavigatorOpen && !canShowNoteNavigator) setNoteNavigatorOpen(false)
  }, [canShowNoteNavigator, noteNavigatorOpen, setNoteNavigatorOpen])

  // 只在大纲打开时订阅正文：订阅整个笔记列表的话，每次自动保存整个应用都要重新渲染
  const noteNavigatorContent = useStore((state) => state.noteNavigatorOpen
    ? state.notes.find(n => n.id === state.selectedNoteId)?.content || ''
    : '')

  // 让 CSS 可以基于真实主题模式做分支（例如 hljs 暗色高亮覆盖）
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme)
  }, [resolvedTheme])

  const isMobile = useMediaQuery(appTheme.breakpoints.down('md'))
  const visibleSecondarySidebar = isMobile ? compactSidebarOpen : secondarySidebarOpen
  const toggleSecondarySidebar = useCallback(() => {
    if (isMobile) setCompactSidebarOpen(open => !open)
    else setSecondarySidebarOpen(open => !open)
  }, [isMobile])
  const closeSecondarySidebar = () => {
    setCompactSidebarOpen(false)
    if (!isMobile) setSecondarySidebarOpen(false)
  }
  // 窄窗的临时抽屉不覆盖桌面布局偏好；选中内容后让出阅读空间。
  useEffect(() => { setCompactSidebarOpen(false) }, [isMobile, currentView, selectedNoteId, selectedSettingsTab, activeConversationId])
  useEffect(() => {
    if (!isMobile || !compactSidebarOpen) return
    const dismiss = event => { if (event.key === 'Escape') setCompactSidebarOpen(false) }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [isMobile, compactSidebarOpen])
  const paneOpacityValue = paneOpacity(maskOpacity, backgroundPattern)

  // 主题壁纸 - 注入/更新背景花纹CSS
  useEffect(() => {
    const styleId = 'flota-background-pattern'
    let styleEl = document.getElementById(styleId)

    if (backgroundPattern === 'none' || !backgroundPattern) {
      if (styleEl) styleEl.remove()
      return
    }

    const css = generatePatternCSS(backgroundPattern, primaryColor, patternOpacity, wallpaperPath, resolvedTheme)
    if (!css) {
      if (styleEl) styleEl.remove()
      return
    }

    if (!styleEl) {
      styleEl = document.createElement('style')
      styleEl.id = styleId
      document.head.appendChild(styleEl)
    }
    styleEl.textContent = css
    return () => { styleEl?.remove() }
  }, [backgroundPattern, primaryColor, patternOpacity, wallpaperPath, resolvedTheme])

  // 暴露插件API到全局对象（用于调试和测试）
  useEffect(() => {
    if (!window.FlotaPlugin) {
      window.FlotaPlugin = {
        executeCommand: executePluginCommand
      }
    }
  }, [])

  // 当用户手动切换主题偏好时，同步更新 resolvedTheme
  useEffect(() => {
    setResolvedTheme(resolveDisplayTheme(theme))
  }, [theme])

  // 监听系统主题变化 - 只更新 resolvedTheme，不改变用户的偏好设置
  useEffect(() => {
    if (!window.electronAPI?.ipcRenderer) return

    const handleSystemThemeChange = (_, data) => {
      if (theme === 'system') {
        setResolvedTheme(data.shouldUseDarkColors ? 'dark' : 'light')
      }
    }

    window.electronAPI.ipcRenderer.on('system-theme-changed', handleSystemThemeChange)
    return () => {
      window.electronAPI.ipcRenderer.removeAllListeners('system-theme-changed')
    }
  }, [theme])

  // 处理初始todo数据变化
  useEffect(() => {
    if (initialTodoData) {
      setNewTodo({ ...initialTodoState, ...initialTodoData });
    } else {
      setNewTodo(initialTodoState);
    }
  }, [initialTodoData]);

  // AI 工具在主进程直接改了笔记：更新列表，并让正在打开的笔记立即显示新内容（无需重新进入笔记）
  useEffect(() => {
    const unsubscribe = window.electronAPI?.ai?.onNotesChanged?.((changedNotes) => {
      if (!Array.isArray(changedNotes) || changedNotes.length === 0) return
      useStore.getState().upsertNotesFromMain?.(changedNotes)
      notifyAINoteIdsUpdated(changedNotes.map((note) => note.id))
    })
    return () => unsubscribe?.()
  }, [])

  // 主进程新建的笔记（MCP、插件等）：并入列表；渲染层自己创建的会按 id 合并，不会重复
  useEffect(() => {
    const unsubscribe = window.electronAPI?.notes?.onNoteCreated?.((note) => {
      if (note?.id) useStore.getState().upsertNotesFromMain?.([note])
    })
    return () => unsubscribe?.()
  }, [])

  // 浏览器扩展等外部来源剪藏的新笔记：并入列表
  useEffect(() => {
    const unsubscribe = window.electronAPI?.clipper?.onClipped?.((payload) => {
      if (payload?.note) useStore.getState().upsertNotesFromMain?.([payload.note])
    })
    return () => unsubscribe?.()
  }, [])

  useEffect(() => {
    const unsubscribe = window.electronAPI?.notes?.onNoteDeleted?.(async ({ id, source }) => {
      if (source !== 'ai-undo' && source !== 'discard-blank') return
      await useStore.getState().loadNotes({ ifChanged: true })
      const state = useStore.getState()
      if (state.selectedNoteId === id) state.setSelectedNoteId(null)
      await state.loadTrash()
    })
    return () => unsubscribe?.()
  }, [])

  // 监听来自独立窗口的笔记更新（实现同步）
  useEffect(() => {
    if (!window.electronAPI?.notes?.onNoteUpdated) return

    const handleNoteUpdate = (updatedNote) => {
      logger.log('接收到笔记更新事件:', updatedNote)
      // 使用局部更新而不是重新加载整个列表，避免不必要的排序
      if (updatedNote && updatedNote.id) {
        updateNoteInList(updatedNote)
      }
    }

    const unsubscribe = window.electronAPI.notes.onNoteUpdated(handleNoteUpdate)

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe()
      }
    }
  }, [updateNoteInList])

  useEffect(() => {
    refreshPluginCommands()
  }, [refreshPluginCommands])

  // 启动页面：设置 → 通用 → 启动时打开（「上次离开时的页面」会记住最后所在的主页面）
  useEffect(() => {
    const { startupView, lastView } = useHomeStore.getState()
    const target = startupView === 'last' ? lastView : startupView
    if (isRestorableView(target) && target !== useStore.getState().currentView) setCurrentView(target)
    return useStore.subscribe((state, prev) => {
      if (state.currentView !== prev.currentView) useHomeStore.getState().setLastView(state.currentView)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const unsubscribe = window.electronAPI?.sync?.onSyncComplete?.(async () => {
      await initializeSettings()
      initI18n(useStore.getState().language)
    })
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [initializeSettings])

  // 监听视图切换，只在切换到笔记视图时重新加载并排序笔记列表
  useEffect(() => {
    if (currentView === 'notes') {
      logger.log('[App] 切换到笔记视图，重新加载笔记列表');
      loadNotes({ ifChanged: true });
      // 回收站数量用于工具栏按钮上的提示点和首页统计
      useStore.getState().loadTrash();
    }
  }, [currentView, loadNotes]);

  // 监听视图切换，自动退出多选模式
  useEffect(() => {
    // 当切换功能区时，退出多选状态
    if (currentMultiSelectRef) {
      currentMultiSelectRef.exitMultiSelectMode();
    }
  }, [currentView]);

  // 监听命令面板快捷键
  useEffect(() => {
    let mounted = true

    const isShortcutMatch = (event, shortcut) => {
      if (!shortcut) return false

      const parts = shortcut.split('+').map((part) => part.trim()).filter(Boolean)
      if (parts.length === 0) return false

      const mainKey = parts[parts.length - 1].toLowerCase()
      const modifiers = parts.slice(0, -1).map((part) => part.toLowerCase())
      const wantsCtrlOrMeta = modifiers.includes('cmdorctrl')
      const wantsCtrl = modifiers.includes('ctrl') || modifiers.includes('control')
      const wantsMeta = modifiers.includes('cmd') || modifiers.includes('command') || modifiers.includes('meta')
      const wantsAlt = modifiers.includes('alt')
      const wantsShift = modifiers.includes('shift')

      if (wantsCtrlOrMeta) {
        if (!(event.ctrlKey || event.metaKey)) return false
      } else {
        if (wantsCtrl !== event.ctrlKey) return false
        if (wantsMeta !== event.metaKey) return false
      }
      if (wantsAlt !== event.altKey) return false
      if (wantsShift !== event.shiftKey) return false

      return event.key.toLowerCase() === mainKey
    }

    const handleKeyDown = (e) => {
      const shortcuts = shortcutManager.shortcuts || {}
      const aiShortcut = shortcuts['panels.aiCommandCenter']?.currentKey
      const commandPaletteShortcut = shortcuts['panels.commandPalette']?.currentKey
      const noteNavigatorShortcut = shortcuts['panels.noteNavigator']?.currentKey

      if (
        aiCommandCenterEnabled &&
        isShortcutMatch(e, aiShortcut)
      ) {
        e.preventDefault()
        setAiCommandCenterOpen(!aiCommandCenterOpen)
      } else if (isShortcutMatch(e, noteNavigatorShortcut)) {
        e.preventDefault()
        setNoteNavigatorOpen(!noteNavigatorOpen)
      } else if (isShortcutMatch(e, commandPaletteShortcut)) {
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
      }
    }

    const initializeShortcuts = async () => {
      await shortcutManager.initialize()
      if (!mounted) return
      window.addEventListener('keydown', handleKeyDown)
    }

    initializeShortcuts()

    return () => {
      mounted = false
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [aiCommandCenterEnabled, aiCommandCenterOpen, noteNavigatorOpen, setNoteNavigatorOpen])

  useEffect(() => {
    const unsubscribe = subscribePluginEvents((event) => {
      if (!event) return

      logger.log('[App] 收到插件事件:', event.type, event)

      if (event.type === 'command-registered' && event.command && event.pluginId) {
        const surfaces = Array.isArray(event.command.surfaces)
          ? event.command.surfaces
            .map((surface) => (typeof surface === 'string' ? surface.trim() : ''))
            .filter(Boolean)
          : []

        addPluginCommand({
          pluginId: event.pluginId,
          pluginName: event.plugin?.manifest?.name || event.plugin?.id || event.pluginId,
          commandId: event.command.id,
          title: event.command.title || event.command.id,
          description: event.command.description || '',
          icon: event.command.icon || null,
          shortcut: event.command.shortcut || null,
          shortcutBinding: event.command.shortcutBinding || null,
          surfaces,
          raw: event.command
        })
        return
      }

      if (event.type === 'command-unregistered' && event.commandId && event.pluginId) {
        removePluginCommand(event.pluginId, event.commandId)
        return
      }

      // 处理主题样式事件
      if (event.type === 'plugin:theme-register-style') {
        const { pluginId, styleId, css, priority } = event
        if (pluginId && styleId && css !== undefined) {
          themeManager.registerStyle(pluginId, styleId, css, priority || 0)
          logger.log(`[App] 已注册插件主题样式: ${pluginId}/${styleId}`)
        }
        return
      }

      if (event.type === 'plugin:theme-unregister-style') {
        const { pluginId, styleId } = event
        if (pluginId && styleId) {
          themeManager.unregisterStyle(pluginId, styleId)
          logger.log(`[App] 已移除插件主题样式: ${pluginId}/${styleId}`)
        }
        return
      }

      if (event.type === 'plugin:theme-update-style') {
        const { pluginId, styleId, css, priority } = event
        if (pluginId && styleId && css !== undefined) {
          themeManager.updateStyle(pluginId, styleId, css, priority)
          logger.log(`[App] 已更新插件主题样式: ${pluginId}/${styleId}`)
        }
        return
      }

      if (['installed', 'uninstalled', 'enabled', 'disabled', 'ready', 'error', 'stopped'].includes(event.type)) {
        refreshPluginCommands()

        // 插件卸载时清理其主题样式
        if (event.type === 'uninstalled' && event.pluginId) {
          themeManager.unregisterAllStyles(event.pluginId)
        }
      }
    })

    return () => {
      unsubscribe && unsubscribe()
    }
  }, [addPluginCommand, removePluginCommand, refreshPluginCommands])

  // 监听同步冲突事件
  useEffect(() => {
    if (!window.electronAPI?.sync?.onConflictDetected) return

    const handleConflict = (conflict) => {
      logger.log('[App] 检测到同步冲突:', conflict)
      setCurrentConflict(conflict)
      setConflictDialogOpen(true)
    }

    const unsubscribe = window.electronAPI.sync.onConflictDetected(handleConflict)

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe()
      }
    }
  }, [])

  // 处理冲突解决
  const handleConflictResolve = async (resolution) => {
    if (!currentConflict) return

    try {
      await window.electronAPI.sync.resolveConflict(currentConflict.conflictId, resolution)
      logger.log('[App] 冲突已解决:', resolution)
      setConflictDialogOpen(false)
      setCurrentConflict(null)
    } catch (error) {
      console.error('[App] 冲突解决失败:', error)
      // 可以在这里显示错误提示
    }
  }

  // 处理冲突取消
  const handleConflictCancel = async () => {
    if (!currentConflict) return

    try {
      await window.electronAPI.sync.resolveConflict(currentConflict.conflictId, 'cancel')
      logger.log('[App] 用户取消冲突解决')
      setConflictDialogOpen(false)
      setCurrentConflict(null)
    } catch (error) {
      console.error('[App] 取消冲突解决失败:', error)
    }
  }

  // 创建新待办事项
  const handleCreateTodo = async (snapshot = newTodo) => {
    try {
      // 使用TimeZoneUtils转换日期时间为UTC
      const dueDateUTC = TimeZoneUtils.toUTC(snapshot.due_date, snapshot.due_time);

      logger.log('[App] 创建待办事项:');
      logger.log('  - 本地日期:', snapshot.due_date);
      logger.log('  - 本地时间:', snapshot.due_time);
      logger.log('  - UTC时间:', dueDateUTC);

      await createTodoAPI({
        content: snapshot.content,
        description: snapshot.description, // 添加 description 字段
        is_important: snapshot.is_important,
        is_urgent: snapshot.is_urgent,
        due_date: dueDateUTC,
        tags: snapshot.tags,
        repeat_type: snapshot.repeat_type,
        repeat_interval: snapshot.repeat_interval,
        repeat_days: snapshot.repeat_days
      });

      setNewTodo(initialTodoState);
      setShowTodoCreateForm(false);
      setInitialTodoData(null);

      // 刷新相关数据
      setTodoRefreshTrigger(prev => prev + 1);
      setCalendarRefreshTrigger(prev => prev + 1);

      logger.log('[App] 待办事项创建成功');
    } catch (error) {
      console.error('创建待办事项失败:', error);
      // 交给弹窗提示；吞掉的话弹窗停在原地，看不出为什么
      throw error;
    }
  };

  // 处理批量设置标签
  const handleBatchSetTags = async () => {
    if (multiSelectState.selectedIds.length === 0) return;

    setSelectedNotesForTagging(multiSelectState.selectedIds);
    setTagSelectionDialogOpen(true);
  };

  // 确认批量设置标签
  const handleConfirmBatchSetTags = async ({ tags, replaceMode, noteIds }) => {
    try {
      const result = await batchSetTags(noteIds, tags, replaceMode);
      if (result.success) {
        logger.log(`成功为 ${noteIds.length} 个笔记设置标签`);
        // 退出多选模式
        if (currentMultiSelectRef) {
          currentMultiSelectRef.exitMultiSelectMode();
        }
      } else {
        console.error('批量设置标签失败:', result.error);
      }
    } catch (error) {
      console.error('批量设置标签失败:', error);
    }
  };

  useEffect(() => {
    // 初始化设置
    const initApp = async () => {
      await initializeSettings()
      setAppReady(true)
      // 节日期间自动挂上圣诞装饰（用户关掉就不再开）
      applyHoliday({
        enabled: useStore.getState().christmasMode,
        apply: async (value) => {
          await window.electronAPI?.settings?.set('christmasMode', value)
          useStore.getState().setChristmasMode(value)
        }
      }).catch((error) => console.error('Failed to apply holiday mode:', error))

      // 初始化i18n系统
      const { language } = useStore.getState()
      initI18n(language)

      if (!appUpdateCheckedRef.current) {
        appUpdateCheckedRef.current = true
        try {
          const version = await window.electronAPI?.system?.getVersion?.()
          if (version) setAppVersion(version)
          const distribution = await window.electronAPI?.system?.getDistribution?.()
          if (distribution) useStore.getState().setAppDistribution(distribution)
        } catch (error) {
          logger.warn('[App] 获取应用版本失败:', error)
        }
        // 商店版由 Microsoft Store 更新，不自己检查
        if (!isWeb && useStore.getState().appDistribution !== 'microsoft-store' && usePrefsStore.getState().autoCheckUpdates !== false) {
          checkForUpdates({ silent: true }).then((result) => {
            const info = result?.data
            if (!info?.hasUpdate) return
            notifyWithAction(tr('Flota {0} 已发布', info.latestVersion), {
              label: info.installable ? tr('下载更新') : tr('前往下载'),
              onClick: () => {
                if (!info.installable) {
                  window.electronAPI?.system?.openExternal?.(info.downloadUrl || useStore.getState().appUpdateInfo?.downloadUrl)
                  return
                }
                // 进度和「重启并更新」都在 设置 → 关于
                window.electronAPI?.system?.downloadUpdate?.()
                const store = useStore.getState()
                store.setSettingsTabValue(ABOUT_TAB)
                store.setCurrentView('settings')
              },
            }, 'info')
          })
        }
      }
    }

    initApp()

    // 启动后从 SQLite 水合完整 AI 会话（localStorage 仅是首屏索引占位）
    useStore.getState().loadAiConversations?.()

    loadNotes()

    const refreshTodoViews = () => {
      setTodoRefreshTrigger(prev => prev + 1)
      setCalendarRefreshTrigger(prev => prev + 1)
    }

    // 监听来自托盘菜单的事件
    const handleTrayEvents = () => {
      if (window.electronAPI && window.electronAPI.ipcRenderer) {
        // 监听创建新笔记事件
        window.electronAPI.ipcRenderer.on('create-new-note', async () => {
          try {
            if (reportResult(await createNote(), tr('新建笔记'))) setCurrentView('notes')
          } catch (error) {
            console.error('创建笔记失败:', error)
          }
        })

        // 监听创建新待办事件
        window.electronAPI.ipcRenderer.on('create-new-todo', () => {
          setCurrentView('todo')
          setShowTodoCreateForm(true)
        })

        // 监听打开设置事件
        window.electronAPI.ipcRenderer.on('open-settings', () => {
          setCurrentView('settings')
        })

        // 监听快速输入事件
        window.electronAPI.ipcRenderer.on('quick-input', () => {
          // 切换到笔记视图并创建新笔记
          setCurrentView('notes')
          createNote()
        })

        // 监听待办提醒点击事件，跳转并打开对应待办
        window.electronAPI.ipcRenderer.on('todo:focus', async (_event, todoId) => {
          setCurrentView('todo')
          setTodoRefreshTrigger(prev => prev + 1)
          try {
            const result = await window.electronAPI.todos.getAll({ includeCompleted: true })
            const todo = result?.data?.find(item => String(item.id) === String(todoId))
            if (todo) {
              setSelectedTodo(todo)
            }
          } catch (error) {
            console.error('聚焦待办失败:', error)
          }
        })

        window.electronAPI.ipcRenderer.on('todo:changed', refreshTodoViews)
      }
    }

    handleTrayEvents()
    // 云同步直接写库，不经过待办服务的事件
    const stopSyncListener = window.electronAPI?.sync?.onSyncComplete?.((result) => {
      if (result?.downloaded > 0 || result?.deleted > 0) refreshTodoViews()
    })

    // 监听插件更新笔记事件，刷新笔记数据
    const handlePluginNoteUpdate = async (event) => {
      const { noteId, result } = event.detail || {};
      if (noteId && result?.data) {
        logger.log('[App] 检测到插件更新笔记，局部更新:', noteId);
        // 使用局部更新而不是重新加载整个列表，避免重新排序
        updateNoteInList(result.data);
      }
    };

    window.addEventListener('plugin-note-updated', handlePluginNoteUpdate);

    // 清理事件监听器
    return () => {
      stopSyncListener?.()
      window.removeEventListener('plugin-note-updated', handlePluginNoteUpdate);
      if (window.electronAPI && window.electronAPI.ipcRenderer) {
        window.electronAPI.ipcRenderer.removeAllListeners('create-new-note')
        window.electronAPI.ipcRenderer.removeAllListeners('create-new-todo')
        window.electronAPI.ipcRenderer.removeAllListeners('open-settings')
        window.electronAPI.ipcRenderer.removeAllListeners('quick-input')
        window.electronAPI.ipcRenderer.removeAllListeners('todo:focus')
        window.electronAPI.ipcRenderer.removeAllListeners('todo:changed')
      }
    }
  }, [createNote])

  // 主窗口隐藏久了会被主进程释放（electron/services/windowReleaser.js）：
  // 这里回答“现在能不能关”，重建后回到原来的页面。
  useEffect(() => {
    window.__flotaPrepareRelease = () => {
      if (isReleaseBlocked() || hasRunningGenerationTask()) return null
      const state = useStore.getState()
      return { view: state.currentView, noteId: state.selectedNoteId, settingsTab: state.settingsTabValue }
    }
    return () => { delete window.__flotaPrepareRelease }
  }, [])
  useEffect(() => {
    if (!appReady) return
    const restore = async () => {
      try {
        const snapshot = (await window.electronAPI?.window?.takeRestoreState?.()) || null
        const saved = snapshot?.data ?? snapshot
        if (!saved?.view) return
        const state = useStore.getState()
        if (saved.noteId) await state.loadNotes()
        state.setCurrentView(saved.view)
        state.setSettingsTabValue(saved.settingsTab || 0)
        if (saved.noteId) state.setSelectedNoteId(saved.noteId)
      } catch (error) {
        logger.warn('[App] 恢复上次位置失败:', error)
      }
    }
    // 先回到原位置，再接收「打开某条待办」之类的指令，指令才不会被盖掉
    restore().finally(() => window.electronAPI?.window?.rendererReady?.())
  }, [appReady])

  // macOS 菜单栏命令（electron/utils/appMenu.js）
  useEffect(() => {
    const unsubscribe = window.electronAPI?.appMenu?.onCommand?.(async ({ command, payload } = {}) => {
      const state = useStore.getState()
      try {
        switch (command) {
          case 'new-note':
          case 'quick-input':
            await state.createNote()
            state.setCurrentView('notes')
            break
          case 'new-whiteboard':
            await state.createNote({ note_type: 'whiteboard' })
            state.setCurrentView('notes')
            break
          case 'new-todo':
            state.setCurrentView('todo')
            setShowTodoCreateForm(true)
            break
          case 'open-settings':
            state.setCurrentView('settings')
            break
          case 'open-file':
            await showOpenExternalFileDialog()
            break
          case 'open-note':
            // 外部文件窗口导入为笔记后，在主窗口打开这条笔记
            await state.loadNotes?.()
            state.setCurrentView('notes')
            if (payload) state.setSelectedNoteId(payload)
            break
          case 'check-updates':
            await state.checkForUpdates?.({ silent: false })
            break
          case 'view':
            if (payload) state.setCurrentView(payload)
            break
          case 'command-palette':
            setCommandPaletteOpen(true)
            break
          case 'ai-panel':
            if (state.aiCommandCenterEnabled) state.setAiCommandCenterOpen(!state.aiCommandCenterOpen)
            break
          case 'note-navigator':
            state.setNoteNavigatorOpen(!state.noteNavigatorOpen)
            break
          case 'toggle-sidebar':
            toggleSecondarySidebar()
            break
          default:
            break
        }
      } catch (error) {
        console.error('[App] 菜单命令执行失败:', command, error)
      }
    })
    return () => unsubscribe?.()
  }, [toggleSecondarySidebar])

  useEffect(() => {
    const unsubscribe = subscribePluginUiRequests((payload) => {
      if (!payload?.noteId) return
      setCurrentView('notes')
      setSelectedNoteId(payload.noteId)
    })

    return () => {
      unsubscribe && unsubscribe()
    }
  }, [setCurrentView, setSelectedNoteId])

  // 监听插件窗口打开请求
  useEffect(() => {
    const unsubscribe = subscribePluginWindowRequests(async (payload) => {
      if (!payload) return

      logger.log('插件请求打开窗口:', payload)

      try {
        // 加载插件HTML文件内容
        const result = await loadPluginFile(payload.pluginId, payload.url)

        if (!result.success) {
          console.error('加载插件文件失败:', result.error)
          return
        }

        // 在 HTML 中注入 base 标签，设置资源基准 URL
        let htmlContent = result.content
        const baseUrl = window.location.origin + window.location.pathname.replace(/[^/]*$/, '')
        const baseTag = `<base href="${baseUrl}">`

        // 在 head 标签后插入 base 标签
        if (htmlContent.includes('<head>')) {
          htmlContent = htmlContent.replace('<head>', `<head>\n${baseTag}`)
        } else if (htmlContent.includes('<HEAD>')) {
          htmlContent = htmlContent.replace('<HEAD>', `<HEAD>\n${baseTag}`)
        } else {
          // 如果没有 head 标签，在 html 标签后添加
          htmlContent = htmlContent.replace(/<html[^>]*>/i, `$&\n<head>\n${baseTag}\n</head>`)
        }

        // 设置窗口信息，包含修改后的HTML内容
        setPluginWindow({
          pluginId: payload.pluginId,
          url: payload.url,
          htmlContent: htmlContent,
          title: payload.title || tr('插件窗口'),
          width: payload.width || 800,
          height: payload.height || 600,
          resizable: payload.resizable !== false,
          closable: payload.closable !== false
        })
      } catch (error) {
        console.error('加载插件窗口失败:', error)
      }
    })

    return () => {
      unsubscribe && unsubscribe()
    }
  }, [])

  // 在插件窗口打开时注入 UI Bridge 和依赖
  useEffect(() => {
    if (!pluginWindow || !pluginWindow.htmlContent || !pluginIcons) return

    let injected = false
    let styleObserver = null

    // 尝试多次注入,确保成功
    const tryInject = () => {
      const iframe = document.querySelector<HTMLIFrameElement & { contentWindow: any }>('iframe[title="' + pluginWindow.title + '"]')
      if (iframe && iframe.contentWindow && iframe.contentDocument) {
        try {
          // 注入 UI Bridge
          injectUIBridge(iframe.contentWindow, appTheme, {
            pluginId: pluginWindow.pluginId,
            commandExecutor: executePluginCommand
          })

          // 为 iframe 创建独立的 emotion cache，让样式注入到 iframe 内部
          const iframeDoc = iframe.contentDocument || iframe.contentWindow.document

          // 确保 iframe document 已加载
          if (!iframeDoc || !iframeDoc.head) {
            console.error('[UI Bridge] iframe document not ready')
            return false
          }

          // 创建 emotion cache，添加错误处理
          let iframeCache = null
          try {
            iframeCache = createCache({
              key: 'iframe-emotion',
              container: iframeDoc.head,
              prepend: true,
              speedy: false  // 禁用speedy模式，提高兼容性
            })

            // 验证cache对象完整性
            if (!iframeCache || typeof iframeCache.registered !== 'object') {
              console.warn('[UI Bridge] emotion cache not properly initialized')
              iframeCache = null
            }
          } catch (error) {
            console.error('[UI Bridge] Failed to create emotion cache:', error)
            iframeCache = null
          }

          // 暴露基本依赖（MUI为插件提供）
          iframe.contentWindow.React = React
          iframe.contentWindow.ReactDOM = ReactDOM
          iframe.contentWindow.MaterialUI = MaterialUI
          iframe.contentWindow.MaterialIcons = pluginIcons
          iframe.contentWindow.appTheme = appTheme

          // 只有在cache有效时才暴露
          if (iframeCache) {
            iframe.contentWindow.emotionCache = iframeCache
            iframe.contentWindow.CacheProvider = CacheProvider
          } else {
            iframe.contentWindow.emotionCache = null
            iframe.contentWindow.CacheProvider = null
          }

          injected = true
          logger.log('[UI Bridge] 已注入插件窗口:', pluginWindow.title)
          logger.log('[Dependencies] 已暴露: React, ReactDOM, MaterialUI, MaterialIcons, appTheme, emotionCache')
          logger.log('[UI Bridge] ✅ Emotion cache 已配置，样式将自动注入到 iframe')

          return true
        } catch (error) {
          console.error('[UI Bridge] 注入失败:', error)
          return false
        }
      }
      return false
    }

    // 立即尝试注入
    if (tryInject()) return

    // 如果失败,使用定时器重试
    const timer = setTimeout(() => {
      if (!injected) {
        tryInject()
      }
    }, 50)

    // 再设置一个备用定时器
    const timer2 = setTimeout(() => {
      if (!injected) {
        tryInject()
      }
    }, 200)

    return () => {
      clearTimeout(timer)
      clearTimeout(timer2)
      if (styleObserver) {
        styleObserver.disconnect()
      }
    }
  }, [pluginWindow, appTheme, pluginIcons])

  // 处理todo创建，支持预设初始数据
  const handleOpenCreateTodo = (initialData = null) => {
    setInitialTodoData(initialData)
    setNewTodo(initialData ? { ...initialTodoState, ...initialData } : initialTodoState)
    setShowTodoCreateForm(true)
  }

  // 处理todo创建表单关闭
  const handleTodoCreateFormClose = () => {
    setShowTodoCreateForm(false)
    setInitialTodoData(null)
  }

  return (
    // ErrorProvider 放在 ThemeProvider 里面：它渲染的确认框 / 输入框需要拿到应用主题（深色模式、主色）
    <ThemeProvider theme={appTheme}>
    <ErrorProvider>
      <PluginNotificationListener />
      {isWeb && <WebReminders />}
        <CssBaseline />
        <DragAnimationProvider>
        <Box sx={(theme) => ({
          display: 'flex', flexDirection: 'column', height: '100vh',
          ...(!backgroundPattern || backgroundPattern === 'none' ? paneBackgroundSx(theme) : {}),
        })}>
          <Toolbar
            showDeleted={showDeleted}
            onToggleDeleted={() => {
              // 回收站有自己的列表和选中项：进出回收站不再清空正在编辑的笔记
              const newShowDeleted = !showDeleted;
              setShowDeleted(newShowDeleted);
              if (newShowDeleted) {
                setSecondarySidebarOpen(true);
                if (isMobile) setCompactSidebarOpen(true);
                useStore.getState().loadTrash();
              }
            }}
            currentView={currentView}
            todoViewMode={todoViewMode}
            onTodoViewModeChange={setTodoViewMode}
            todoShowCompleted={todoShowCompleted}
            onTodoShowCompletedChange={setTodoShowCompleted}
            onCreateTodo={handleOpenCreateTodo}
            calendarCurrentDate={calendarCurrentDate}
            onCalendarDateChange={setCalendarCurrentDate}
            calendarShowCompleted={calendarShowCompleted}
            onCalendarShowCompletedChange={setCalendarShowCompleted}
            onSelectedDateChange={setSelectedDate}
            selectedDate={selectedDate}
            calendarViewMode={calendarViewMode}
            onCalendarViewModeChange={handleCalendarViewModeChange}
            sidebarToggle={LIST_PANE_VIEWS.has(currentView)
              ? { open: visibleSecondarySidebar, onToggle: toggleSecondarySidebar }
              : null}
            multiSelectToolbar={multiSelectState.isActive && (
                <MultiSelectToolbar
                  visible={multiSelectState.isActive}
                  inline
                  exportNoteIds={multiSelectState.itemType === '笔记' ? multiSelectState.selectedIds : undefined}
                  selectedCount={multiSelectState.selectedCount}
                  totalCount={multiSelectState.totalCount}
                  itemType={multiSelectState.itemType}
                  onSelectAll={() => {
                    if (currentMultiSelectRef) {
                      currentMultiSelectRef.selectAll();
                    }
                  }}
                  onSelectNone={() => {
                    if (currentMultiSelectRef) {
                      currentMultiSelectRef.selectNone();
                    }
                  }}
                  onDelete={showDeleted ? undefined : async () => {
                    if (multiSelectState.selectedIds.length === 0) return;

                    try {
                      if (multiSelectState.itemType === '笔记') {
                        const ids = [...multiSelectState.selectedIds];
                        if (reportResult(await batchDeleteNotes(ids), tr('删除笔记'))) offerNoteUndo(ids);
                      } else if (multiSelectState.itemType === '待办事项') {
                        await deleteTodosWithUndo(multiSelectState.selectedIds);
                        // 触发待办事项列表刷新
                        setTodoRefreshTrigger(prev => prev + 1);
                      } else if (multiSelectState.itemType === 'AI对话') {
                        const accepted = await confirmAction({
                          title: tr('删除对话'),
                          message: tr('选中的 {0} 条对话删除后无法找回。', multiSelectState.selectedIds.length),
                          confirmText: tr('删除'),
                          danger: true,
                        });
                        if (!accepted) return;
                        aiDeleteConvs(multiSelectState.selectedIds);
                        logger.log(`成功删除 ${multiSelectState.selectedIds.length} 个AI对话`);
                      }
                    } catch (error) {
                      console.error('批量删除失败:', error);
                    } finally {
                      // 无论成功失败都退出多选模式
                      if (currentMultiSelectRef) {
                        currentMultiSelectRef.exitMultiSelectMode();
                      }
                    }
                  }}
                  onSetTags={showDeleted || multiSelectState.itemType !== '笔记' ? undefined : handleBatchSetTags}
                  onClose={() => {
                    if (currentMultiSelectRef) {
                      currentMultiSelectRef.exitMultiSelectMode();
                    }
                  }}
                  customActions={
                    showDeleted && multiSelectState.itemType === '笔记' ? [
                      {
                        label: tr('批量恢复'),
                        icon: <RestoreIcon />,
                        onClick: async () => {
                          if (multiSelectState.selectedIds.length === 0) return;

                          try {
                            const result = await batchRestoreNotes(multiSelectState.selectedIds);
                            if (result.success) {
                              logger.log(`成功恢复 ${multiSelectState.selectedIds.length} 个笔记`);
                            } else {
                              console.error('批量恢复笔记失败:', result.error);
                            }
                          } catch (error) {
                            console.error('批量恢复失败:', error);
                          } finally {
                            if (currentMultiSelectRef) {
                              currentMultiSelectRef.exitMultiSelectMode();
                            }
                          }
                        },
                        color: 'primary'
                      },
                      {
                        label: permanentDeleteConfirm ? tr('确认删除') : tr('永久删除'),
                        icon: <DeleteForeverIcon />,
                        onClick: async () => {
                          if (multiSelectState.selectedIds.length === 0) return;

                          if (!permanentDeleteConfirm) {
                            // 第一次点击，设置确认状态
                            setPermanentDeleteConfirm(true);
                            // 3秒后自动重置状态
                            setTimeout(() => {
                              setPermanentDeleteConfirm(false);
                            }, 3000);
                          } else {
                            // 第二次点击，执行删除
                            try {
                              const result = await batchPermanentDeleteNotes(multiSelectState.selectedIds);
                              if (result.success) {
                                logger.log(`成功永久删除 ${multiSelectState.selectedIds.length} 个笔记`);
                              } else {
                                console.error('批量永久删除笔记失败:', result.error);
                              }
                            } catch (error) {
                              console.error('批量永久删除失败:', error);
                            } finally {
                              setPermanentDeleteConfirm(false);
                              if (currentMultiSelectRef) {
                                currentMultiSelectRef.exitMultiSelectMode();
                              }
                            }
                          }
                        },
                        color: permanentDeleteConfirm ? 'error' : 'inherit',
                        sx: permanentDeleteConfirm ? {
                          backgroundColor: 'error.main',
                          color: 'error.contrastText',
                          '&:hover': {
                            backgroundColor: 'error.dark'
                          }
                        } : {}
                      }
                    ] : multiSelectState.itemType === '待办事项' ? [
                      {
                        label: tr('设为完成'),
                        icon: <CheckCircleIcon />,
                        onClick: async () => {
                          if (multiSelectState.selectedIds.length === 0) return;

                          try {
                            const result = await batchCompleteTodos(multiSelectState.selectedIds);
                            if (result.success) {
                              logger.log(`成功完成 ${multiSelectState.selectedIds.length} 个待办事项`);
                              // 触发待办事项列表刷新
                              setTodoRefreshTrigger(prev => prev + 1);
                            } else {
                              console.error('批量完成待办事项失败:', result.error);
                            }
                          } catch (error) {
                            console.error('批量完成失败:', error);
                          } finally {
                            if (currentMultiSelectRef) {
                              currentMultiSelectRef.exitMultiSelectMode();
                            }
                          }
                        },
                        color: 'success'
                      }
                    ] : []
                  }
                />
            )}
          />

          {/* 主应用区域：左侧栏、二级侧栏、主内容区是放在背景上的三块圆角面板 */}
          <Box sx={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden', gap: `${PANE_GAP}px`, px: `${PANE_GAP}px`, pb: `${PANE_GAP}px` }}>
            {/* 主侧边栏 */}
            <Sidebar />

            {/* 工具栏和内容区域 */}
            <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 }}>
              {/* 内容区域 */}
              <Box sx={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0, position: 'relative' }}>
                {isMobile && visibleSecondarySidebar && currentView !== 'vault' && (
                  <Box component="button" aria-label={tr('关闭侧栏')} onClick={() => setCompactSidebarOpen(false)}
                    sx={{ position: 'absolute', inset: 0, zIndex: 49, border: 0, p: 0, bgcolor: 'rgba(0,0,0,.16)', borderRadius: 2, cursor: 'default' }} />
                )}
                {/* 二级侧边栏 - 始终渲染以支持动画 */}
                <Suspense fallback={<LoadingFallback />}>
                  <SecondarySidebar
                    open={visibleSecondarySidebar && currentView !== 'vault'}
                    overlay={isMobile}
                    onClose={closeSecondarySidebar}
                    onTodoSelect={setSelectedTodo}
                    onViewModeChange={setTodoViewMode}
                    onShowCompletedChange={currentView === 'calendar' ? setCalendarShowCompleted : setTodoShowCompleted}
                    viewMode={todoViewMode}
                    showCompleted={currentView === 'calendar' ? calendarShowCompleted : todoShowCompleted}
                    onMultiSelectChange={setMultiSelectState}
                    onMultiSelectRefChange={setCurrentMultiSelectRef}
                    todoRefreshTrigger={todoRefreshTrigger}
                    todoSortBy={todoSortBy}
                    onTodoSortByChange={setTodoSortBy}
                    showDeleted={showDeleted}
                    selectedDate={selectedDate}
                    calendarRefreshTrigger={calendarRefreshTrigger}
                    onTodoUpdated={handleTodoUpdated}
                    calendarViewMode={calendarViewMode}
                  />
                </Suspense>

                {/* 主内容区域 */}
                <Box className="flota-view-host" sx={(theme) => ({
                  ...liquidGlassSx(theme, { opacity: paneOpacityValue, content: true }),
                  flex: 1,
                  overflow: 'hidden',
                  minWidth: 0,
                })}>
                  {currentView === 'notes' && (showDeleted
                    ? <TrashNotePreview />
                    : <NoteEditor onCollapseSidebar={closeSecondarySidebar} />
                  )}
                  <Suspense fallback={<LoadingFallback />}>
                    {currentView === 'todo' && (
                      <TodoView
                        viewMode={todoViewMode}
                        showCompleted={todoShowCompleted}
                        onViewModeChange={setTodoViewMode}
                        onShowCompletedChange={setTodoShowCompleted}
                        onRefresh={() => setTodoRefreshTrigger(prev => prev + 1)}
                        onTodoSelect={setSelectedTodo}
                        onCreateTodo={handleOpenCreateTodo}
                        refreshTrigger={todoRefreshTrigger}
                      />
                    )}
                    {currentView === 'calendar' && <CalendarView currentDate={calendarCurrentDate} onDateChange={setCalendarCurrentDate} onTodoSelect={setSelectedTodo} selectedDate={selectedDate} onSelectedDateChange={setSelectedDate} refreshToken={calendarRefreshTrigger} showCompleted={calendarShowCompleted} onShowCompletedChange={setCalendarShowCompleted} onTodoUpdated={handleTodoUpdated} viewMode={calendarViewMode} />}
                    {currentView === 'timeline' && <TimelineView onTodoUpdated={handleTodoUpdated} />}
                    {currentPluginView && (
                      <Suspense fallback={<LoadingFallback />}>
                        {(() => {
                          const Comp = (currentPluginView as any).lazyComponent
                          return <Comp />
                        })()}
                      </Suspense>
                    )}
                    {parseWidgetViewId(currentView) && <WidgetHomeView key={currentView} widgetId={parseWidgetViewId(currentView)} />}
                    {currentView === 'settings' && <Settings />}
                    {currentView === 'plugins' && (
                      <Box sx={{ p: 1.5, height: '100%', boxSizing: 'border-box' }}>
                        <PluginStore />
                      </Box>
                    )}
                    {currentView === 'profile' && <Profile />}
                    {currentView === 'vault' && <VaultView />}
                    {hasOpenedAI && (
                      <Box
                        sx={{
                          display: currentView === 'ai' ? 'block' : 'none',
                          height: '100%'
                        }}
                      >
                        <AIChatView onTodoUpdated={handleTodoUpdated} />
                      </Box>
                    )}
                  </Suspense>
                </Box>
              </Box>
            </Box>
          </Box>
        </Box>

        <TodoEditDialog
          todo={selectedTodo}
          open={Boolean(selectedTodo)}
          onClose={handleTodoDialogClose}
          onUpdated={handleTodoUpdated}
        />

        {/* 创建Todo对话框 */}
        {createTodoMounted && (
          <CreateTodoModal
            open={showTodoCreateForm}
            onExited={() => setCreateTodoMounted(false)}
            todo={newTodo}
            onChange={setNewTodo}
            onSubmit={handleCreateTodo}
            onCancel={handleTodoCreateFormClose}
          />
        )}

        {/* 标签选择对话框 */}
        <TagSelectionDialog
          open={tagSelectionDialogOpen}
          onClose={() => {
            setTagSelectionDialogOpen(false);
            setSelectedNotesForTagging([]);
          }}
          onConfirm={handleConfirmBatchSetTags}
          noteIds={selectedNotesForTagging}
          getAllTags={getAllTags}
        />

        {/* 同步冲突解决对话框 */}
        <Suspense fallback={null}>
          <ConflictResolutionDialog
            open={conflictDialogOpen}
            conflict={currentConflict}
            onResolve={handleConflictResolve}
            onCancel={handleConflictCancel}
          />
        </Suspense>

        {/* 插件窗口对话框 */}
        {pluginWindow && pluginWindow.htmlContent && (
          <Dialog
            open={true}
            onClose={pluginWindow.closable ? () => setPluginWindow(null) : undefined}
            maxWidth={false}
            slotProps={{
              paper: {
                sx: {
                  width: pluginWindow.width,
                  height: pluginWindow.height,
                  maxWidth: '90vw',
                  maxHeight: '90vh',
                  m: 2
                }
              }
            }}
          >
            <DialogTitle sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              p: 2,
              borderBottom: 1,
              borderColor: 'divider'
            }}>
              {pluginWindow.title}
              {pluginWindow.closable && (
                <IconButton
                  edge="end"
                  color="inherit"
                  onClick={() => setPluginWindow(null)}
                  aria-label="close"
                >
                  <CloseIcon />
                </IconButton>
              )}
            </DialogTitle>
            <DialogContent sx={{ p: 0, overflow: 'hidden', height: `calc(${pluginWindow.height}px - 64px)` }}>
              {!pluginIcons ? (
                <Box display="flex" justifyContent="center" alignItems="center" height="100%">
                  <CircularProgress />
                </Box>
              ) : (
                <iframe
                srcDoc={pluginWindow.htmlContent}
                style={{
                  width: '100%',
                  height: '100%',
                  border: 'none'
                }}
                title={pluginWindow.title}
                sandbox="allow-scripts allow-same-origin"
                onLoad={(e) => {
                  // iframe 加载完成后立即注入依赖
                  const iframe = e.target as HTMLIFrameElement & { contentWindow: any }
                  if (iframe && iframe.contentWindow) {
                    try {
                      logger.log('[Plugin Window] iframe onLoad 触发')

                      // 注入 UI Bridge
                      injectUIBridge(iframe.contentWindow, appTheme, {
                        pluginId: pluginWindow.pluginId,
                        commandExecutor: executePluginCommand
                      })

                      // 为 iframe 创建独立的 emotion cache
                      const iframeDoc = iframe.contentDocument || iframe.contentWindow.document
                      const iframeCache = createCache({
                        key: 'iframe-emotion',
                        container: iframeDoc.head,
                        prepend: true
                      })

                      // 暴露 React 和 Material-UI 依赖
                      iframe.contentWindow.React = React
                      iframe.contentWindow.ReactDOM = ReactDOM
                      iframe.contentWindow.MaterialUI = MaterialUI
                      iframe.contentWindow.MaterialIcons = pluginIcons
                      iframe.contentWindow.appTheme = appTheme
                      iframe.contentWindow.emotionCache = iframeCache
                      iframe.contentWindow.CacheProvider = CacheProvider

                      logger.log('[Plugin Window] ✅ UI Bridge和依赖注入完成')
                    } catch (error) {
                      console.error('[Plugin Window] ❌ 依赖注入失败:', error)
                    }
                  }
                }}
                />
              )}
            </DialogContent>
          </Dialog>
        )}

        <CommandPalette
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
        />

        <WidgetProbeHost />


        {aiCommandCenterEnabled && (
          <AICommandCenter
            open={aiCommandCenterOpen}
            onClose={() => setAiCommandCenterOpen(false)}
            portalContainer={aiCommandCenterPortalContainer}
            onTodoUpdated={handleTodoUpdated}
          />
        )}

        <NoteNavigator
          open={noteNavigatorOpen && canShowNoteNavigator}
          onClose={() => setNoteNavigatorOpen(false)}
          portalContainer={aiCommandCenterPortalContainer}
          noteId={selectedNoteId}
          noteContent={noteNavigatorContent}
          positionPersistKey="flota.noteNavigator.position"
        />

        <Suspense fallback={null}>
          <OnboardingTour ready={appReady} />
          <WhatsNew ready={appReady} />
          <StarPrompt ready={appReady} />
        </Suspense>
        <TodoReferenceDialogs />
      </DragAnimationProvider>
    </ErrorProvider>
    </ThemeProvider>
  )
}

export default App
