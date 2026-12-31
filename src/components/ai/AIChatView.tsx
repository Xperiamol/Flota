import { tr } from '../../utils/tr.ts'
import useGreeting from '../../hooks/useGreeting'
import GreetingSuggestions, { GreetingLine } from './GreetingSuggestions'
import QuickPromptShortcuts from './QuickPromptShortcuts'
import { GENERAL_AI_QUICK_PROMPTS, TASK_PLANNING_QUICK_PROMPTS } from '../../utils/aiQuickPrompts'
import AICapabilityTicker from './AICapabilityTicker'
import { releasePopoverFocus } from '../../utils/popoverFocus'
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import {
  Box, Typography, TextField, IconButton, Paper,
  Menu, MenuItem, Button
} from '@mui/material'
import { useTheme, alpha } from '@mui/material/styles'
import {
  Send as SendIcon,
  Stop as StopIcon,
  Close as CloseIcon,
} from '../common/AppIcons'
import { useStore } from '../../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import FlotaAIOrb from '../common/FlotaAIOrb'
import { truncateText } from '../../utils/aiContextUtils'
import { getUiLocation } from '../../utils/aiCore/uiLocation'
import { stripInternalActionAnnotations } from '../../utils/aiCore/pendingActions'
import { withDraft, isDraftMessage } from '../../utils/aiCore/draftMessage.ts'
import { floatingComposerDockSx, floatingComposerSx, floatingComposerSendSx } from '../../styles/floatingComposerSx'
import WinterTrim from '../common/WinterTrim'
import { messageText } from '../../utils/aiCore/messageModel'
import useAIChatSession from '../../hooks/useAIChatSession'
import { notifyError, notifySuccess } from '../../utils/notify'
import { isImeComposing } from '../../utils/imeUtils'
import { useReleaseBlocker } from '../../utils/releaseGuard'
import AIModelSetupHint from './AIModelSetupHint'
import AssistantReply, { UserMessage, useAnimatedStartIndex } from './AssistantReply'

// 多模态：粘贴 / 拖拽 图片
const MAX_IMAGES = 4
const MAX_IMAGE_BYTES = 6 * 1024 * 1024 // 6MB

interface AIChatViewProps {
  onTodoUpdated?: () => void
}

