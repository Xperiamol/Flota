import { LIST_SEARCH_TOP, listSearchFieldSx } from '../../styles/listSearch'
import { TransitionGroup } from 'react-transition-group'
import { withFullContent } from '../../utils/noteContent'
import { selectionAfterRemoval } from '../../utils/noteSelection'
import NoteRowTransition from './NoteRowTransition'
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useTranslation } from '../../utils/i18n'
import {
  Box,
  List,
  ListItemText,
  ListItemIcon,
  Typography,
  IconButton,
  Menu,
  MenuItem,
  Divider,
  TextField,
  InputAdornment,
  Skeleton,
  Fade,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button
} from '@mui/material'
import {
  Delete as DeleteIcon,
  ContentCopy as CopyIcon,
  SelectAll as SelectAllIcon,
  Search as SearchIcon,
  Clear as ClearIcon,
  Restore as RestoreIcon,
  DeleteForever as DeleteForeverIcon,
  WebAsset as WindowIcon
} from '../common/AppIcons'
import { FlotaPinIcon as PinIcon, FlotaNoteIcon as NoteIcon, FlotaTodoIcon as TodoIcon } from '../common/FlotaIcons'
import { useStore } from '../../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import { zhCN as dateFnsZhCN } from 'date-fns/locale/zh-CN'
import { createTodo } from '../../api/todoAPI'
import { useSearchManager } from '../../hooks/useSearchManager'
import { useMultiSelectManager } from '../../hooks/useMultiSelectManager'
import { useFiltersVisibility } from '../../hooks/useFiltersVisibility'
import FilterContainer from '../filters/FilterContainer'
import FilterPopover from '../filters/FilterPopover'
import SortFilterButton from '../filters/SortFilterButton'
import ChoiceFilter from '../filters/ChoiceFilter'
import zhCN from '../../locales/zh-CN'

const {
  filters: { placeholder }
} = zhCN;
import MultiSelectToolbar from '../layout/MultiSelectToolbar'
import { useDragAnimation } from '../../hooks/useDragAnimation'
import { useError } from '../common/ErrorProvider'
import logger from '../../utils/logger'
import { DEFAULT_NOTE_SORT, sortNotes } from '../../utils/noteSort.mjs'
import { formatRelativeNoteTime, parseNoteDate } from '../../utils/noteDateUtils'
import { usePrefsStore } from '../../store/usePrefsStore'
import { getNoteDisplayTitle as getNoteDisplayTitleText, getNoteRowPreview } from '../../utils/notePreviewCache'
import NoteRow, { NOTE_LIST_GUTTER } from './NoteRow'
import { notifyWithAction, reportResult } from '../../utils/notify'
import { offerNoteUndo } from '../../utils/undoableDelete'
import { referenceLink } from '../../utils/todoReferences'

// 滚动条占的宽度从行的右边距里扣掉，行的右边才和搜索框对齐
const NOTE_SCROLLBAR_WIDTH = '6px'

const NOTE_SORT_OPTIONS = [
  { value: DEFAULT_NOTE_SORT, label: '更新时间' },
  { value: 'createdAt', label: '创建时间' },
  { value: 'title', label: '标题' },
]

const RENDER_BATCH = 150

