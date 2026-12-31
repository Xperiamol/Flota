import { tr } from '../../utils/tr.ts'
import React, { useEffect, useRef, useState } from 'react'
import { Box, ButtonBase, Tooltip, alpha, useMediaQuery } from '@mui/material'
import {
  ContentCopy as CopyIcon,
  Check as CheckIcon,
  NoteAdd as NoteAddIcon,
  Chat as FollowUpIcon,
  Refresh as RetryIcon,
} from '../common/AppIcons'
import FlotaFace from '../common/FlotaFace'
import PanelIconButton from '../common/PanelIconButton'
import ReplyMarkdown from './ReplyMarkdown'
import { ToolStatusLine } from './aiToolIndicators'
import { ThinkingText } from './thinking'
import LongDocSteps from './LongDocSteps'
import PendingActionCard from './PendingActionCard'
import MemoryUpdateNotice from './MemoryUpdateNotice'
import useSmoothText from '../../hooks/useSmoothText'
import { messageText } from '../../utils/aiCore/messageModel'
import { getMessagePendingActions, stripInternalActionAnnotations } from '../../utils/aiCore/pendingActions'
import { getRunningTool } from '../../utils/aiCore/toolSummary.ts'
import type { MouseEventHandler } from 'react'

const MAX_VISIBLE_SOURCES = 3
const CARET_FADE_MS = 200

const enterAnimationSx = {
  animation: 'flota-msg-enter 220ms cubic-bezier(0.2, 0, 0, 1) backwards',
  '@keyframes flota-msg-enter': {
    from: { opacity: 0, transform: 'translateY(6px)' },
    to: { opacity: 1, transform: 'translateY(0)' },
  },
  '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
}

const looksUnfinished = (msg) => Boolean(msg?.stopped) || /回复达到.*(上限|限制)/.test(messageText(msg?.content))
// 一个字都没回就报错时，存下来的整条回复只有一行「⚠️ 原因」
const looksFailed = (msg) => /^(❌|⚠️[^\n]{0,200}$)/.test(messageText(msg?.content).trim())

// 记录进入会话时已有的消息数，只有之后新增的消息才播入场动画，打开历史对话不逐条播
export function useAnimatedStartIndex(conversationId: any, count: number, loading = false, resetKey = true) {
  const stateRef = useRef({ convId: conversationId, resetKey, baseline: count })
  if (stateRef.current.resetKey !== resetKey) {
    stateRef.current = { convId: conversationId, resetKey, baseline: count }
  } else if (stateRef.current.convId !== conversationId) {
    // 空白新对话发出第一条时 convId 从 null 变成新 id，保留 baseline=0 让刚发的消息正常入场
    const startedFromBlank = stateRef.current.convId == null && stateRef.current.baseline === 0 && loading
    stateRef.current = {
      convId: conversationId,
      resetKey,
      baseline: startedFromBlank ? 0 : count,
    }
  } else if (count < stateRef.current.baseline) {
    stateRef.current.baseline = count
  }
  return stateRef.current.baseline
}

interface SpeechSourcesProps {
  calls?: any[]
}