export default function AIChatView({ onTodoUpdated }: AIChatViewProps) {
  const theme = useTheme()
  const {
    notes,
    setSelectedNoteId,
    aiConversations,
    aiActiveConvId,
    aiSwitchConv,
    aiCommandRequest,
    aiClearCommandRequest,
    currentView,
    loadNotes,
    updateNote,
    createNote,
    deleteNote
  } = useStore(useShallow((state) => ({
    notes: state.notes,
    setSelectedNoteId: state.setSelectedNoteId,
    aiConversations: state.aiConversations,
    aiActiveConvId: state.aiActiveConvId,
    aiSwitchConv: state.aiSwitchConv,
    aiCommandRequest: state.aiCommandRequest,
    aiClearCommandRequest: state.aiClearCommandRequest,
    currentView: state.currentView,
    loadNotes: state.loadNotes,
    updateNote: state.updateNote,
    createNote: state.createNote,
    deleteNote: state.deleteNote,
  })))

  const [input, setInput] = useState('')
  const [pendingImages, setPendingImages] = useState([]) // [{ id, dataUrl }]
  useReleaseBlocker(pendingImages.length > 0)
  const [messageContextMenu, setMessageContextMenu] = useState(null)
  const [inputContextMenu, setInputContextMenu] = useState(null)

  const scrollRef = useRef(null)
  const contentRef = useRef(null)
  const stickToBottomRef = useRef(true)
  const inputRef = useRef(null)
  const pendingScrollToLatestConvRef = useRef(null)
  const forceScrollToBottom = useCallback(() => {
    const node = scrollRef.current
    if (!node) return
    stickToBottomRef.current = true
    node.scrollTop = node.scrollHeight
  }, [])
  const currentConversationId = aiActiveConvId || null
  const currentConversation = useMemo(
    () => aiConversations.find((conversation) => conversation.id === currentConversationId) || null,
    [aiConversations, currentConversationId]
  )
  const isTaskPlanning = currentConversation?.mode === 'task-planning'
    || currentConversation?.source === 'task-planning'
  const emptyStateActions = isTaskPlanning ? TASK_PLANNING_QUICK_PROMPTS : GENERAL_AI_QUICK_PROMPTS

  // 会话、发送、流式、确认卡执行：与「问 AI」小窗共用 useAIChatSession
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
    backgroundStreamingId: streamingConvId,
    activeTool,
    thinkingPhrase,
    send,
    cancel: handleCancel,
    cancelConversation,
    retryLast,
    executeAction: handleExecuteAction,
    dismissAction: handleDismissAction,
    restoreAction: handleRestoreAction,
    undoMemory: handleUndoMemory,
  } = useAIChatSession({
    conversationId: currentConversationId,
    // 独立 AI 页面不预设当前笔记：历史对话保留自身归属，不跟随后台选中的笔记
    noteId: currentConversation?.noteId ?? null,
    scene: 'chat_panel',
    requestPrefix: 'aichat',
    getLocation: () => getUiLocation(useStore.getState()),
    actionDeps: { currentNote: null, notes, createNote, deleteNote, updateNote, loadNotes, setSelectedNoteId },
    onTodoUpdated,
    onConversationSwitched: (conversationId) => {
      pendingScrollToLatestConvRef.current = conversationId
      stickToBottomRef.current = true
      setInput('')
      setPendingImages([])
    },
    onSendAccepted: () => {
      setInput('')
      setPendingImages([])
      stickToBottomRef.current = true
      window.requestAnimationFrame(() => forceScrollToBottom())
    },
    onSendSettled: () => {
      if (useStore.getState().currentView === 'ai') inputRef.current?.focus()
    },
  })

  // 当前视图是否正在流式生成：必须当前可见会话恰好就是那个正在生成的会话。
  // 这样在别的会话后台生成时，本视图不会被误锁。
  const isStreaming = loading
  const allMessages = useMemo(() => withDraft(messages, draft, isStreaming), [messages, draft, isStreaming])
  const animatedStartIndex = useAnimatedStartIndex(currentConversationId, allMessages.length, isStreaming)
  const lastAssistantIndex = useMemo(() => {
    for (let i = allMessages.length - 1; i >= 0; i -= 1) {
      const m = allMessages[i]
      if (m.role === 'assistant' && (isDraftMessage(m) || displayMessages.has(m))) return i
    }
    return -1
  }, [allMessages, displayMessages])

  const greeting = useGreeting({ enabled: !isTaskPlanning && !allMessages.length })
  const selectGreeting = prompt => { setInput(prompt); inputRef.current?.focus() }
  const contextualSuggestions = greeting.suggestions.some(({ id }) => id !== 'organize' && id !== 'week')
  const hasBackgroundStreaming = streamingConvId != null
  const backgroundStreamingConversation = useMemo(
    () => aiConversations.find((conversation) => conversation.id === streamingConvId) || null,
    [aiConversations, streamingConvId]
  )
  const backgroundStreamingNoteTitle = useMemo(() => {
    const noteId = backgroundStreamingConversation?.noteId
    if (noteId == null) return ''
    return notes.find((note) => String(note.id) === String(noteId))?.title || ''
  }, [backgroundStreamingConversation, notes])

  // 自动滚动到底部：仅当用户已经停留在接近底部（≤80px）时才自动跟随，
  // 否则尊重用户向上滚动的位置，不强行拽回。
  const SCROLL_FOLLOW_THRESHOLD = 80

  const handleMessagesScroll = useCallback(() => {
    const node = scrollRef.current
    if (!node) return
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight
    stickToBottomRef.current = distance <= SCROLL_FOLLOW_THRESHOLD
  }, [])

  // 平滑吐字在动画帧里改变内容高度，用 ResizeObserver 观察内容容器才能持续贴底
  useEffect(() => {
    const contentNode = contentRef.current
    if (!contentNode || typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(() => {
      const scrollNode = scrollRef.current
      if (!scrollNode || !stickToBottomRef.current) return
      scrollNode.scrollTop = scrollNode.scrollHeight
    })
    observer.observe(contentNode)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (pendingScrollToLatestConvRef.current !== currentConversationId) return
    let innerRafId = null
    const rafId = window.requestAnimationFrame(() => {
      innerRafId = window.requestAnimationFrame(() => {
        forceScrollToBottom()
        pendingScrollToLatestConvRef.current = null
      })
    })
    return () => {
      window.cancelAnimationFrame(rafId)
      if (innerRafId != null) window.cancelAnimationFrame(innerRafId)
    }
  }, [currentConversationId, messages, forceScrollToBottom])

  const handleJumpToStreamingConversation = useCallback(() => {
    if (!streamingConvId) return
    aiSwitchConv(streamingConvId)
  }, [streamingConvId, aiSwitchConv])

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

  // 工具栏「新建」之后直接能打字
  useEffect(() => {
    const focusInput = () => window.requestAnimationFrame(() => inputRef.current?.focus())
    window.addEventListener('ai:focus-input', focusInput)
    return () => window.removeEventListener('ai:focus-input', focusInput)
  }, [])

  // 发送：组装多模态内容（文字 + 图片），其余交给共用会话逻辑
  const handleSend = useCallback((customPrompt?: string) => {
    const text = (customPrompt || input).trim()
    const images = customPrompt ? [] : pendingImages
    const content = images.length > 0
      ? [
          ...(text ? [{ type: 'text', text }] : []),
          ...images.map((img) => ({ type: 'image_url', image_url: { url: img.dataUrl } })),
        ]
      : text
    return send({ text, content })
  }, [input, pendingImages, send])

  useEffect(() => {
    if (currentView !== 'ai' || !aiCommandRequest?.prompt) return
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
      inputRef.current?.focus()
    }
  }, [aiCommandRequest, aiClearCommandRequest, currentView, handleSend, loading, modelReady])

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleCopy = (content) => {
    navigator.clipboard.writeText(content).catch(() => {})
  }

  const handleSaveAsNote = useCallback(async (content) => {
    if (!content?.trim()) return
    try {
      const title = content.split('\n').find(line => line.trim())?.replace(/^#+\s*/, '').slice(0, 40) || tr('AI 回答')
      const result = await window.electronAPI?.notes?.create?.({
        title,
        content,
        tags: 'AI',
        category: 'AI'
      })
      if (result?.success === false) throw new Error(result.error || tr('未知原因'))
      loadNotes?.()
      notifySuccess(tr('已保存为笔记：{0}', title))
    } catch (error) {
      notifyError(tr('保存笔记失败：{0}', error.message))
    }
  }, [loadNotes])

  const handleAskFollowUp = useCallback((content) => {
    const excerpt = truncateText(content, 500)
    setInput(tr('基于这段回答继续深入：\n\n{0}\n\n', excerpt))
    inputRef.current?.focus()
  }, [])

  const handleOpenSource = useCallback((noteId) => {
    setSelectedNoteId?.(noteId)
  }, [setSelectedNoteId])

  const handleContinueGeneration = useCallback(() => {
    if (loading) return
    handleSend(tr('请继续上一条回答，从刚才中断的位置继续，避免重复已输出内容。'))
  }, [loading, handleSend])

  const handleMessageContextMenu = useCallback((event, msg, index) => {
    event.preventDefault()
    setMessageContextMenu({
      mouseX: event.clientX + 2,
      mouseY: event.clientY - 6,
      msg,
      index,
    })
  }, [])

  const closeMessageContextMenu = useCallback(() => {
    releasePopoverFocus()
    setMessageContextMenu(null)
  }, [])


  const ingestImageFiles = useCallback(async (files: FileList | File[]) => {
    if (!visionEnabled) return
    const items = Array.from(files || []).filter((f) => f && f.type?.startsWith('image/') && f.size <= MAX_IMAGE_BYTES)
    if (items.length === 0) return
    const dataUrls = await Promise.all(items.map((f) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = reject
      reader.readAsDataURL(f)
    })))
    setPendingImages((prev) => [
      ...prev,
      ...dataUrls.map((url) => ({ id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, dataUrl: url })),
    ].slice(0, MAX_IMAGES))
  }, [visionEnabled])

  const handlePaste = useCallback((event) => {
    if (!visionEnabled) return
    const items = event.clipboardData?.items
    if (!items) return
    const imageFiles = []
    for (const it of items) {
      if (it.kind === 'file' && it.type?.startsWith('image/')) {
        const f = it.getAsFile()
        if (f) imageFiles.push(f)
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault()
      ingestImageFiles(imageFiles)
    }
  }, [visionEnabled, ingestImageFiles])

  const handleDrop = useCallback((event) => {
    if (!visionEnabled) return
    const files = event.dataTransfer?.files
    if (files && files.length > 0) {
      event.preventDefault()
      ingestImageFiles(files)
    }
  }, [visionEnabled, ingestImageFiles])

  const removePendingImage = useCallback((id) => {
    setPendingImages((prev) => prev.filter((i) => i.id !== id))
  }, [])

  const handleInputContextMenu = useCallback((event) => {
    event.preventDefault()
    setInputContextMenu({
      mouseX: event.clientX + 2,
      mouseY: event.clientY - 6,
    })
  }, [])

  const closeInputContextMenu = useCallback(() => {
    releasePopoverFocus()
    setInputContextMenu(null)
  }, [])

  const handlePasteToInput = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setInput(prev => prev + text)
    } catch (_) {
      // 忽略剪贴板读取异常
    } finally {
      closeInputContextMenu()
    }
  }, [closeInputContextMenu])

  return (
    <Box sx={{
      display: 'flex', flexDirection: 'column', height: '100%',
      flex: 1, minWidth: 0,
      position: 'relative',
    }}>
      {/* 消息区域 */}
      <Box
        ref={scrollRef}
        onScroll={handleMessagesScroll}
        sx={{
          flex: 1, overflow: 'auto', px: 3, pt: 2, pb: 16,
          maxWidth: 900, mx: 'auto', width: '100%',
          scrollbarGutter: 'stable',
        }}
      >
        {/* 空状态 */}
        {allMessages.length === 0 && (
          <Box sx={{
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'center', minHeight: '100%', gap: 1.5, py: 3,
          }}>
            <Box sx={{ position: 'relative', width: 96, height: 84, mb: 1, flexShrink: 0 }}>
              <FlotaAIOrb sx={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%) scale(.384)' }} />
            </Box>
            <Box sx={{ textAlign: 'center', maxWidth: '100%' }}>
              <Typography variant="h6" sx={{ fontSize: 18, fontWeight: 550, mb: 0.25 }}>
                {isTaskPlanning ? tr('AI 任务规划') : greeting.title}
              </Typography>
              {isTaskPlanning ? <Typography variant="body2" color="text.secondary">{tr('从一个规划模板开始，或直接告诉我你想完成什么')}</Typography>
                : <GreetingLine line={greeting.line} aiLine={greeting.aiLine} />}
            </Box>
            {!isTaskPlanning && (contextualSuggestions || !greeting.loaded
              ? <GreetingSuggestions suggestions={greeting.suggestions} onSelect={selectGreeting} sx={{ justifyContent: 'center' }} />
              : <AICapabilityTicker onSelect={selectGreeting} sx={{ width: '100%', maxWidth: 340 }} />)}
            <QuickPromptShortcuts defaults={emptyStateActions} scope={isTaskPlanning ? 'planning' : 'general'} onSelect={prompt => { setInput(prompt); inputRef.current?.focus() }} />
          </Box>
        )}

        <Box ref={contentRef}>
          {allMessages.map((msg, i) => {
            const draftItem = isDraftMessage(msg)
            if (!draftItem && !displayMessages.has(msg)) return null
            const animateEnter = i >= animatedStartIndex
            if (msg.role === 'user') {
              return (
                <UserMessage
                  key={i}
                  msg={msg}
                  animateEnter={animateEnter}
                  onContextMenu={(e) => handleMessageContextMenu(e, msg, i)}
                />
              )
            }
            return (
              <AssistantReply
                key={i}
                msg={msg}
                streaming={draftItem}
                activeTool={draftItem ? activeTool : null}
                thinkingPhrase={draftItem ? thinkingPhrase : ''}
                last={i === lastAssistantIndex}
                animateEnter={animateEnter}
                loading={loading}
                executingActionIds={executingActionIds}
                onContextMenu={(e) => handleMessageContextMenu(e, msg, i)}
                onExecuteAction={handleExecuteAction}
                onDismissAction={handleDismissAction}
                onRestoreAction={handleRestoreAction}
                onReviseAction={handleReviseAction}
                onSaveAsNote={handleSaveAsNote}
                onAskFollowUp={handleAskFollowUp}
                onOpenSource={handleOpenSource}
                onUndoMemory={handleUndoMemory}
                onRetry={retryLast}
                onContinue={handleContinueGeneration}
              />
            )
          })}

          {hasBackgroundStreaming && backgroundStreamingConversation && (
            <Paper
              elevation={0}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1.5,
                mb: 2,
                px: 1.5,
                py: 1.1,
                borderRadius: '14px',
                border: `1px solid ${alpha(theme.palette.warning.main, theme.palette.mode === 'dark' ? 0.28 : 0.22)}`,
                bgcolor: theme.palette.mode === 'dark'
                  ? alpha(theme.palette.warning.main, 0.1)
                  : alpha(theme.palette.warning.light, 0.16),
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 700, color: 'text.primary' }}>{tr('另一个对话仍在生成')}</Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.25 }} noWrap>
                  {backgroundStreamingNoteTitle
                    ? `${backgroundStreamingNoteTitle} · ${backgroundStreamingConversation.title || tr('新对话')}`
                    : (backgroundStreamingConversation.title || tr('新对话'))}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 0.75, flexShrink: 0 }}>
                <Button size="small" variant="outlined" color="inherit" onClick={handleJumpToStreamingConversation}>{tr('切回查看')}</Button>
                <Button size="small" color="error" variant="outlined" onClick={() => cancelConversation(streamingConvId)}>{tr('停止')}</Button>
              </Box>
            </Paper>
          )}
        </Box>
      </Box>

      {/* 输入区域：液态玻璃悬浮输入框 */}
      <Box sx={floatingComposerDockSx}>
        <Box sx={(t) => ({
          ...floatingComposerSx(t),
          display: 'flex', flexDirection: 'column', gap: 1,
          px: 2, py: 1.25,
        })} onContextMenu={handleInputContextMenu}
          onDragOver={(e) => { if (visionEnabled) e.preventDefault() }}
          onDrop={handleDrop}
        >
          <WinterTrim />
          {pendingImages.length > 0 && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
              {pendingImages.map((img) => (
                <Box key={img.id} sx={{ position: 'relative', width: 48, height: 48, borderRadius: 1, overflow: 'hidden', border: `1px solid ${theme.palette.divider}` }}>
                  <Box component="img" src={img.dataUrl} sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  <IconButton size="small" onClick={() => removePendingImage(img.id)} sx={{ position: 'absolute', top: -4, right: -4, width: 16, height: 16, bgcolor: 'background.paper', '&:hover': { bgcolor: 'background.paper' } }}>
                    <CloseIcon sx={{ fontSize: 12 }} />
                  </IconButton>
                </Box>
              ))}
            </Box>
          )}
          <AIModelSetupHint modelReady={modelReady} buttonRef={configureButtonRef} />
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}>
          <TextField
            data-draft
            inputRef={inputRef}
            fullWidth
            multiline
            maxRows={4}
            placeholder={awaitingConfirm
              ? tr('回复「好的」即可确认，或说说要改哪里…')
              : visionEnabled ? tr('输入消息（可粘贴/拖拽图片）...') : tr('输入消息... (Enter 发送，Shift+Enter 换行)')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            variant="standard"
            slotProps={{ input: { disableUnderline: true } }}
            sx={{
              '& .MuiInput-root': { fontSize: '0.9rem' },
            }}
            disabled={isStreaming}
            autoFocus
          />
          <IconButton
            onClick={isStreaming ? handleCancel : () => handleSend()}
            disabled={isStreaming ? false : (loading || (!input.trim() && pendingImages.length === 0))}
            sx={floatingComposerSendSx(theme, {
              danger: isStreaming,
              active: Boolean(input.trim() || pendingImages.length > 0),
            })}
            aria-label={isStreaming ? tr('停止生成') : tr('发送消息')}
          >
            {isStreaming ? <StopIcon sx={{ fontSize: 18 }} /> : <SendIcon sx={{ fontSize: 18 }} />}
          </IconButton>
          </Box>
        </Box>

      </Box>

      <Menu
        open={Boolean(messageContextMenu)}
        onClose={closeMessageContextMenu}
        anchorReference="anchorPosition"
        anchorPosition={messageContextMenu ? { top: messageContextMenu.mouseY, left: messageContextMenu.mouseX } : undefined}
      >
        <MenuItem
          onClick={() => {
            const text = stripInternalActionAnnotations(messageText(messageContextMenu?.msg?.content))
            if (text) handleCopy(text)
            closeMessageContextMenu()
          }}
          disabled={!messageText(messageContextMenu?.msg?.content)}
        >{tr('复制消息')}</MenuItem>
        <MenuItem
          onClick={() => {
            handleContinueGeneration()
            closeMessageContextMenu()
          }}
          disabled={!(messageContextMenu?.msg?.role === 'assistant' && !isDraftMessage(messageContextMenu?.msg) && messageContextMenu?.msg?.stopped && messageContextMenu?.index === lastAssistantIndex && !loading)}
        >{tr('继续生成')}</MenuItem>
        <MenuItem
          onClick={() => {
            handleSaveAsNote(stripInternalActionAnnotations(messageText(messageContextMenu?.msg?.content)))
            closeMessageContextMenu()
          }}
          disabled={!(messageContextMenu?.msg?.role === 'assistant' && !isDraftMessage(messageContextMenu?.msg) && messageText(messageContextMenu?.msg?.content))}
        >{tr('存为笔记')}</MenuItem>
        <MenuItem
          onClick={() => {
            handleAskFollowUp(stripInternalActionAnnotations(messageText(messageContextMenu?.msg?.content)))
            closeMessageContextMenu()
          }}
          disabled={!(messageContextMenu?.msg?.role === 'assistant' && !isDraftMessage(messageContextMenu?.msg) && messageText(messageContextMenu?.msg?.content))}
        >{tr('基于此追问')}</MenuItem>
      </Menu>

      <Menu
        open={Boolean(inputContextMenu)}
        onClose={closeInputContextMenu}
        anchorReference="anchorPosition"
        anchorPosition={inputContextMenu ? { top: inputContextMenu.mouseY, left: inputContextMenu.mouseX } : undefined}
      >
        <MenuItem onClick={handlePasteToInput}>{tr('粘贴')}</MenuItem>
        <MenuItem
          onClick={() => {
            setInput('')
            closeInputContextMenu()
          }}
          disabled={!input}
        >{tr('清空输入')}</MenuItem>
        <MenuItem
          onClick={() => {
            closeInputContextMenu()
            handleSend()
          }}
          disabled={!input.trim() || loading}
        >{tr('发送')}</MenuItem>
      </Menu>
    </Box>
  )
}
