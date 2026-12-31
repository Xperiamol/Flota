import { tr } from '../../utils/tr.ts'
import useGreeting from '../../hooks/useGreeting'
import QuickPromptShortcuts from './QuickPromptShortcuts'
import { GENERAL_AI_QUICK_PROMPTS, NOTE_AI_QUICK_PROMPTS, TASK_PLANNING_QUICK_PROMPTS } from '../../utils/aiQuickPrompts'
import AICapabilityTicker from './AICapabilityTicker'
import { AI_ATTACHMENT_ACCEPT, MAX_AI_ATTACHMENTS, readAIAttachment, buildAttachmentMessage } from '../../utils/aiAttachments'
import { releasePopoverFocus } from '../../utils/popoverFocus'
import { getUiLocation, getVisibleNoteId, noteWindowLocation } from '../../utils/aiCore/uiLocation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Avatar,
  Box,
  ButtonBase,
  Chip,
  IconButton,
  Popover,
  TextField,
  Typography,
  alpha
} from '@mui/material'

import {
  Close as CloseIcon,
  DragIndicator as DragIcon,
  Add as AddIcon,
  EditNote as NoteIcon,
  Send as SendIcon,
  Stop as StopIcon,
  KeyboardArrowDownRounded as ArrowDownIcon,
  HistoryRounded as HistoryIcon,
  OpenInFullRounded as OpenFullIcon
} from '../common/AppIcons'
import FloatingGlassSurface from '../common/FloatingGlassSurface'
import FlotaAIOrb from '../common/FlotaAIOrb'
import { useStore } from '../../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import useDraggableFloatingPanel from '../../hooks/useDraggableFloatingPanel'
import useAIChatSession from '../../hooks/useAIChatSession'
import { truncateText } from '../../utils/aiContextUtils'
import { withDraft, isDraftMessage } from '../../utils/aiCore/draftMessage.ts'
import { messageText } from '../../utils/aiCore/messageModel'
import { WHITEBOARD_AI_EXAMPLES } from '../../utils/whiteboardAIPrompts'
import PanelIconButton from '../common/PanelIconButton'
import { glassSx } from '../../styles/materials'
import AIModelSetupHint from './AIModelSetupHint'
import AssistantReply, { UserMessage, useAnimatedStartIndex } from './AssistantReply'

const PANEL_WIDTH = 400
const PANEL_BOTTOM_OFFSET = 24
const PANEL_RIGHT_OFFSET = 24
const PANEL_ESTIMATED_HEIGHT = 520
const PANEL_MARGIN = 12
const PANEL_MIN_WIDTH = 340
const PANEL_MIN_HEIGHT = 320

const getDefaultPosition = (size = { width: PANEL_WIDTH, height: PANEL_ESTIMATED_HEIGHT }) => ({
  x: Math.max(PANEL_MARGIN, window.innerWidth - size.width - PANEL_RIGHT_OFFSET),
  y: Math.max(PANEL_MARGIN, window.innerHeight - size.height - PANEL_BOTTOM_OFFSET)
})

const readStoredPanelSize = (key) => {
  if (!key || typeof window === 'undefined') return { width: PANEL_WIDTH, height: PANEL_ESTIMATED_HEIGHT }
  try {
    const parsed = JSON.parse(window.localStorage.getItem(`${key}.size`) || 'null')
    if (Number.isFinite(parsed?.width) && Number.isFinite(parsed?.height)) {
      return {
        width: Math.max(PANEL_MIN_WIDTH, parsed.width),
        height: Math.max(PANEL_MIN_HEIGHT, parsed.height)
      }
    }
  } catch (_) {
    // ignore invalid stored size
  }
  return { width: PANEL_WIDTH, height: PANEL_ESTIMATED_HEIGHT }
}

