import { useEffect, useState } from 'react'
import { Box, Button, ButtonBase, Stack, Typography } from '@mui/material'
import { keyframes } from '@mui/system'
import { Close } from '../../common/AppIcons'
import FlotaFace from '../../common/FlotaFace'
import PanelIconButton from '../../common/PanelIconButton'
import { shortDueLabel } from '../../../utils/todoDisplayUtils'

const arrive = keyframes`
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
`

const typing = keyframes`
  0%, 60%, 100% { opacity: 0.45; transform: translateY(0); }
  30% { opacity: 1; transform: translateY(-3px); }
`

const textSx = { fontSize: 14, lineHeight: 1.55, overflowWrap: 'anywhere' }
const labelSx = { fontSize: 12, color: 'text.secondary' }
const rowSx = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 0.75, py: 0.25 }
const actionSx = { minWidth: 0, minHeight: 26, px: 0.75, py: 0, fontSize: 12 }
const quietActionSx = { ...actionSx, color: 'text.secondary' }
const motionQuery = '@media (prefers-reduced-motion: no-preference)'

const MOODS = { reply: 'calm', pending: 'thinking', followup: 'curious', due: 'attentive', week: 'happy', invite: 'curious' }

export default function AssistantBubble({ item, glassCard, clock, actions, onOpenNote }) {
  const canDismiss = item.kind === 'reply' || item.kind === 'followup' || item.kind === 'week'
  const animate = item.fresh && Date.now() - item.at < 1000

  // 办完一件，笑一下
  const [cheering, setCheering] = useState(false)
  useEffect(() => {
    if (!cheering) return undefined
    const timer = setTimeout(() => setCheering(false), 1500)
    return () => clearTimeout(timer)
  }, [cheering])

  return (
    <Box sx={{ display: 'flex', justifyContent: 'flex-start', mb: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, maxWidth: 'min(560px, 74%)' }}>
        {/* 脸和关闭按钮都对着第一行字的中线 */}
        <FlotaFace mood={cheering ? 'happy' : MOODS[item.kind]} playful sx={{ mt: '4px' }} />
        <Box sx={{
          ...glassCard,
          backgroundImage: 'none',
          borderRadius: '6px 16px 16px 16px',
          color: 'text.primary',
          minWidth: 0,
          px: 1.5,
          py: 1.1,
          position: 'relative',
          '& .assistant-dismiss': { opacity: 0 },
          '&:hover .assistant-dismiss, &:focus-within .assistant-dismiss': { opacity: 1 },
          '@media (hover: none)': { '& .assistant-dismiss': { opacity: 1 } },
          [motionQuery]: animate ? { animation: `${arrive} 180ms ease-out both` } : {},
        }}>
          <Stack direction="row" spacing={1} sx={{ mb: 0.35, height: 18, alignItems: 'center', pr: canDismiss ? 2.25 : 0 }}>
            <Typography sx={{ ...labelSx, fontWeight: 600 }}>Flota</Typography>
            <Typography sx={labelSx}>{clock}</Typography>
          </Stack>
          {canDismiss && (
            <Box className="assistant-dismiss" sx={{ position: 'absolute', top: 7, right: 6 }}>
              <PanelIconButton title="关闭消息" size="sm" onClick={() => actions.dismiss(item)}>
                <Close />
              </PanelIconButton>
            </Box>
          )}

          {item.kind === 'reply' && <Typography sx={{ ...textSx, whiteSpace: 'pre-wrap' }}>{item.text}</Typography>}

          {item.kind === 'pending' && (
            <Stack role="status" aria-label="Flota 正在输入" direction="row" spacing={0.5} sx={{ py: 0.75 }}>
              {[0, 1, 2].map((index) => (
                <Box key={index} sx={{
                  width: 4, height: 4, borderRadius: '50%', bgcolor: 'text.secondary',
                  [motionQuery]: { animation: `${typing} 1s ${index * 120}ms infinite` },
                }} />
              ))}
            </Stack>
          )}

          {item.kind === 'followup' && (
            <>
              <Typography sx={textSx}>这条里提到了要做的事</Typography>
              {item.entries.map((entry) => (
                <Box key={entry.key} sx={rowSx}>
                  <ButtonBase onClick={() => onOpenNote(entry)} sx={{ flex: '1 1 auto', minWidth: 0, justifyContent: 'flex-start', textAlign: 'left', borderRadius: 0.5 }}>
                    <Typography sx={textSx}>{entry.text}</Typography>
                  </ButtonBase>
                  {entry.label && <Typography sx={labelSx}>{entry.label}</Typography>}
                  <Stack direction="row" spacing={0.25}>
                    <Button sx={actionSx} onClick={() => actions.convert(entry)}>建待办</Button>
                    <Button sx={quietActionSx} color="inherit" onClick={() => actions.ignore(entry)}>不用</Button>
                  </Stack>
                </Box>
              ))}
            </>
          )}

          {item.kind === 'due' && (
            <>
              <Typography sx={textSx}>今天要处理的</Typography>
              {item.entries.map((todo) => (
                <Box key={todo.id} sx={rowSx}>
                  <Typography sx={{ ...textSx, flex: '1 1 auto', minWidth: 0 }}>{todo.content || todo.title || '未命名待办'}</Typography>
                  <Typography sx={labelSx}>{shortDueLabel(todo)}</Typography>
                  <Stack direction="row" spacing={0.25}>
                    <Button sx={actionSx} onClick={() => { setCheering(true); actions.complete(todo.id) }}>完成</Button>
                    {/* 重复待办改截止日会挪动整个周期，只给完成 */}
                    {(!todo.repeat_type || todo.repeat_type === 'none') && (
                      <Button sx={quietActionSx} color="inherit" onClick={() => actions.postpone(todo)}>推到明天</Button>
                    )}
                  </Stack>
                </Box>
              ))}
              {item.more > 0 && <Typography sx={labelSx}>还有 {item.more} 件</Typography>}
            </>
          )}

          {item.kind === 'week' && (
            <>
              <Typography sx={textSx}>{'上周' + [
                item.written > 0 && `记了 ${item.written} 条笔记`,
                item.done > 0 && `办完 ${item.done} 件待办`,
              ].filter(Boolean).join('，')}</Typography>
              {item.titles.map((title, index) => (
                <Typography key={index} sx={labelSx} noWrap>✓ {title}</Typography>
              ))}
              {item.more > 0 && <Typography sx={labelSx}>还有 {item.more} 件</Typography>}
            </>
          )}

          {item.kind === 'invite' && (
            <>
              <Typography sx={textSx}>要我在你记下东西后回一句吗？会用你配置的 AI，只发送刚记的那一条。</Typography>
              <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }}>
                <Button sx={actionSx} onClick={actions.enableReply}>开启</Button>
                <Button sx={quietActionSx} color="inherit" onClick={actions.declineReply}>不用了</Button>
              </Stack>
            </>
          )}
        </Box>
      </Box>
    </Box>
  )
}