function SpeechSources({ calls }: SpeechSourcesProps) {
  const player = useRef<HTMLAudioElement | null>(null)
  const [current, select] = useState('')
  const sources = new Map()
  for (const call of calls || []) {
    for (const cue of call.audioSources || []) {
      if (/^audio\/[\w.-]+$/.test(cue.audio)) sources.set(`${cue.audio}:${cue.startMs}`, cue)
    }
  }
  if (!sources.size) return null
  return (
    <Box sx={{ display: 'grid', gap: 0.5, mt: 1 }}>
      <audio ref={player} onEnded={() => select('')} />
      {[...sources].slice(0, 4).map(([key, cue]) => (
        <Box
          component="button"
          key={key}
          sx={{
            border: 0,
            bgcolor: 'action.hover',
            borderRadius: 2,
            color: 'text.secondary',
            cursor: 'pointer',
            fontSize: 12,
            textAlign: 'left',
            p: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          onClick={() => {
            const audio = player.current
            audio.pause()
            if (key === current) return select('')
            audio.src = `app://${cue.audio}`
            audio.currentTime = cue.startMs / 1000
            select(key)
            audio.play().catch(() => select(''))
          }}
        >
          {key === current ? tr('暂停') : tr('原声')} {String(Math.floor(cue.startMs / 60000)).padStart(2, '0')}:{String(Math.floor(cue.startMs / 1000) % 60).padStart(2, '0')}　{cue.text}
        </Box>
      ))}
    </Box>
  )
}

const quietTextBtnSx = (theme) => ({
  height: 22,
  px: 0.75,
  borderRadius: '6px',
  fontSize: 12,
  fontWeight: 500,
  color: 'primary.main',
  transition: 'background-color 140ms cubic-bezier(0.2, 0, 0, 1)',
  '&:hover': { bgcolor: alpha(theme.palette.primary.main, 0.08) },
  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
})

interface UserMessageProps {
  msg: any
  compact?: boolean
  animateEnter?: boolean
  onContextMenu?: MouseEventHandler<HTMLDivElement>
}

export const UserMessage = React.memo(function UserMessage({
  msg,
  compact = false,
  animateEnter = false,
  onContextMenu,
}: UserMessageProps) {
  const isArrayContent = Array.isArray(msg.content)
  const rawText = messageText(msg.content)
  const imageParts = isArrayContent ? msg.content.filter((p) => p?.type === 'image_url') : []
  if (!rawText && imageParts.length === 0) return null

  return (
    <Box
      onContextMenu={onContextMenu}
      sx={{
        display: 'flex',
        justifyContent: 'flex-end',
        mb: compact ? 1.5 : 2,
        ...(animateEnter ? enterAnimationSx : {}),
      }}
    >
      <Box
        sx={(theme) => ({
          maxWidth: '75%',
          minWidth: 0,
          px: 1.5,
          py: 1,
          borderRadius: '14px',
          bgcolor: alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.2 : 0.1),
          color: 'text.primary',
          wordBreak: 'break-word',
          userSelect: 'text',
          '& p': { whiteSpace: 'pre-wrap' },
        })}
      >
        {imageParts.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: rawText ? 0.75 : 0 }}>
            {imageParts.map((p, i) => (
              <Box
                key={i}
                component="img"
                src={p.image_url?.url}
                sx={{ maxWidth: compact ? 140 : 180, maxHeight: compact ? 140 : 180, borderRadius: 1, objectFit: 'cover' }}
              />
            ))}
          </Box>
        )}
        {rawText && <ReplyMarkdown content={rawText} compact={compact} />}
      </Box>
    </Box>
  )
})

interface AssistantReplyProps {
  msg: any
  streaming?: boolean
  activeTool?: any
  phase?: any
  thinkingPhrase?: string
  compact?: boolean
  last?: boolean
  animateEnter?: boolean
  loading?: boolean
  executingActionIds?: Set<any>
  onContextMenu?: MouseEventHandler<HTMLDivElement>
  onExecuteAction?: (action: any, overrides?: any) => void
  onDismissAction?: (action: any) => void
  onRestoreAction?: (action: any) => void
  onReviseAction?: (action: any) => void
  onSaveAsNote?: (...args: any[]) => void
  onAskFollowUp?: (...args: any[]) => void
  onOpenSource?: (...args: any[]) => void
  onUndoMemory?: (...args: any[]) => void
  onRetry?: (...args: any[]) => void
  onContinue?: (...args: any[]) => void
}