const writeStoredPanelSize = (key, size) => {
  if (!key || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${key}.size`, JSON.stringify(size))
  } catch (_) {
    // ignore storage failures
  }
}

interface AICommandCenterProps {
  open: boolean
  onClose: () => void
  portalContainer?: any
  notesOverride?: any[]
  selectedNoteIdOverride?: any
  updateNoteOverride?: (...args: any[]) => any
  loadNotesOverride?: (...args: any[]) => any
  onTodoUpdated?: () => void
  positionPersistKey?: string
}

const AICommandCenter = ({
  open,
  onClose,
  portalContainer,
  notesOverride,
  selectedNoteIdOverride,
  updateNoteOverride,
  loadNotesOverride,
  onTodoUpdated,
  positionPersistKey = 'flota.aiCommandCenter.position'
}: AICommandCenterProps) => {
  const inputRef = useRef(null)
  const scrollRef = useRef(null)
  const contentRef = useRef(null)
  const panelRef = useRef(null)

  const {
    notes: storeNotes,
    selectedNoteId: storeSelectedNoteId,
    setSelectedNoteId,
    aiConversations,
    aiActiveConvId,
    aiNoteConversationMap,
    aiNewChat,
    aiCommandRequest,
    aiClearCommandRequest,
    aiSwitchConv,
    setCurrentView,
    createNote,
    deleteNote,
    updateNote: storeUpdateNote,
    loadNotes: storeLoadNotes
  } = useStore(useShallow((state) => ({
    notes: state.notes,
    // 只认主窗口正在显示的笔记：在待办、日历等页面打开时不关联任何笔记
    selectedNoteId: getVisibleNoteId(state),
    setSelectedNoteId: state.setSelectedNoteId,
    aiConversations: state.aiConversations,
    aiActiveConvId: state.aiActiveConvId,
    aiNoteConversationMap: state.aiNoteConversationMap,
    aiNewChat: state.aiNewChat,
    aiCommandRequest: state.aiCommandRequest,
    aiClearCommandRequest: state.aiClearCommandRequest,
    aiSwitchConv: state.aiSwitchConv,
    setCurrentView: state.setCurrentView,
    createNote: state.createNote,
    deleteNote: state.deleteNote,
    updateNote: state.updateNote,
    loadNotes: state.loadNotes,
  })))
  const notes = notesOverride ?? storeNotes
  const selectedNoteId = selectedNoteIdOverride !== undefined ? selectedNoteIdOverride : storeSelectedNoteId
  const updateNote = updateNoteOverride ?? storeUpdateNote
  const loadNotes = loadNotesOverride ?? storeLoadNotes
  const noteConversationId = selectedNoteId == null ? null : aiNoteConversationMap?.[String(selectedNoteId)] || null
  // 选中了笔记 → 只显示该笔记自己的对话（没有则为空，开新对话）。
  // 未选中任何笔记（通用聊天）→ 跟随全局活动对话。
  // 关键：选中笔记时绝不回退到 aiActiveConvId，否则切到「尚无对话的笔记」会串显示上一条/通用对话。
  const currentConversationId = selectedNoteId != null ? noteConversationId : (aiActiveConvId || null)
  const currentConversation = useMemo(
    () => aiConversations.find((conversation) => conversation.id === currentConversationId) || null,
    [aiConversations, currentConversationId]
  )
  const isTaskPlanning = currentConversation?.mode === 'task-planning'
    || currentConversation?.source === 'task-planning'

  const [input, setInput] = useState('')
  const [attachments, setAttachments] = useState([])
  const [attachmentLoading, setAttachmentLoading] = useState(false)
  const [attachmentError, setAttachmentError] = useState('')
  const attachmentEpochRef = useRef(0)
  const attachmentReadingRef = useRef(false)
  const attachmentInputRef = useRef(null)
  const ingestAttachments = async (files) => {
    if (attachmentReadingRef.current) { setAttachmentError(tr('正在读取附件，请稍后再添加')); return }
    const epoch = attachmentEpochRef.current
    const incoming = Array.from(files || [])
    if (!incoming.length) return
    attachmentReadingRef.current = true
    setAttachmentLoading(true)
    setAttachmentError('')
    const added = [], errors = []
    const room = Math.max(0, MAX_AI_ATTACHMENTS - attachments.length)
    if (incoming.length > room) errors.push(tr('最多添加 {0} 个附件', MAX_AI_ATTACHMENTS))
    for (const file of incoming.slice(0, room)) {
      try { added.push(await readAIAttachment(file, { visionEnabled })) }
      catch (error) { errors.push(error.message) }
    }
    if (epoch !== attachmentEpochRef.current) return
    setAttachments(previous => [...previous, ...added].slice(0, MAX_AI_ATTACHMENTS))
    setAttachmentError(errors.join(tr('；')))
    attachmentReadingRef.current = false
    setAttachmentLoading(false)
  }
  const handleAttachmentDrop = event => {
    if (!event.dataTransfer?.files?.length) return
    event.preventDefault()
    event.stopPropagation()
    ingestAttachments(event.dataTransfer.files)
  }
  const handleAttachmentPaste = event => {
    const files = Array.from<DataTransferItem>(event.clipboardData?.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(Boolean)
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    ingestAttachments(files)
  }
  const [position, setPosition] = useState(null)
  const [panelSize, setPanelSize] = useState(() => readStoredPanelSize(positionPersistKey))
  const [resizing, setResizing] = useState(false)
  const resizeStateRef = useRef(null)
  const { dragging, handleDragStart, restorePosition } = useDraggableFloatingPanel({
    panelRef,
    position,
    setPosition,
    margin: PANEL_MARGIN,
    estimatedWidth: panelSize.width,
    estimatedHeight: panelSize.height,
    persistKey: positionPersistKey
  })

  const handleResizeStart = useCallback((event) => {
    if (event.button !== 0) return
    const rect = panelRef.current?.getBoundingClientRect()
    if (!rect) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    resizeStateRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      width: rect.width,
      height: rect.height,
      left: rect.left,
      top: rect.top
    }
    setResizing(true)
  }, [])

  useEffect(() => {
    if (!resizing) return undefined
    const handleMove = (event) => {
      const start = resizeStateRef.current
      if (!start) return
      const maxWidth = Math.max(PANEL_MIN_WIDTH, window.innerWidth - start.left - PANEL_MARGIN)
      const maxHeight = Math.max(PANEL_MIN_HEIGHT, window.innerHeight - start.top - PANEL_MARGIN)
      setPanelSize({
        width: Math.min(maxWidth, Math.max(PANEL_MIN_WIDTH, start.width + event.clientX - start.startX)),
        height: Math.min(maxHeight, Math.max(PANEL_MIN_HEIGHT, start.height + event.clientY - start.startY))
      })
    }
    const handleUp = () => {
      resizeStateRef.current = null
      setResizing(false)
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleUp)
    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleUp)
    }
  }, [resizing])

  useEffect(() => {
    writeStoredPanelSize(positionPersistKey, panelSize)
  }, [panelSize, positionPersistKey])

  useEffect(() => {
    const handleViewportResize = () => {
      setPanelSize((current) => ({
        width: Math.min(current.width, Math.max(PANEL_MIN_WIDTH, window.innerWidth - PANEL_MARGIN * 2)),
        height: Math.min(current.height, Math.max(PANEL_MIN_HEIGHT, window.innerHeight - PANEL_MARGIN * 2))
      }))
    }
    window.addEventListener('resize', handleViewportResize)
    return () => window.removeEventListener('resize', handleViewportResize)
  }, [])

  const currentNote = useMemo(
    () => notes.find(note => String(note.id) === String(selectedNoteId)),
    [notes, selectedNoteId]
  )

  const isCanvas = currentNote?.note_type === 'whiteboard' && !isTaskPlanning
  const quickPrompts = isTaskPlanning ? TASK_PLANNING_QUICK_PROMPTS : isCanvas ? WHITEBOARD_AI_EXAMPLES : currentNote ? NOTE_AI_QUICK_PROMPTS : GENERAL_AI_QUICK_PROMPTS

  const defaultTitle = currentNote ? tr('关于「{0}」', truncateText(currentNote.title || tr('未命名'), 18)) : tr('新对话')

  const resetAttachments = () => {
    attachmentEpochRef.current += 1
    attachmentReadingRef.current = false
    setAttachments([])
    setAttachmentError('')
    setAttachmentLoading(false)
  }

  // 会话、发送、流式、确认卡执行：与 AI 页面共用 useAIChatSession
  const {
    messages,
    displayMessages,
    executingActionIds,
    awaitingConfirm,
    modelReady,
    visionEnabled,
    configureButtonRef,
    loading,
    draft,
    activeTool,
    thinkingPhrase,
    send,
    cancel: handleCancel,
    retryLast: handleRetry,
    executeAction: handleExecuteAction,
    dismissAction: handleDismissAction,
    restoreAction: handleRestoreAction,
    undoMemory: handleUndoMemory,
  } = useAIChatSession({
    conversationId: currentConversationId,
    noteId: selectedNoteId,
    scene: 'floating_panel',
    requestPrefix: 'aicc',
    // 独立笔记窗口只有这一篇笔记；主窗口按当前页面判断
    getLocation: () => (selectedNoteIdOverride !== undefined ? noteWindowLocation(selectedNoteIdOverride) : getUiLocation(useStore.getState())),
    defaultTitle,
    actionDeps: { currentNote, notes, createNote, deleteNote, updateNote, loadNotes, setSelectedNoteId },
    onTodoUpdated,
    onConversationSwitched: () => {
      resetAttachments()
      setInput('')
    },
    onSendAccepted: () => {
      setInput('')
      setAttachments([])
      setAttachmentError('')
      // 自己发出的消息总要看得到：回到底部并恢复自动跟随
      window.requestAnimationFrame(() => scrollToBottom())
    },
    onSendSettled: () => window.setTimeout(() => inputRef.current?.focus(), 30),
  })

  const allMessages = useMemo(() => withDraft(messages, draft, loading), [messages, draft, loading])
  const animatedStartIndex = useAnimatedStartIndex(currentConversationId, allMessages.length, loading, open)

  useEffect(() => {
    if (!open) return
    setPosition(prev => prev || restorePosition(getDefaultPosition(panelSize)))
    const timer = window.setTimeout(() => {
      if (document.activeElement !== configureButtonRef.current) inputRef.current?.focus()
    }, 120)
    return () => window.clearTimeout(timer)
  // 仅在打开时恢复一次；拖动缩放过程中不抢回输入框焦点。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 是否停在底部：上滑查看历史时不自动跟随，改为在右下角显示「回到底部」按钮
  const [atBottom, setAtBottom] = useState(true)
  const [hasNewBelow, setHasNewBelow] = useState(false)
  const atBottomRef = useRef(true)
  const loadingRef = useRef(loading)
  loadingRef.current = loading
  const handleMessagesScroll = useCallback(() => {
    const node = scrollRef.current
    if (!node) return
    const near = node.scrollHeight - node.scrollTop - node.clientHeight <= 80
    if (near !== atBottomRef.current) {
      atBottomRef.current = near
      setAtBottom(near)
    }
    if (near) setHasNewBelow(false)
  }, [])
  const scrollToBottom = useCallback((behavior = 'auto') => {
    const node = scrollRef.current
    if (!node) return
    node.scrollTo({ top: node.scrollHeight, behavior })
    atBottomRef.current = true
    setAtBottom(true)
    setHasNewBelow(false)
  }, [])

  // 平滑吐字在动画帧里改变内容高度，用 ResizeObserver 观察内容容器才能持续贴底
  useEffect(() => {
    if (!open) return undefined
    const contentNode = contentRef.current
    if (!contentNode || typeof ResizeObserver !== 'function') return undefined
    let prevHeight = contentNode.offsetHeight
    const observer = new ResizeObserver(() => {
      const scrollNode = scrollRef.current
      if (!scrollNode) return
      const nextHeight = contentNode.offsetHeight
      if (atBottomRef.current) {
        scrollNode.scrollTop = scrollNode.scrollHeight
      } else if (nextHeight > prevHeight && loadingRef.current) {
        setHasNewBelow(true)
      }
      prevHeight = nextHeight
    })
    observer.observe(contentNode)
    return () => observer.disconnect()
  }, [open])

  useEffect(() => {
    if (!open) return
    const node = scrollRef.current
    if (!node) return
    if (atBottomRef.current) {
      node.scrollTop = node.scrollHeight
    } else if (allMessages.length > 0) {
      setHasNewBelow(true)
    }
  }, [allMessages.length, open])

  // 切换对话或重新打开小窗：直接看到最新一条
  useEffect(() => {
    if (!open) return undefined
    const frame = window.requestAnimationFrame(() => scrollToBottom())
    return () => window.cancelAnimationFrame(frame)
  }, [currentConversationId, open, scrollToBottom])

  // 「修改」：把焦点交给输入框，用户直接说要改哪里；AI 给出新方案后旧卡自动失效
  const handleReviseAction = useCallback(() => {
    setInput((prev) => (prev.trim() ? prev : tr('改一下：')))
    window.requestAnimationFrame(() => {
      const node = inputRef.current
      if (!node) return
      node.focus()
      const end = node.value.length
      node.setSelectionRange?.(end, end)
    })
  }, [])
  const handleNewChat = useCallback(() => {
    if (selectedNoteId == null) {
      aiNewChat()
      return
    }
    aiNewChat({
      noteId: selectedNoteId,
      title: currentNote ? tr('关于「{0}」', truncateText(currentNote.title || tr('未命名'), 18)) : tr('新对话')
    })
  }, [aiNewChat, currentNote, selectedNoteId])

  // 发送：附件拼进消息内容，其余交给共用会话逻辑
  const handleSend = useCallback((overridePrompt?: string) => {
    if (attachmentLoading || attachmentReadingRef.current) return false
    const sentAttachments = overridePrompt != null ? [] : attachments
    const text = (overridePrompt ?? input).trim()
    if (!text && !sentAttachments.length) return false
    return send({ text, content: sentAttachments.length ? buildAttachmentMessage(text, sentAttachments) : text })
  }, [attachmentLoading, attachments, input, send])

  useEffect(() => {
    if (!open || !aiCommandRequest?.prompt) return
    const { prompt, autoSend } = aiCommandRequest
    if (autoSend && modelReady === null) return
    if (loading) {
      setInput(prompt)
      return
    }
    aiClearCommandRequest?.()
    if (autoSend) {
      if (!modelReady) setInput((current) => current || prompt)
      handleSend(prompt)
    } else {
      setInput(prompt)
      window.setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [aiClearCommandRequest, aiCommandRequest, handleSend, loading, modelReady, open])

  const handleKeyDown = (event) => {
    // 输入法组字时的回车是确认候选词，不能当成发送
    if (event.nativeEvent?.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.currentTarget.blur()
      return
    }
    // 输入框为空时按 ↑ 取回上一条自己发的内容，方便改一改再问
    if (event.key === 'ArrowUp' && !input) {
      const lastUser = [...messages].reverse().find((message) => message.role === 'user')
      const text = messageText(lastUser?.content)
      if (text) {
        event.preventDefault()
        setInput(String(text))
      }
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      handleSend()
    }
  }

  // 历史对话：只列当前范围（当前笔记的对话，或没选笔记时的通用对话）
  const [historyAnchor, setHistoryAnchor] = useState(null)
  const closeHistory = () => { releasePopoverFocus(); setHistoryAnchor(null) }
  const scopedConversations = useMemo(() => aiConversations
    .filter((conversation) => (selectedNoteId == null
      ? conversation.noteId == null
      : String(conversation.noteId) === String(selectedNoteId)))
    .filter((conversation) => conversation.messages?.length > 0 || conversation.id === currentConversationId)
    .slice()
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 30), [aiConversations, currentConversationId, selectedNoteId])
  const lastAssistantIndex = useMemo(() => {
    for (let i = allMessages.length - 1; i >= 0; i -= 1) {
      const m = allMessages[i]
      if (m.role === 'assistant' && (isDraftMessage(m) || displayMessages.has(m))) return i
    }
    return -1
  }, [allMessages, displayMessages])
  const longConversation = messages.length >= 24

  const { title: greetingTitle } = useGreeting({ enabled: false })
  const showQuickPrompts = allMessages.length === 0
  const compactEmptyState = panelSize.height < 430
  const resolvedPosition = position || getDefaultPosition(panelSize)

  return (
    <FloatingGlassSurface
      onDrop={handleAttachmentDrop}
      onDragOver={event => {
        if (Array.from(event.dataTransfer?.types || []).includes('Files')) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy' }
      }}
      ref={panelRef}
      open={open}
      layer="aiPanel"
      ariaLabel={tr('问 AI')}
      material="frosted"
      position={resolvedPosition}
      width={panelSize.width}
      minWidth={PANEL_MIN_WIDTH}
      maxWidth={`calc(100vw - ${PANEL_RIGHT_OFFSET * 2}px)`}
      maxHeight={`calc(100vh - ${PANEL_BOTTOM_OFFSET * 2}px)`}
      portalContainer={portalContainer}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: panelSize.height,
        minHeight: PANEL_MIN_HEIGHT,
        transition: resizing ? 'none' : 'box-shadow 160ms ease, border-color 160ms ease',
        animation: 'aiPanelEnter 180ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        '@keyframes aiPanelEnter': {
          from: { transform: 'translateY(6px) scale(0.985)' },
          to: { transform: 'translateY(0) scale(1)' }
        },
        '@media (prefers-reduced-motion: reduce)': { animation: 'none' }
      }}
    >
      <Box
        onMouseDown={handleDragStart}
        sx={(theme) => ({
          px: 1.5,
          py: 0.75,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          boxShadow: `inset 0 -1px 0 ${alpha(theme.palette.common.white, theme.palette.mode === 'dark' ? 0.03 : 0.36)}`,
          cursor: dragging ? 'grabbing' : 'grab',
          userSelect: 'none',
          bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.09 : 0.1)
        })}
      >
        <DragIcon sx={{ fontSize: 15, color: 'text.disabled', opacity: 0.55 }} />
        <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2 }}>
          {isTaskPlanning ? tr('AI 任务规划') : tr('问 AI')}
        </Typography>
        {currentNote && (
          <Chip
            size="small"
            icon={<NoteIcon sx={{ fontSize: 14 }} />}
            label={truncateText(currentNote.title || tr('未命名'), 18)}
            variant="outlined"
            sx={(theme) => ({
              height: 22,
              fontSize: 11,
              borderRadius: 1,
              bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.08 : 0.18),
              boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.common.white, theme.palette.mode === 'dark' ? 0.035 : 0.32)}`,
              borderColor: 'transparent',
              '& .MuiChip-icon': { ml: 0.5, mr: -0.25 },
              '& .MuiChip-label': { px: 0.75 }
            })}
          />
        )}
        <Box sx={{ flex: 1 }} />
        <PanelIconButton title={tr('历史对话')} onClick={(event) => setHistoryAnchor(event.currentTarget)} sx={{ mr: 0.25 }}>
          <HistoryIcon />
        </PanelIconButton>
        <PanelIconButton title={tr('新建对话')} onClick={handleNewChat} disabled={messages.length === 0} sx={{ mr: 0.25 }}>
          <AddIcon />
        </PanelIconButton>
        <PanelIconButton title={tr('关闭')} onClick={onClose}>
          <CloseIcon />
        </PanelIconButton>
      </Box>

      <Box sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <Box
        ref={scrollRef}
        onScroll={handleMessagesScroll}
        sx={(theme) => ({
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          px: 1.5,
          py: 1.1,
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.03 : 0.045)
        })}
      >
        {showQuickPrompts && (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: compactEmptyState ? 0.6 : 0.85 }}>
            <Box
              aria-hidden
              sx={{
                position: 'relative',
                width: '100%',
                height: compactEmptyState ? 86 : 108,
                flexShrink: 0,
                overflow: 'visible'
              }}
            >
              <FlotaAIOrb
                sx={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: `translate(-50%, -50%) scale(${compactEmptyState ? 0.44 : 0.52})`,
                  transformOrigin: 'center'
                }}
              />
            </Box>

            <Box sx={{ textAlign: 'center', px: 1, mt: compactEmptyState ? -0.2 : -0.45 }}>
              <Typography sx={{ fontSize: compactEmptyState ? 14 : 15, fontWeight: 550, lineHeight: 1.35 }}>
                {isTaskPlanning ? tr('AI 任务规划') : isCanvas ? tr('想把什么画出来？') : greetingTitle}
              </Typography>
              {!compactEmptyState && (isTaskPlanning || isCanvas) && (
                <Typography color="text.secondary" sx={{ mt: 0.25, fontSize: 11.5, lineHeight: 1.55 }}>
                  {isTaskPlanning
                    ? tr('从一个模板开始，或直接告诉我你想完成什么')
                    : isCanvas ? tr('画图、改图、读图，都可以从一句话开始') : tr('管理笔记、查询待办、搜索记忆，或者聊聊天')}
                </Typography>
              )}
            </Box>

            {!isTaskPlanning && !isCanvas && <AICapabilityTicker onSelect={prompt => { setInput(prompt); inputRef.current?.focus() }} sx={{ width: '100%', maxWidth: 380, mt: .5 }} />}

            <QuickPromptShortcuts defaults={quickPrompts} scope={isTaskPlanning ? 'planning' : isCanvas ? 'canvas' : currentNote ? 'note' : 'general'} onSelect={prompt => { setInput(prompt); inputRef.current?.focus() }} />
          </Box>
        )}

        <Box ref={contentRef}>
          {allMessages.map((msg, index) => {
            const draftItem = isDraftMessage(msg)
            if (!draftItem && !displayMessages.has(msg)) return null
            const animateEnter = index >= animatedStartIndex
            if (msg.role === 'user') {
              return <UserMessage key={index} msg={msg} compact animateEnter={animateEnter} />
            }
            return (
              <AssistantReply
                key={index}
                msg={msg}
                compact
                streaming={draftItem}
                activeTool={draftItem ? activeTool : null}
                thinkingPhrase={draftItem ? thinkingPhrase : ''}
                last={index === lastAssistantIndex}
                animateEnter={animateEnter}
                loading={loading}
                executingActionIds={executingActionIds}
                onExecuteAction={handleExecuteAction}
                onDismissAction={handleDismissAction}
                onRestoreAction={handleRestoreAction}
                onReviseAction={handleReviseAction}
                onRetry={handleRetry}
                onContinue={() => handleSend(tr('继续'))}
                onUndoMemory={handleUndoMemory}
              />
            )
          })}
        </Box>
      </Box>

        {/* 回到底部：上滑查看历史、下面又有新内容时出现；毛玻璃圆钮 */}
        <ButtonBase
          aria-label={hasNewBelow ? tr('有新内容，回到底部') : tr('回到底部')}
          onClick={() => scrollToBottom('smooth')}
          tabIndex={atBottom ? -1 : 0}
          sx={(theme) => {
            const dark = theme.palette.mode === 'dark'
            return {
              position: 'absolute',
              right: 12,
              bottom: 10,
              zIndex: 3,
              width: 32,
              height: 32,
              borderRadius: '50%',
              color: 'text.primary',
              ...glassSx(theme, 'popover', { radius: '50%' }),
              opacity: atBottom ? 0 : 1,
              transform: atBottom ? 'translateY(6px) scale(0.9)' : 'translateY(0) scale(1)',
              pointerEvents: atBottom ? 'none' : 'auto',
              transition: 'opacity 180ms ease, transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1), background-color 150ms ease',
              '&:hover': { backgroundColor: dark ? 'rgba(60,60,68,0.7)' : 'rgba(255,255,255,0.85)' },
            }
          }}
        >
          <ArrowDownIcon sx={{ fontSize: 20 }} />
          {hasNewBelow && (
            <Box sx={{ position: 'absolute', top: 2, right: 2, width: 8, height: 8, borderRadius: '50%', bgcolor: 'primary.main', boxShadow: (theme) => `0 0 0 2px ${theme.palette.background.paper}` }} />
          )}
        </ButtonBase>
      </Box>

      {/* 对话很长时提示开新对话：上下文越长，回答越慢、越容易跑题 */}
      {longConversation && !loading && (
        <Box sx={{ mx: 1.5, mt: 0.75, display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ flex: 1, fontSize: 11.5, color: 'text.secondary' }}>{tr('对话已经很长了，换个话题时新建对话，回答会更快更准')}</Typography>
          <ButtonBase onClick={handleNewChat} sx={{ fontSize: 12, fontWeight: 600, color: 'primary.main', borderRadius: 1, px: 0.5 }}>{tr('新建对话')}</ButtonBase>
        </Box>
      )}

      <Box sx={{ px: 1.5, display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
        {attachments.map(item => <Chip key={item.id} size="small" label={item.name}
          avatar={item.kind === 'image' ? <Avatar src={item.dataUrl} /> : undefined}
          onDelete={() => setAttachments(items => items.filter(value => value.id !== item.id))}
          sx={{ maxWidth: '100%' }} />)}
        {attachmentLoading && <Typography variant="caption">{tr('正在读取附件…')}</Typography>}
        {attachmentError && <Typography role="alert" variant="caption" color="error" sx={{ width: '100%' }}>{attachmentError}</Typography>}
      </Box>
      {/* 输入区：一个圆角输入框，发送按钮放在框内右下角 */}
      <Box sx={{ px: 1.25, pt: 0.75, pb: 1.25 }}>
      <AIModelSetupHint modelReady={modelReady} buttonRef={configureButtonRef} />
      <Box sx={(theme) => {
        const dark = theme.palette.mode === 'dark'
        return {
          display: 'flex',
          alignItems: 'flex-end',
          gap: 0.75,
          pl: 1.5,
          pr: 0.75,
          py: 0.75,
          borderRadius: 1.5,
          border: `1px solid ${dark ? 'rgba(255,255,255,0.10)' : 'rgba(22,22,24,0.10)'}`,
          bgcolor: dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.78)',
          boxShadow: dark
            ? 'inset 0 1px 0 rgba(255,255,255,0.06)'
            : 'inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 3px rgba(22,22,24,0.05)',
          transition: 'border-color 160ms ease, box-shadow 160ms ease',
          '&:focus-within': {
            borderColor: alpha(theme.palette.primary.main, dark ? 0.55 : 0.45),
            boxShadow: `0 0 0 3px ${alpha(theme.palette.primary.main, dark ? 0.16 : 0.1)}`,
          },
        }
      }}>
        <input ref={attachmentInputRef} type="file" hidden multiple accept={AI_ATTACHMENT_ACCEPT}
          onChange={event => { ingestAttachments(event.target.files); event.target.value = '' }} />
        <IconButton
          size="small"
          centerRipple={false}
          aria-label={tr('添加图片或文本文件')}
          onClick={() => attachmentInputRef.current?.click()}
          disabled={attachmentLoading}
          sx={(theme) => ({
            flexShrink: 0,
            width: 30,
            height: 30,
            p: 0,
            borderRadius: 1,
            color: 'text.secondary',
            overflow: 'hidden',
            '& .MuiTouchRipple-root': { inset: 0, borderRadius: 'inherit', overflow: 'hidden' },
            '& .MuiTouchRipple-child': { borderRadius: '8px !important' },
            '&:hover': {
              color: 'text.primary',
              bgcolor: alpha(theme.palette.text.primary, 0.06),
            },
            transition: 'background-color 160ms ease, color 160ms ease',
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          })}
        >
          <AddIcon sx={{ fontSize: 18 }} />
        </IconButton>
        <TextField
          onPaste={handleAttachmentPaste}
          inputRef={inputRef}
          fullWidth
          multiline
          maxRows={5}
          placeholder={awaitingConfirm
            ? tr('回复「好的」即可确认，或说说要改哪里…')
            : isTaskPlanning
            ? tr('告诉我你的目标、期限或当前困难…')
            : isCanvas ? tr('描述你想画什么、改哪里，或问问这张图…') : currentNote ? tr('就「{0}」问点什么…', truncateText(currentNote.title || tr('未命名'), 14)) : tr('问 AI 任何问题…')}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={handleKeyDown}
          variant="standard"
          slotProps={{
            input: {
              disableUnderline: true,
              sx: { fontSize: 13.5, lineHeight: 1.55, py: '5px' }
            }
          }}
        />
        <IconButton
          disableRipple={false}
          centerRipple={false}
          size="small"
          onClick={loading ? handleCancel : () => handleSend()}
          disabled={loading ? false : (attachmentLoading || (!input.trim() && !attachments.length))}
          aria-label={loading ? tr('停止生成') : tr('发送')}
          sx={(theme) => ({
            flexShrink: 0,
            width: 30,
            height: 30,
            borderRadius: 1,
            bgcolor: loading
              ? alpha(theme.palette.error.main, 0.12)
              : (input.trim() ? theme.palette.primary.main : 'transparent'),
            color: loading
              ? theme.palette.error.main
              : (input.trim() ? theme.palette.primary.contrastText : theme.palette.text.disabled),
            '&:hover': {
              bgcolor: loading
                ? alpha(theme.palette.error.main, 0.2)
                : (input.trim() ? theme.palette.primary.dark : 'transparent')
            },
            '&.Mui-disabled': { color: theme.palette.text.disabled },
            overflow: 'hidden',
            '& .MuiTouchRipple-root': { inset: 0, borderRadius: 'inherit', overflow: 'hidden' },
            '& .MuiTouchRipple-child': { borderRadius: '8px !important' },
            transition: 'background-color 160ms ease, color 160ms ease'
          })}
        >
          {loading ? <StopIcon sx={{ fontSize: 16 }} /> : <SendIcon sx={{ fontSize: 16 }} />}
        </IconButton>
      </Box>
      </Box>

      <Popover
        open={Boolean(historyAnchor)}
        anchorEl={historyAnchor}
        onClose={closeHistory}
        container={portalContainer || undefined}
        // AI 小窗本身在 1340 层，弹出的历史列表要在它上面
        sx={{ zIndex: 1400 }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 0.5, width: 280, maxHeight: 360, p: 0.75, borderRadius: 1.5, display: 'flex', flexDirection: 'column' } } }}
      >
        <Typography sx={{ px: 1, pt: 0.5, pb: 0.75, fontSize: 12, fontWeight: 600, color: 'text.secondary' }}>
          {currentNote ? tr('「{0}」的对话', truncateText(currentNote.title || tr('未命名'), 14)) : tr('最近的对话')}
        </Typography>
        <Box sx={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {scopedConversations.length === 0 && (
            <Typography sx={{ px: 1, py: 1.5, fontSize: 13, color: 'text.secondary' }}>{tr('还没有历史对话')}</Typography>
          )}
          {scopedConversations.map((conversation) => {
            const active = conversation.id === currentConversationId
            return (
              <ButtonBase key={conversation.id}
                onClick={() => { closeHistory(); if (!active) aiSwitchConv(conversation.id) }}
                sx={(theme) => ({
                  width: '100%', justifyContent: 'flex-start', gap: 1, px: 1, py: 0.75, borderRadius: 1, textAlign: 'left',
                  bgcolor: active ? alpha(theme.palette.primary.main, 0.1) : 'transparent',
                  '&:hover': { bgcolor: active ? alpha(theme.palette.primary.main, 0.14) : 'action.hover' },
                })}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: 13, fontWeight: active ? 600 : 500 }}>{conversation.title || tr('新对话')}</Typography>
                  <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>
                    {formatConversationTime(conversation.updatedAt)} · {conversation.messages?.length || 0}{' '}{tr('条消息')}</Typography>
                </Box>
              </ButtonBase>
            )
          })}
        </Box>
        <ButtonBase onClick={() => { closeHistory(); onClose?.(); setCurrentView('ai') }}
          sx={(theme) => ({ mt: 0.5, pt: 0.75, pb: 0.25, gap: 0.5, fontSize: 12.5, color: 'primary.main', borderTop: `1px solid ${theme.palette.divider}`, borderRadius: 0 })}>
          <OpenFullIcon sx={{ fontSize: 14 }} />{tr('在 AI 页面查看全部对话')}</ButtonBase>
      </Popover>

      <Box
        role="separator"
        aria-label={tr('拖拽调整 AI 小窗大小')}
        aria-orientation="horizontal"
        onPointerDown={handleResizeStart}
        sx={(theme) => ({
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: 20,
          height: 20,
          zIndex: 4,
          cursor: 'nwse-resize',
          touchAction: 'none',
          opacity: resizing ? 0.72 : 0.22,
          transition: 'opacity 140ms ease',
          '&:hover': { opacity: 0.72 },
          '&::before, &::after': {
            content: '""',
            position: 'absolute',
            right: 4,
            bottom: 6,
            height: '1px',
            borderRadius: '999px',
            bgcolor: alpha(theme.palette.text.primary, 0.72),
            transform: 'rotate(-45deg)',
            transformOrigin: 'right center'
          },
          '&::before': { width: 9 },
          '&::after': { width: 5, right: 4, bottom: 3 }
        })}
      />
    </FloatingGlassSurface>
  )
}

const formatConversationTime = (value) => {
  if (!value) return ''
  const date = new Date(value)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return tr('昨天')
  return `${date.getMonth() + 1}/${date.getDate()}`
}

export default AICommandCenter