const NoteList = ({ showDeleted = false, onMultiSelectChange, onMultiSelectRefChange }) => {
  const { t } = useTranslation()
  const { showError, showSuccess } = useError()
  const {
    notes,
    relatedNoteIds,
    selectedNoteId,
    isLoading,
    setSelectedNoteId,
    setSearchQuery,
    loadNotes,
    searchNotes,
    deleteNote,
    createNote,
    restoreNote,
    togglePinNote,
    batchDeleteNotes,
    batchRestoreNotes,
    batchPermanentDeleteNotes
  } = useStore(useShallow((state) => ({
    notes: state.notes,
    relatedNoteIds: state.relatedNoteIds,
    selectedNoteId: state.selectedNoteId,
    isLoading: state.isLoading,
    setSelectedNoteId: state.setSelectedNoteId,
    setSearchQuery: state.setSearchQuery,
    loadNotes: state.loadNotes,
    searchNotes: state.searchNotes,
    deleteNote: state.deleteNote,
    createNote: state.createNote,
    restoreNote: state.restoreNote,
    togglePinNote: state.togglePinNote,
    batchDeleteNotes: state.batchDeleteNotes,
    batchRestoreNotes: state.batchRestoreNotes,
    batchPermanentDeleteNotes: state.batchPermanentDeleteNotes,
  })))

  const [showEmpty, setShowEmpty] = useState(false)
  const [anchorEl, setAnchorEl] = useState(null)
  const [selectedNote, setSelectedNote] = useState(null)
  const [isTransitioning, setIsTransitioning] = useState(false)
  const [selectedTagFilters, setSelectedTagFilters] = useState([])
  // 笔记新增筛选维度
  const [selectedPinFilters, setSelectedPinFilters] = useState([]) // ['pinned'] 或 []
  const [selectedImageFilters, setSelectedImageFilters] = useState([]) // ['has', 'none']
  const [selectedTimeFilters, setSelectedTimeFilters] = useState([]) // ['today','7d','30d']
  const [selectedTypeFilters, setSelectedTypeFilters] = useState([]) // ['markdown','whiteboard']
  const [permanentDeleteConfirm, setPermanentDeleteConfirm] = useState(false)
  const [batchPermanentDeleteConfirm, setBatchPermanentDeleteConfirm] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState({ 
    open: false, 
    type: '', // 'restore' | 'delete'
    count: 0, 
    ids: [] 
  })
  const filterAnchorRef = useRef(null)

  // 添加ref防止重复加载
  const isLoadingRef = useRef(false)
  const notesRef = useRef([])
  const lastFetchedViewRef = useRef(null)

  // 保持 notes 的最新引用，供 loadNotes 判断是否已有数据
  useEffect(() => {
    notesRef.current = notes
  }, [notes])

  // 筛选器可见性状态
  const { filtersVisible, toggleFiltersVisibility } = useFiltersVisibility('note_filters_visible')

  // 使用动画拖拽处理器
  const { createAnimatedDragHandler } = useDragAnimation()
  const dragHandler = createAnimatedDragHandler('note', async (note, endPosition) => {
    try {
      // 传递鼠标位置用于窗口定位
      await window.electronAPI.createNoteWindow(note.id, endPosition ? { x: endPosition.x, y: endPosition.y } : {})
    } catch (error) {
      console.error('创建笔记独立窗口失败:', error)
      showError(error, '打开独立窗口失败')
    }
  }, {
    onDragStart: () => {
      // 添加拖拽开始时的自定义逻辑
      logger.log('笔记拖拽开始，添加视觉反馈');
    },
    onCreateWindow: () => {
      // 独立窗口创建成功后的回调
      logger.log('笔记独立窗口创建成功');
    }
  })

  const stableLoadFunction = useCallback((condition) => {
    setSearchQuery('')
    loadNotes(condition)
  }, [setSearchQuery, loadNotes])

  // 使用搜索管理hook解决无限循环问题
  const { localSearchQuery, setLocalSearchQuery: setDebouncedQuery } = useSearchManager({
    searchFunction: searchNotes,
    loadFunction: stableLoadFunction,
    searchCondition: showDeleted ? { deleted: true } : {},
    debounceDelay: 180,
    // 切到笔记页时 App 已经加载过笔记，这里不再重复加载；回收站模式仍在挂载时加载
    loadOnMount: showDeleted
  })

  const noteListSort = usePrefsStore((state) => state.noteListSort)
  const setNoteListSort = (value) => usePrefsStore.getState().setPref('noteListSort', value)
  const isSearching = Boolean(localSearchQuery.trim())

  // 过滤笔记 - 使用 useMemo 避免每次渲染都重新计算
  const filteredNotes = useMemo(() => {
    const now = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const TIME_WINDOW = {
      today: DAY_MS,
      '7d': 7 * DAY_MS,
      '30d': 30 * DAY_MS
    };

    const noteHasImage = (note) => {
      if (Array.isArray(note.images) && note.images.length > 0) return true;
      const text = note.content || '';
      return /!\[[^\]]*]\([^)]+\)/.test(text);
    };

    const matches = notes.filter(note => {
      const matchesDeletedStatus = showDeleted ? note.is_deleted : !note.is_deleted;
      if (!matchesDeletedStatus) return false;

      // 标签（OR 命中）
      if (selectedTagFilters.length > 0) {
        const noteTags = note.tags ?
          (Array.isArray(note.tags) ? note.tags : note.tags.split(',').map(tag => tag.trim())) : [];
        const tagHit = selectedTagFilters.some(filterTag =>
          noteTags.some(noteTag => noteTag === filterTag || noteTag.startsWith(filterTag + '/'))
        );
        if (!tagHit) return false;
      }

      // 置顶
      if (selectedPinFilters.length > 0) {
        const isPinned = !!note.is_pinned;
        const wantPinned = selectedPinFilters.includes('pinned');
        const wantUnpinned = selectedPinFilters.includes('unpinned');
        if (wantPinned && !wantUnpinned && !isPinned) return false;
        if (wantUnpinned && !wantPinned && isPinned) return false;
      }

      // 是否含图片
      if (selectedImageFilters.length > 0) {
        const hasImg = noteHasImage(note);
        const wantHas = selectedImageFilters.includes('has');
        const wantNone = selectedImageFilters.includes('none');
        if (wantHas && !wantNone && !hasImg) return false;
        if (wantNone && !wantHas && hasImg) return false;
      }

      // 时间范围（OR 命中：任一窗口内即通过）
      if (selectedTimeFilters.length > 0) {
        const t = (parseNoteDate(note.updated_at) || parseNoteDate(note.created_at))?.getTime() || 0;
        if (!t) return false;
        const passed = selectedTimeFilters.some((key) => {
          const win = TIME_WINDOW[key];
          if (!win) return false;
          return now - t <= win;
        });
        if (!passed) return false;
      }

      // 笔记类型（“剪藏”按来源识别，与 Markdown/白板并列）
      if (selectedTypeFilters.length > 0) {
        const type = note.note_type || 'markdown';
        let isClip = false;
        try {
          const meta = typeof note.meta === 'string' ? JSON.parse(note.meta) : note.meta;
          isClip = meta?.source?.type === 'clip';
        } catch { /* meta 不是 JSON，按普通笔记处理 */ }
        if (!selectedTypeFilters.includes(type) && !(isClip && selectedTypeFilters.includes('clip'))) return false;
      }

      return true;
    })
    return sortNotes(matches, isSearching || showDeleted ? DEFAULT_NOTE_SORT : noteListSort)
  }, [notes, isSearching, noteListSort, showDeleted, selectedTagFilters, selectedPinFilters, selectedImageFilters, selectedTimeFilters, selectedTypeFilters])

  // 笔记很多时分批渲染：先画 RENDER_BATCH 条，滚到底再多画一批
  const [renderLimit, setRenderLimit] = useState(RENDER_BATCH)
  const loadMoreRef = useRef(null)
  const visibleNotes = useMemo(() => filteredNotes.slice(0, renderLimit), [filteredNotes, renderLimit])
  const firstRelatedId = visibleNotes.find(note => relatedNoteIds.includes(note.id))?.id
  useEffect(() => {
    setRenderLimit(RENDER_BATCH)
  }, [showDeleted, selectedTagFilters, selectedPinFilters, selectedImageFilters, selectedTimeFilters, selectedTypeFilters])
  useEffect(() => {
    const node = loadMoreRef.current
    if (!node) return undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setRenderLimit((limit) => limit + RENDER_BATCH)
    }, { rootMargin: '600px' })
    observer.observe(node)
  return () => observer.disconnect()
  }, [renderLimit, filteredNotes.length])

  useEffect(() => {
    if (filteredNotes.length) { setShowEmpty(false); return }
    const timer = setTimeout(() => setShowEmpty(true), window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 220)
    return () => clearTimeout(timer)
  }, [filteredNotes.length])

  const totalSelectedFilters =
    selectedTagFilters.length +
    selectedPinFilters.length +
    selectedImageFilters.length +
    selectedTimeFilters.length +
    selectedTypeFilters.length

  const clearAllFilters = useCallback(() => {
    setSelectedTagFilters([])
    setSelectedPinFilters([])
    setSelectedImageFilters([])
    setSelectedTimeFilters([])
    setSelectedTypeFilters([])
  }, [])

  // 使用多选管理hook
  const multiSelect = useMultiSelectManager({
    items: filteredNotes,
    itemType: '笔记',
    onMultiSelectChange,
    onMultiSelectRefChange
  })

  useEffect(() => {
    const handleTransition = async () => {
      const alreadyLoadedCurrentView = lastFetchedViewRef.current === showDeleted && notesRef.current.length > 0
      if (alreadyLoadedCurrentView) return

      // 初次挂载（从其他视图切回笔记页）且 store 中已有笔记数据时，
      // 跳过过渡动画和重复加载，由 App.jsx 的 loadNotes 负责后台刷新
      const isInitialMount = lastFetchedViewRef.current === null
      if (isInitialMount && notesRef.current.length > 0) {
        lastFetchedViewRef.current = showDeleted
        return
      }

      lastFetchedViewRef.current = showDeleted
      isLoadingRef.current = true

      setIsTransitioning(true)

      if (showDeleted) {
        await loadNotes({ deleted: true })
      } else {
        await loadNotes()
      }

      setIsTransitioning(false)
      isLoadingRef.current = false
    }

    handleTransition()
  }, [showDeleted, loadNotes])

  const setLocalSearchQuery = useCallback((query) => {
    setSearchQuery(query)
    setDebouncedQuery(query)
  }, [setSearchQuery, setDebouncedQuery])

  // 搜索框挂载时是空的；如果全局还留着上次的搜索词（笔记是搜索结果），清掉并恢复完整列表
  useEffect(() => {
    const restore = () => { if (useStore.getState().searchQuery) stableLoadFunction({}) }
    restore()
    // 离开时同样恢复：首页、日历用的是同一份列表，不能只剩搜索结果
    return restore
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 其他页面请求的搜索（如首页高频词）：填入搜索框
  const noteSearchRequest = useStore((state) => state.noteSearchRequest)
  useEffect(() => {
    if (!noteSearchRequest) return
    const request = useStore.getState().consumeNoteSearchRequest()
    if (request) setLocalSearchQuery(request.query)
  }, [noteSearchRequest, setLocalSearchQuery])

  const handleNoteClick = useCallback((noteId) => {
    if (!multiSelect.isMultiSelectMode) {
      setSelectedNoteId(noteId)
    }
  }, [multiSelect.isMultiSelectMode, setSelectedNoteId])

  const handleMenuClick = useCallback((e, note) => {
    e.preventDefault();
    e.stopPropagation();
    setAnchorEl(e.currentTarget);
    setSelectedNote(note);
  }, []);

  const handleMenuClose = useCallback(() => {
    setAnchorEl(null)
    setSelectedNote(null)
  }, [])

  const handleTogglePin = useCallback(async () => {
    if (selectedNote) {
      reportResult(await togglePinNote(selectedNote.id), selectedNote.is_pinned ? '取消置顶' : '置顶')
      handleMenuClose()
    }
  }, [selectedNote, togglePinNote, handleMenuClose])

  const handleDelete = useCallback(async () => {
    if (selectedNote) {
      const { id, title } = selectedNote
      handleMenuClose()
      if (reportResult(await deleteNote(id, { nextNoteId: selectionAfterRemoval(filteredNotes, selectedNoteId, [id]) }), '删除笔记')) {
        offerNoteUndo([id], title)
      }
    }
  }, [selectedNote, deleteNote, handleMenuClose, filteredNotes, selectedNoteId])

  const handleDuplicateNote = useCallback(async () => {
    if (!selectedNote) return

    try {
      const { content } = await withFullContent(selectedNote)
      const sourceTitle = selectedNote.title && selectedNote.title !== '无标题' && selectedNote.title !== 'Untitled'
        ? selectedNote.title
        : ''

      const duplicated = await createNote({
        title: sourceTitle ? `${sourceTitle} ${t('notes.copySuffix')}` : '',
        content: content || '',
        tags: Array.isArray(selectedNote.tags) ? selectedNote.tags.join(',') : (selectedNote.tags || ''),
        note_type: selectedNote.note_type || 'markdown',
        category: selectedNote.category || '',
      })

      if (!duplicated?.success) {
        throw new Error(duplicated?.error || t('notes.duplicateFailed'))
      }

      showSuccess(t('notes.duplicateSuccess'))
      handleMenuClose()
    } catch (error) {
      showError(error, t('notes.duplicateFailed'))
    }
  }, [selectedNote, createNote, handleMenuClose, showError, showSuccess, t])

  const handleRestore = useCallback(async () => {
    if (selectedNote) {
      reportResult(await restoreNote(selectedNote.id), '恢复笔记')
      handleMenuClose()
    }
  }, [selectedNote, restoreNote, handleMenuClose])

  const ensureDeleteSynced = useCallback(async () => {
    try {
      const syncAPI = window.electronAPI?.sync
      if (!syncAPI?.getStatus || !syncAPI?.manualSync) {
        return true
      }

      const statusResult = await syncAPI.getStatus()
      const v3Status = statusResult?.v3
      const notesSyncEnabled = Boolean(
        v3Status?.enabled && (v3Status?.config?.syncCategories || []).includes('notes')
      )

      // 未启用笔记云同步时，不阻塞本地永久删除
      if (!notesSyncEnabled) {
        return true
      }

      const syncResult = await syncAPI.manualSync()
      if (syncResult?.success === false) {
        const errorMessage = syncResult?.offline
          ? '当前离线，删除已加入同步队列。为避免条目被云端回灌，暂不执行永久删除。'
          : (syncResult?.error || '同步失败')
        showError(new Error(errorMessage), '永久删除前同步失败')
        return false
      }

      return true
    } catch (error) {
      showError(error, '永久删除前同步失败')
      return false
    }
  }, [showError])

  const handlePermanentDelete = useCallback(async () => {
    if (selectedNote) {
      if (!permanentDeleteConfirm) {
        // 第一次点击，设置确认状态
        setPermanentDeleteConfirm(true)
        // 3秒后自动重置状态
        setTimeout(() => {
          setPermanentDeleteConfirm(false)
        }, 3000)
      } else {
        // 第二次点击，执行删除
        const canDelete = await ensureDeleteSynced()
        if (!canDelete) {
          setPermanentDeleteConfirm(false)
          return
        }

        const { permanentDeleteNote } = useStore.getState()
        reportResult(await permanentDeleteNote(selectedNote.id), '永久删除')
        setPermanentDeleteConfirm(false)
        handleMenuClose()
      }
    }
  }, [selectedNote, permanentDeleteConfirm, handleMenuClose, ensureDeleteSynced])

  // 在独立窗口打开笔记
  const handleOpenStandalone = useCallback(async () => {
    if (!selectedNote) return

    try {
      await window.electronAPI.createNoteWindow(selectedNote.id)
      handleMenuClose()
    } catch (error) {
      console.error('打开独立窗口失败:', error)
      showError(error, '打开独立窗口失败')
    }
  }, [selectedNote, handleMenuClose, showError])

  // 新建一条关联这篇笔记的待办（笔记保留；以前是「转换」——建完待办把整篇笔记删掉，太危险）
  const handleConvertToTodo = useCallback(async () => {
    if (!selectedNote) return
    handleMenuClose()
    try {
      const title = String(selectedNote.title || '').trim()
      const firstLine = String(selectedNote.content || '').split('\n').map((line) => line.replace(/^#+\s*/, '').trim()).find(Boolean)
      const content = (title && title !== '无标题' ? title : firstLine || '未命名待办').slice(0, 200)
      const todo = await createTodo({ content, description: referenceLink('note', selectedNote) })
      notifyWithAction(`已新建待办「${content.slice(0, 16)}」，关联到这篇笔记`, {
        label: '查看',
        onClick: () => window.dispatchEvent(new CustomEvent('flota:open-todo', { detail: todo })),
      })
    } catch (error) {
      console.error('新建关联待办失败:', error)
      showError(error, '新建关联待办失败')
    }
  }, [selectedNote, handleMenuClose, showError])

  // 批量操作处理函数
  const handleBatchRestore = useCallback(async (selectedIds) => {
    if (selectedIds.length === 0) return
    setConfirmDialog({ open: true, type: 'restore', count: selectedIds.length, ids: selectedIds })
  }, [])

  const handleBatchDelete = useCallback(async (selectedIds) => {
    if (selectedIds.length === 0) return
    setConfirmDialog({ open: true, type: 'delete', count: selectedIds.length, ids: selectedIds })
  }, [])

  const handleConfirmAction = useCallback(async () => {
    const { type, ids } = confirmDialog
    setConfirmDialog({ open: false, type: '', count: 0, ids: [] })
    
    const result = type === 'restore' 
      ? await batchRestoreNotes(ids)
      : await batchDeleteNotes(ids, { nextNoteId: selectionAfterRemoval(filteredNotes, selectedNoteId, ids) })
    
    if (result.success) {
      multiSelect.clearSelection()
    }
  }, [confirmDialog, batchRestoreNotes, batchDeleteNotes, multiSelect, filteredNotes, selectedNoteId])

  const handleBatchPermanentDelete = useCallback(async (selectedIds) => {
    if (selectedIds.length === 0) return

    if (!batchPermanentDeleteConfirm) {
      setBatchPermanentDeleteConfirm(true)
      setTimeout(() => setBatchPermanentDeleteConfirm(false), 3000)
    } else {
      const canDelete = await ensureDeleteSynced()
      if (!canDelete) {
        setBatchPermanentDeleteConfirm(false)
        return
      }

      const result = await batchPermanentDeleteNotes(selectedIds)
      if (result.success) multiSelect.clearSelection()
      setBatchPermanentDeleteConfirm(false)
    }
  }, [batchPermanentDeleteNotes, batchPermanentDeleteConfirm, multiSelect, ensureDeleteSynced])

  const handleClearSearch = useCallback(() => {
    setLocalSearchQuery('')
  }, [setLocalSearchQuery])

  // 设置 → 笔记与文件：列表里的时间显示为「3 分钟前」或具体日期
  const noteListTime = usePrefsStore((state) => state.noteListTime)
  const noteListPreview = usePrefsStore((state) => state.noteListPreview)
  const formatDate = (value) => {
    if (noteListTime === 'absolute') {
      const date = parseNoteDate(value)
      if (!date) return t('notes.unknownTime')
      const now = new Date()
      const hm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
      if (date.toDateString() === now.toDateString()) return hm
      if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日 ${hm}`
      return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
    }
    return formatRelativeNoteTime(value, {
      locale: dateFnsZhCN,
      unknownText: t('notes.unknownTime')
    })
  }

  // 标题与摘要的计算与回收站列表共用（带缓存）
  const getNoteDisplayTitle = (note) => getNoteDisplayTitleText(note, t('notes.untitled'))
  const getNotePreviewText = (note) => getNoteRowPreview(note, t('notes.emptyNote'))

  const rowHandlersRef = useRef(null)
  rowHandlersRef.current = { multiSelect, handleNoteClick, handleMenuClick, dragHandler }
  const rowActions = useMemo(() => ({
    onClick: (e, note) => {
      const { multiSelect: ms, handleNoteClick: onSelect } = rowHandlersRef.current
      ms.handleClick(e, note.id, onSelect)
    },
    onContextMenu: (e, note) => {
      const { multiSelect: ms, handleMenuClick: openMenu } = rowHandlersRef.current
      ms.handleContextMenu(e, note.id, ms.isMultiSelectMode, () => openMenu(e, note))
    },
    onMouseDown: (e, note) => {
      const { multiSelect: ms, dragHandler: drag } = rowHandlersRef.current
      // 只在非多选模式下启用拖拽
      if (!ms.isMultiSelectMode && e.button === 0) drag.handleDragStart(e, note)
    },
    onMenuClick: (e, note) => rowHandlersRef.current.handleMenuClick(e, note),
  }), [])

  // 渲染加载状态
  const renderLoadingState = () => (
    <Box sx={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      height: '200px',
      gap: 2
    }}>
      <CircularProgress size={40} />
      <Typography variant="body2" color="text.secondary">
        {showDeleted ? t('notes.loadingTrash') : t('notes.loadingNotes')}
      </Typography>
    </Box>
  )

  // 仅在完全没有笔记数据时才显示骨架屏，
  // 已有数据时让列表保持可见，后台静默刷新，避免切换视图时闪烁
  if (isLoading && !isTransitioning && filteredNotes.length === 0) {
    return (
      <Box sx={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        minHeight: 0
      }}>
        <Box sx={{ p: 2, pb: 1, flexShrink: 0 }}>
          <Skeleton variant="rectangular" height={40} />
        </Box>
        <Box sx={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 0
        }}>
          {renderLoadingState()}
        </Box>
      </Box>
    )
  }

  return (
    <Box data-note-file-drop="true" sx={(theme) => ({
      position: 'relative',
      '&[data-file-drag-over="true"]::after': {
        content: '"松开文件，打开为新笔记"',
        position: 'absolute', inset: 6, zIndex: 20, pointerEvents: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        border: '2px dashed', borderColor: theme.palette.primary.main,
        borderRadius: 1.5, color: theme.palette.primary.main,
        backgroundColor: theme.palette.mode === 'dark' ? 'rgba(22,22,24,0.94)' : 'rgba(250,250,250,0.94)',
        fontSize: 13, fontWeight: 600,
      },
      flex: 1,
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      minHeight: 0,
      // 列表放在二级侧栏的玻璃面板里，不再单独铺底色（否则设了壁纸时与日历等视图的透明度不一致）
    })}>
      {/* 搜索框 */}
      <Box
        sx={{
          pl: NOTE_LIST_GUTTER,
          pr: NOTE_LIST_GUTTER,
          pt: LIST_SEARCH_TOP,
          pb: 1,
          flexShrink: 0
        }}
      >
        <TextField
          fullWidth
          size="small"
          placeholder={showDeleted ? placeholder.searchNotesDeleted : placeholder.searchNotes}
          value={localSearchQuery}
          onChange={(e) => setLocalSearchQuery(e.target.value)}
          sx={listSearchFieldSx}
          slotProps={{
            htmlInput: { 'aria-label': showDeleted ? placeholder.searchNotesDeleted : placeholder.searchNotes },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon color="action" />
                </InputAdornment>
              ),
              endAdornment: (
                <>
                  {localSearchQuery && (
                    <InputAdornment position="end">
                      <IconButton size="small" onClick={handleClearSearch} aria-label="清除搜索">
                        <ClearIcon />
                      </IconButton>
                    </InputAdornment>
                  )}
                <SortFilterButton
                  ref={filterAnchorRef}
                  filtersVisible={filtersVisible}
                  onToggle={toggleFiltersVisibility}
                  active={totalSelectedFilters > 0 || (!showDeleted && noteListSort !== DEFAULT_NOTE_SORT)}
                />
                </>
              )
            }
          }}
        />

        <FilterPopover
          open={filtersVisible}
          anchorRef={filterAnchorRef}
          onClose={() => { if (filtersVisible) toggleFiltersVisibility() }}
          sortOptions={showDeleted ? undefined : NOTE_SORT_OPTIONS}
          sortValue={noteListSort}
          onSortChange={setNoteListSort}
          defaultSort={DEFAULT_NOTE_SORT}
          sortDisabled={isSearching}
          sortHint={isSearching && !showDeleted ? '搜索时按相关度排序' : null}
          totalSelected={totalSelectedFilters}
          onClearAll={clearAllFilters}
          resultText={totalSelectedFilters > 0 ? `找到 ${filteredNotes.length} 篇` : `共 ${filteredNotes.length} 篇`}
        >
          <FilterContainer
            showTagFilter={true}
            selectedTags={selectedTagFilters}
            onTagsChange={setSelectedTagFilters}
            showDeleted={showDeleted}
            extraGroups={[
              <ChoiceFilter
                key="time"
                title="修改时间"
                options={[
                  { key: 'today', label: '今天' },
                  { key: '7d', label: '7 天内' },
                  { key: '30d', label: '30 天内' }
                ]}
                selectedKeys={selectedTimeFilters}
                onChange={setSelectedTimeFilters}
              />,
              <ChoiceFilter
                key="type"
                title="类型"
                options={[
                  { key: 'markdown', label: '笔记' },
                  { key: 'whiteboard', label: '画布' },
                  { key: 'clip', label: '网页剪藏' }
                ]}
                selectedKeys={selectedTypeFilters}
                onChange={setSelectedTypeFilters}
              />,
              <ChoiceFilter
                key="pin"
                title="置顶"
                options={[
                  { key: 'pinned', label: '已置顶' },
                  { key: 'unpinned', label: '未置顶' }
                ]}
                selectedKeys={selectedPinFilters}
                onChange={setSelectedPinFilters}
              />,
              <ChoiceFilter
                key="image"
                title="图片"
                options={[
                  { key: 'has', label: '有图片' },
                  { key: 'none', label: '没有图片' }
                ]}
                selectedKeys={selectedImageFilters}
                onChange={setSelectedImageFilters}
              />
            ]}
          />
        </FilterPopover>
      </Box>

      {/* 多选工具栏 */}
      {multiSelect.isMultiSelectMode && (
        <MultiSelectToolbar
          selectedCount={multiSelect.selectedIds.length}
          totalCount={filteredNotes.length}
          itemType="笔记"
          onSelectAll={() => multiSelect.selectAll(filteredNotes)}
          onSelectNone={multiSelect.selectNone}
          onDelete={showDeleted ? undefined : handleBatchDelete}
          onClose={multiSelect.exitMultiSelectMode}
          customActions={showDeleted ? [
            {
              label: t('notes.batchRestore'),
              icon: <RestoreIcon />,
              onClick: () => handleBatchRestore(multiSelect.selectedIds),
              color: 'primary'
            },
            {
              label: batchPermanentDeleteConfirm ? t('notes.confirmDelete') : t('notes.permanentDelete'),
              icon: <DeleteForeverIcon />,
              onClick: () => handleBatchPermanentDelete(multiSelect.selectedIds),
              color: batchPermanentDeleteConfirm ? 'error' : 'inherit',
              sx: batchPermanentDeleteConfirm ? {
                backgroundColor: 'error.main',
                color: 'error.contrastText',
                '&:hover': {
                  backgroundColor: 'error.dark'
                }
              } : {}
            }
          ] : []}
        />
      )}

      {/* 笔记列表 */}
      <Box sx={{
        flex: 1,
        overflow: 'auto',
        position: 'relative',
        minHeight: 0,
        scrollbarGutter: 'stable'
      }}>
        {/* 过渡加载状态 */}
        {isTransitioning && (
          <Box sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'background.paper',
            zIndex: 1
          }}>
            {renderLoadingState()}
          </Box>
        )}

        {/* 笔记内容 */}
        <Fade in={!isTransitioning} timeout={200}>
          <Box>
            {showEmpty && filteredNotes.length === 0 && (
              <Box sx={{ p: 4, textAlign: 'center' }}>
                {localSearchQuery || totalSelectedFilters ? <SearchIcon sx={{ fontSize: 36, color: 'text.secondary', mb: 2 }} /> : <NoteIcon sx={{ fontSize: 36, color: 'text.secondary', mb: 2 }} />}
                <Typography variant="subtitle1" color="text.primary" sx={{ fontWeight: 600 }}>
                  {localSearchQuery || totalSelectedFilters ? t('notes.noResults') : showDeleted ? t('notes.trashEmpty') : t('notes.noNotes')}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {localSearchQuery || totalSelectedFilters ? t('notes.noResultsDesc') : showDeleted ? t('notes.trashEmptyDesc') : t('notes.noNotesDesc')}
                </Typography>
              </Box>
            )}
              <List sx={{ py: 0, pl: NOTE_LIST_GUTTER, pr: `calc(${NOTE_LIST_GUTTER} - ${NOTE_SCROLLBAR_WIDTH})` }}>
                <TransitionGroup component={null} enter={false}>
                {visibleNotes.map((note) => (
                  <NoteRowTransition key={note.id}>
                  {note.id === firstRelatedId && (
                    <Typography component="h3" sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary',
                      pl: (theme) => `calc(${theme.spacing(1.25)} + ${multiSelect.isMultiSelectMode ? 31 : 1}px)`, pt: 1, pb: 0.5 }}>
                      {t('notes.relatedResults')}
                    </Typography>
                  )}
                  <NoteRow
                    component="div"
                    note={note}
                    title={getNoteDisplayTitle(note)}
                    preview={noteListPreview ? getNotePreviewText(note) : null}
                    timeLabel={formatDate(note.updated_at || note.created_at)}
                    selected={!multiSelect.isMultiSelectMode && selectedNoteId === note.id}
                    isCurrent={selectedNoteId === note.id}
                    menuOpen={Boolean(anchorEl) && selectedNote?.id === note.id}
                    multiSelectMode={multiSelect.isMultiSelectMode}
                    checked={multiSelect.isSelected(note.id)}
                    actions={rowActions}
                  />
                  </NoteRowTransition>
                ))}
                </TransitionGroup>
              </List>
            {filteredNotes.length > renderLimit && (
              <Box ref={loadMoreRef} sx={{ height: 24 }} />
            )}
          </Box>
        </Fade>
      </Box >

      {/* 右键菜单 */}
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={handleMenuClose}
        transformOrigin={{ horizontal: 'right', vertical: 'top' }}
        anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
        slotProps={{
          paper: {
            sx: { minWidth: 180 }
          }
        }}
      >
        {
          showDeleted ? (
            [
              <MenuItem
                key="enter-multi-select"
                onClick={() => {
                  if (selectedNote?.id) {
                    multiSelect.enterMultiSelectMode(selectedNote.id)
                  }
                  handleMenuClose()
                }}
                disabled={multiSelect.isMultiSelectMode || !selectedNote?.id}
              >
                <ListItemIcon>
                  <SelectAllIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('common.enterMultiSelect')}</ListItemText>
              </MenuItem>,
              <Divider key="divider-enter-multi-select" />,
              <MenuItem key="restore" onClick={handleRestore} >
                <ListItemIcon>
                  <RestoreIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('notes.restoreNote')}</ListItemText>
              </MenuItem>,
              <MenuItem
                key="permanent-delete"
                onClick={handlePermanentDelete}
                sx={permanentDeleteConfirm ? {
                  backgroundColor: 'error.main',
                  color: 'error.contrastText',
                  '&:hover': {
                    backgroundColor: 'error.dark'
                  }
                } : {}}
              >
                <ListItemIcon>
                  <DeleteIcon fontSize="small" color={permanentDeleteConfirm ? "inherit" : "error"} />
                </ListItemIcon>
                <ListItemText>{permanentDeleteConfirm ? t('notes.confirmDelete') : t('notes.permanentDelete')}</ListItemText>
              </MenuItem>
            ]
          ) : (
            [
              <MenuItem
                key="enter-multi-select"
                onClick={() => {
                  if (selectedNote?.id) {
                    multiSelect.enterMultiSelectMode(selectedNote.id)
                  }
                  handleMenuClose()
                }}
                disabled={multiSelect.isMultiSelectMode || !selectedNote?.id}
              >
                <ListItemIcon>
                  <SelectAllIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('common.enterMultiSelect')}</ListItemText>
              </MenuItem>,
              <Divider key="divider-enter-multi-select" />,
              <MenuItem key="pin" onClick={handleTogglePin}>
                <ListItemIcon>
                  {selectedNote?.is_pinned ? (
                    <PinIcon fontSize="small" sx={{ opacity: 0.6 }} />
                  ) : (
                    <PinIcon fontSize="small" />
                  )}
                </ListItemIcon>
                <ListItemText>
                  {selectedNote?.is_pinned ? t('notes.unpinNote') : t('notes.pinNote')}
                </ListItemText>
              </MenuItem>,
              <MenuItem key="standalone" onClick={handleOpenStandalone}>
                <ListItemIcon>
                  <WindowIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('notes.openInNewWindow')}</ListItemText>
              </MenuItem>,
              <MenuItem key="convert" onClick={handleConvertToTodo}>
                <ListItemIcon>
                  <TodoIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('notes.convertToTodo')}</ListItemText>
              </MenuItem>,
              <MenuItem key="duplicate" onClick={handleDuplicateNote}>
                <ListItemIcon>
                  <CopyIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('notes.duplicateNote')}</ListItemText>
              </MenuItem>,
              <Divider key="divider" />,
              <MenuItem key="delete" onClick={handleDelete}>
                <ListItemIcon>
                  <DeleteIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('notes.deleteNote')}</ListItemText>
              </MenuItem>
            ]
          )}
      </Menu >

      {/* 批量操作确认对话框 */}
      <Dialog 
        open={confirmDialog.open} 
        onClose={() => setConfirmDialog({ open: false, type: '', count: 0, ids: [] })} 
        maxWidth="xs" 
        fullWidth
      >
        <DialogTitle>
          {confirmDialog.type === 'restore' ? '确认恢复' : '确认删除'}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            确定要{confirmDialog.type === 'restore' ? '恢复' : '删除'} {confirmDialog.count} 个笔记吗？
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDialog({ open: false, type: '', count: 0, ids: [] })}>取消</Button>
          <Button 
            onClick={handleConfirmAction} 
            color={confirmDialog.type === 'restore' ? 'primary' : 'error'} 
            variant="contained"
          >
            确认
          </Button>
        </DialogActions>
      </Dialog>
    </Box >
  )
}

export default NoteList