const AssistantReply = React.memo(function AssistantReply({
  msg,
  streaming = false,
  activeTool = null,
  phase,
  thinkingPhrase = '',
  compact = false,
  last = false,
  animateEnter = false,
  loading = false,
  executingActionIds,
  onContextMenu,
  onExecuteAction,
  onDismissAction,
  onRestoreAction,
  onReviseAction,
  onSaveAsNote,
  onAskFollowUp,
  onOpenSource,
  onUndoMemory,
  onRetry,
  onContinue,
}: AssistantReplyProps) {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef(null)
  useEffect(() => () => window.clearTimeout(copyTimerRef.current), [])

  const isArrayContent = Array.isArray(msg.content)
  const rawText = messageText(msg.content)
  const textContent = stripInternalActionAnnotations(rawText)
  const imageParts = isArrayContent ? msg.content.filter((p) => p?.type === 'image_url') : []

  const displayText = useSmoothText(textContent, streaming)
  const hasDisplayText = Boolean(displayText)
  const isDraining = !streaming && displayText !== textContent
  const isLive = streaming || isDraining

  // 记录这条回复是否经历过流式阶段：历史消息直接不挂光标，刚结束的流式回复让光标淡出后再移除
  const wasLiveRef = useRef(streaming)
  const prevTextRef = useRef(textContent)
  if (streaming) {
    wasLiveRef.current = true
  } else if (prevTextRef.current && !textContent.startsWith(prevTextRef.current)) {
    // 切换对话复用了同一下标时，不把上一个会话的流式状态带给历史消息
    wasLiveRef.current = false
  }
  prevTextRef.current = textContent
  const [caretFading, setCaretFading] = useState(false)

  useEffect(() => {
    if (isLive) {
      setCaretFading(false)
      return undefined
    }
    if (!wasLiveRef.current || !hasDisplayText || reducedMotion) {
      setCaretFading(false)
      return undefined
    }
    setCaretFading(true)
    const timer = window.setTimeout(() => {
      setCaretFading(false)
      wasLiveRef.current = false
    }, CARET_FADE_MS)
    return () => window.clearTimeout(timer)
  }, [isLive, hasDisplayText, reducedMotion])

  const caretState = !hasDisplayText
    ? 'hidden'
    : isLive
      ? 'active'
      : caretFading
        ? 'fading'
        : 'hidden'

  const pendingActions = getMessagePendingActions(msg)
  const hasRunningAction = Boolean(executingActionIds && pendingActions.some((a) => executingActionIds.has(a.actionId)))
  const runningTool = streaming ? getRunningTool(msg.toolCalls, activeTool) : null
  const isError = phase === 'error' || Boolean(msg.error) || (!streaming && looksFailed(msg))

  const mood = phase === 'tool' || Boolean(runningTool) || hasRunningAction
    ? 'attentive'
    : (isLive || phase === 'thinking' || phase === 'streaming')
      ? 'thinking'
      : isError
        ? 'sorry'
        : 'calm'

  const faceSize = compact ? 22 : 28
  // 行高与正文第一行齐平，让表情圆心对齐第一行文字中线
  const leadLineHeight = compact ? 22 : 24
  const hasSteps = Boolean(msg.steps?.length > 0)
  const hasToolLine = Boolean(runningTool) || Boolean(msg.toolCalls?.length > 0)
  const showThinking = streaming && !runningTool && !hasDisplayText && !hasSteps

  const sources = !compact && onOpenSource && Array.isArray(msg.contextSources) ? msg.contextSources : []
  const visibleSources = sources.slice(0, MAX_VISIBLE_SOURCES)
  const extraSources = sources.length > MAX_VISIBLE_SOURCES ? sources.slice(MAX_VISIBLE_SOURCES) : []

  const showContinue = Boolean(last && !isLive && looksUnfinished(msg) && onContinue)
  const hasCopyableText = Boolean(textContent)

  const handleCopy = () => {
    if (!textContent) return
    navigator.clipboard?.writeText(textContent).then(() => {
      setCopied(true)
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400)
    }).catch(() => {})
  }

  const actionsVisibleAtRest = !isLive && last

  return (
    <Box
      onContextMenu={onContextMenu}
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '10px',
        mb: compact ? 1.5 : 2,
        ...(animateEnter ? enterAnimationSx : {}),
        ...(!isLive ? {
          '&:hover .reply-actions, &:focus-within .reply-actions': {
            opacity: 1,
          },
        } : {}),
      }}
    >
      <Box
        sx={{
          width: faceSize,
          height: leadLineHeight,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <FlotaFace size={faceSize} mood={mood} playful={Boolean(last)} />
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, maxWidth: 680 }}>
        {hasSteps && (
          <LongDocSteps
            steps={msg.steps}
            renderContent={(c) => <ReplyMarkdown content={c} compact={compact} />}
            onOpenNote={onOpenSource}
          />
        )}

        {hasToolLine && (
          <Box sx={{ mb: hasDisplayText || showThinking ? 0.5 : 0 }}>
            <ToolStatusLine
              toolCalls={msg.toolCalls}
              activeTool={activeTool}
              streaming={streaming}
              compact={compact}
            />
          </Box>
        )}

        {showThinking && (
          <Box sx={{ display: 'flex', alignItems: 'center', minHeight: leadLineHeight }}>
            <ThinkingText text={thinkingPhrase} fontSize={12} />
          </Box>
        )}

        {imageParts.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: hasDisplayText ? 0.75 : 0 }}>
            {imageParts.map((p, i) => (
              <Box
                key={i}
                component="img"
                src={p.image_url?.url}
                sx={{ maxWidth: compact ? 140 : 180, maxHeight: compact ? 140 : 180, borderRadius: 1, objectFit: 'cover' }}
              />
            ))}
          </Box>
        )}

        {hasDisplayText && (
          <ReplyMarkdown content={displayText} compact={compact} caret={caretState} />
        )}

        {pendingActions.map((action) => (
          <Box key={action.actionId} sx={{ mb: 0.5 }}>
            <PendingActionCard
              action={action}
              compact={compact}
              executing={Boolean(executingActionIds?.has(action.actionId))}
              onExecute={onExecuteAction}
              onDismiss={onDismissAction}
              onRestore={onRestoreAction}
              onRevise={onReviseAction}
            />
          </Box>
        ))}

        <SpeechSources calls={msg.toolCalls} />

        {/* 操作行始终占位，生成中透明，结束后淡入；非末条在悬停或键盘聚焦时淡入 */}
        <Box
          className="reply-actions"
          aria-hidden={isLive || undefined}
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 0.25,
            mt: 0.5,
            // 24px 按钮里的 14px 图标左右各空 5px，拉回来让图标与正文左缘齐平
            ml: '-5px',
            minHeight: 24,
            opacity: actionsVisibleAtRest ? 1 : 0,
            pointerEvents: isLive ? 'none' : 'auto',
            transition: 'opacity 180ms cubic-bezier(0.2, 0, 0, 1)',
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          }}
        >
          {!isLive && (isError ? (
            last && onRetry && (
              <ButtonBase
                onClick={onRetry}
                disabled={loading}
                sx={(theme) => ({ ...quietTextBtnSx(theme), ml: 0.25 })}
              >
                {tr('重试')}
              </ButtonBase>
            )
          ) : (
            <>
              {hasCopyableText && (
                <PanelIconButton
                  size="sm"
                  title={copied ? tr('已复制') : tr('复制')}
                  onClick={handleCopy}
                  stopDrag={false}
                >
                  {copied ? <CheckIcon /> : <CopyIcon />}
                </PanelIconButton>
              )}
              {hasCopyableText && onSaveAsNote && (
                <PanelIconButton
                  size="sm"
                  title={tr('存为笔记')}
                  onClick={() => onSaveAsNote(textContent)}
                  stopDrag={false}
                >
                  <NoteAddIcon />
                </PanelIconButton>
              )}
              {hasCopyableText && onAskFollowUp && (
                <PanelIconButton
                  size="sm"
                  title={tr('继续追问')}
                  onClick={() => onAskFollowUp(textContent)}
                  stopDrag={false}
                >
                  <FollowUpIcon />
                </PanelIconButton>
              )}
              {last && onRetry && (
                <PanelIconButton
                  size="sm"
                  title={tr('重新生成')}
                  onClick={onRetry}
                  disabled={loading}
                  stopDrag={false}
                >
                  <RetryIcon />
                </PanelIconButton>
              )}
              {showContinue && (
                <ButtonBase
                  onClick={onContinue}
                  disabled={loading}
                  sx={(theme) => ({ ...quietTextBtnSx(theme), ml: 0.25 })}
                >
                  {compact ? tr('继续') : tr('继续生成')}
                </ButtonBase>
              )}
              {visibleSources.length > 0 && (
                <Box sx={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.25, ml: 0.75, minWidth: 0 }}>
                  {visibleSources.map((source) => {
                    const clickable = Boolean(source.id && source.type !== 'memory')
                    return (
                      <Tooltip key={`${source.type}-${source.id || source.label}`} title={source.label} arrow>
                        {clickable ? (
                          <ButtonBase
                            onClick={() => onOpenSource(source.id)}
                            sx={{
                              fontSize: 12,
                              lineHeight: 1.4,
                              color: 'text.secondary',
                              px: 0.6,
                              py: '2px',
                              borderRadius: '6px',
                              maxWidth: 160,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              display: 'inline-block',
                              textAlign: 'left',
                              transition: 'color 140ms cubic-bezier(0.2, 0, 0, 1), background-color 140ms cubic-bezier(0.2, 0, 0, 1)',
                              '&:hover': { color: 'text.primary', bgcolor: 'action.hover' },
                              '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
                            }}
                          >
                            {source.label}
                          </ButtonBase>
                        ) : (
                          <Box
                            component="span"
                            sx={{
                              fontSize: 12,
                              lineHeight: 1.4,
                              color: 'text.secondary',
                              px: 0.5,
                              maxWidth: 160,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              display: 'inline-block',
                            }}
                          >
                            {source.label}
                          </Box>
                        )}
                      </Tooltip>
                    )
                  })}
                  {extraSources.length > 0 && (
                    <Tooltip title={extraSources.map((s) => s.label).join('\n')} arrow>
                      <Box
                        component="span"
                        sx={{ fontSize: 12, lineHeight: 1.4, color: 'text.secondary', px: 0.5, whiteSpace: 'nowrap' }}
                      >
                        {tr('等 {0} 条', sources.length)}
                      </Box>
                    </Tooltip>
                  )}
                </Box>
              )}
            </>
          ))}
        </Box>

        {!isError && msg.memoryUpdates && (
          <MemoryUpdateNotice
            variant={compact ? 'pill' : 'chip'}
            updates={msg.memoryUpdates}
            onUndo={() => onUndoMemory?.(msg)}
          />
        )}
      </Box>
    </Box>
  )
})

export default AssistantReply
