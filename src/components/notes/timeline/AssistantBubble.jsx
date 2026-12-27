import { tr } from '../../../utils/tr.mjs'
import { useEffect, useRef, useState } from 'react'
import { Box, Button, ButtonBase, Stack, Typography, alpha } from '@mui/material'
import { keyframes } from '@mui/system'
import { Add, Check, Close, RadioButtonUnchecked } from '../../common/AppIcons'
import AppContextMenu from '../../common/AppContextMenu'
import FlotaFace from '../../common/FlotaFace'
import PanelIconButton from '../../common/PanelIconButton'
import { useStore } from '../../../store/useStore'
import { shortDueLabel, toDateKey } from '../../../utils/todoDisplayUtils'
import TimeZoneUtils from '../../../utils/timeZoneUtils'

// 只有过了日子的才标红，今天的用和四象限一样的橙色
const dueTone = (todo) => toDateKey(TimeZoneUtils.toDate(todo.due_date)) < toDateKey(new Date()) ? 'error.main' : 'warning.main'

export const timelineCardWidth = 'min(660px, 74%)'
const swept = new Set()
const sweep = keyframes`
  0% { transform: translateX(-110%); opacity: 0; }
  20%, 75% { opacity: 1; }
  100% { transform: translateX(110%); opacity: 0; }
`

const typing = keyframes`
  0%, 60%, 100% { opacity: 0.45; transform: translateY(0); }
  30% { opacity: 1; transform: translateY(-3px); }
`

const textSx = { fontSize: 14, lineHeight: 1.55, overflowWrap: 'anywhere' }
const labelSx = { fontSize: 12, color: 'text.secondary' }
const gridSx = { display: 'grid', gridTemplateColumns: '22px minmax(0, 1fr) auto', columnGap: '8px', alignItems: 'start' }
const actionSx = { minWidth: 0, minHeight: 24, p: 0, fontSize: 12 }
const quietActionSx = { ...actionSx, color: 'text.secondary' }
const motionQuery = '@media (prefers-reduced-motion: no-preference)'
const iconSx = { width: 22, height: 22, display: 'grid', placeItems: 'center' }
const dismissSx = { mr: '-3px', '& svg': { fontSize: 16 } }

const MOODS = { reply: 'calm', pending: 'thinking', followup: 'curious', due: 'attentive', week: 'happy', invite: 'curious' }

export default function AssistantBubble({ items, glassCard, clock, actions }) {
  const paper = useStore((state) => state.backgroundPattern === 'paper')
  if (glassCard) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.25 }}>
        <Box sx={{ ...glassCard, borderRadius: '16px', maxWidth: timelineCardWidth, px: 1.5, py: 1.1, minWidth: 0 }}>
          <Hint item={items[0]} clock={clock} actions={actions} />
        </Box>
      </Box>
    )
  }
  const isolate = (event) => event.stopPropagation()
  return (
    <Box data-assistant-layer="" onClick={isolate} onDoubleClick={isolate} onContextMenu={isolate}
      sx={(theme) => {
        const primary = theme.palette.primary.main
        const purple = theme.palette.mode === 'dark' ? '#a690d8' : '#957ac4'
        const second = paper ? '#bf915a' : purple
        return {
          position: 'relative', cursor: 'default', mt: 1, mx: '-7px', mb: 'calc(6px - 8.8px)',
          p: '6px', borderRadius: '10px', isolation: 'isolate', overflow: 'hidden',
          background: `linear-gradient(105deg, ${alpha(primary, .12)}, ${alpha(second, .10)} 53%, transparent)`,
          '&::before': {
            content: '""', position: 'absolute', inset: 0, borderRadius: 'inherit', padding: '1px', pointerEvents: 'none',
            background: `linear-gradient(105deg, ${alpha(primary, .32)}, ${alpha(second, .22)}, ${alpha(second, .06)})`,
            mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)', maskComposite: 'exclude',
          },
        }
      }}>
      {items.map((item) => <Hint key={item.id} item={item} actions={actions} />)}
    </Box>
  )
}

function Hint({ item, clock, actions }) {
  const heading = item.kind === 'due' ? tr('今天要处理的') : item.kind === 'week' ? tr('上周小结') : null
  const canDismiss = item.kind === 'reply' || item.kind === 'week' || item.kind === 'due'
  const [menu, setMenu] = useState(null)
  const press = useRef(null)
  const cancelPress = () => {
    clearTimeout(press.current?.timer)
    press.current = null
  }
  const openMenu = (event) => {
    event.preventDefault()
    event.stopPropagation()
    cancelPress()
    setMenu({ x: event.clientX, y: event.clientY })
  }
  useEffect(() => () => clearTimeout(press.current?.timer), [])
  const hintRef = useRef(null)
  const { shown } = actions
  const currentItem = useRef(item)
  currentItem.current = item
  const id = item.id
  useEffect(() => {
    const node = hintRef.current
    let intersecting = false
    // 窗口隐藏或在后台预渲染时不算露出过，等真的看得见再记
    const report = () => {
      if (!intersecting || document.visibilityState !== 'visible' || !node.checkVisibility({ visibilityProperty: true })) return
      shown(currentItem.current)
      stop()
    }
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry.isIntersecting
      report()
    }, { threshold: 0.1 })
    const stop = () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', report)
    }
    document.addEventListener('visibilitychange', report)
    observer.observe(node)
    return stop
  }, [shown, id])

  const [adding, setAdding] = useState(new Set())
  const [shine, setShine] = useState(false)
  const [cheering, setCheering] = useState(false)
  const sweepKey = item.at == null ? item.id : `${item.id}:${item.at}`

  useEffect(() => {
    if (item.kind === 'pending' || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return
    if (swept.has(sweepKey)) return
    const timer = setTimeout(() => {
      if (swept.has(sweepKey)) return
      swept.add(sweepKey)
      setShine(true)
    }, 420)
    return () => clearTimeout(timer)
  }, [item.kind, sweepKey])

  useEffect(() => {
    if (!cheering) return undefined
    const timer = setTimeout(() => setCheering(false), 1500)
    return () => clearTimeout(timer)
  }, [cheering])

  async function add(entry) {
    setAdding((current) => new Set(current).add(entry.key))
    await actions.convert(entry, item)
    setAdding((current) => {
      const next = new Set(current)
      next.delete(entry.key)
      return next
    })
  }

  const less = actions.pace(item) === 'less'
  const setPace = (pace, message) => () => actions.changePace(item, pace, message)
  return (
    <Box ref={hintRef} data-assistant-kind={item.kind}
      onContextMenu={openMenu}
      onPointerDown={(event) => {
        if (event.pointerType !== 'touch') return
        cancelPress()
        const { clientX: x, clientY: y } = event
        press.current = { x, y, timer: setTimeout(() => setMenu({ x, y }), 480) }
      }}
      onPointerMove={(event) => {
        if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 8) cancelPress()
      }}
      onPointerUp={cancelPress} onPointerCancel={cancelPress}
      onClickCapture={(event) => { if (menu && !event.target.closest('[role=menu]')) event.stopPropagation() }} sx={{ position: 'relative', isolation: 'isolate', '& + &': { mt: 0.75 } }}>
      <Box sx={gridSx}>
        <Box sx={iconSx}><FlotaFace size={22} mood={cheering ? 'happy' : MOODS[item.kind]} playful /></Box>
        <Box sx={{ minWidth: 0 }}>
          {heading && (
            <Stack direction="row" spacing={1} alignItems="baseline"
              component={item.kind === 'week' ? ButtonBase : 'div'}
              onClick={item.kind === 'week' ? () => actions.feedback(item, true) : undefined}>
              <Typography sx={{ ...textSx, fontWeight: 650 }}>{heading}</Typography>
              <Typography sx={labelSx}>{clock}</Typography>
            </Stack>
          )}
          {item.kind === 'followup' && <Typography sx={{ ...labelSx, lineHeight: '22px' }}>{tr('{0} 件事可以记成待办', item.entries.length)}</Typography>}
          {item.kind === 'reply' && <Typography sx={{ ...textSx, whiteSpace: 'pre-wrap' }}>{item.text}</Typography>}

          {item.kind === 'pending' && (
            <Stack role="status" aria-label={tr('Flota 正在输入')} direction="row" spacing={0.5} sx={{ py: 0.75 }}>
              {[0, 1, 2].map((index) => (
                <Box key={index} sx={{
                  width: 4, height: 4, borderRadius: '50%', bgcolor: 'text.secondary',
                  [motionQuery]: { animation: `${typing} 1s ${index * 120}ms infinite` },
                }} />
              ))}
            </Stack>
          )}

          {item.kind === 'invite' && (
            <>
              <Typography sx={textSx}>{tr('要我在你记下东西后回一句吗？会用你配置的 AI，只发送刚记的那一条。')}</Typography>
              <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }}>
                <Button sx={actionSx} onClick={actions.enableReply}>{tr('开启')}</Button>
                <Button sx={quietActionSx} color="inherit" onClick={actions.declineReply}>{tr('不用了')}</Button>
              </Stack>
            </>
          )}
        </Box>
        {canDismiss && (
          <PanelIconButton sx={dismissSx} title={tr('关闭消息')} size="sm" onClick={() => actions.dismiss(item)}><Close /></PanelIconButton>
        )}
      </Box>
      {item.kind === 'followup' && item.entries.map((entry) => {
        const checked = adding.has(entry.key)
        return (
          <Box key={entry.key} sx={{ ...gridSx, mt: 0.75 }}>
            <ButtonBase disabled={checked} onClick={() => add(entry)} sx={{
              gridColumn: '1 / 3', display: 'grid', gridTemplateColumns: '22px minmax(0, 1fr)',
              gap: '8px', alignItems: 'start', textAlign: 'left', borderRadius: 1,
            }}>
              <Box sx={{ ...iconSx, color: checked ? 'success.main' : 'primary.main' }}>
                <Box sx={{ width: 18, height: 18, border: '1px dashed currentColor', borderRadius: '50%', display: 'grid', placeItems: 'center' }}>
                  {checked ? <Check sx={{ fontSize: 13 }} /> : <Add sx={{ fontSize: 13 }} />}
                </Box>
              </Box>
              <Typography sx={textSx}>{entry.text}{entry.label && <Box component="span" sx={{ ...labelSx, ml: 0.75 }}>{entry.label}</Box>}</Typography>
            </ButtonBase>
            <PanelIconButton sx={dismissSx} title={tr('忽略这件事')} size="sm" disabled={checked} onClick={() => actions.ignore(entry, item)}><Close /></PanelIconButton>
          </Box>
        )
      })}
      {item.kind === 'due' && item.entries.map((todo) => (
        <Box key={todo.id} sx={{ ...gridSx, mt: 0.75 }}>
          <PanelIconButton title={tr('完成')} size="sm" onClick={() => { setCheering(true); actions.complete(todo.id, item) }}>
            <RadioButtonUnchecked />
          </PanelIconButton>
          <Box>
            <Typography sx={textSx}>{todo.content || todo.title || tr('未命名待办')}</Typography>
            <Typography sx={{ ...labelSx, color: dueTone(todo) }}>{shortDueLabel(todo)}</Typography>
          </Box>
          {(!todo.repeat_type || todo.repeat_type === 'none') && (
            <Button sx={quietActionSx} onClick={() => actions.postpone(todo, item)}>{tr('推到明天')}</Button>
          )}
        </Box>
      ))}
      {item.kind === 'week' && (
        <Box sx={{ ml: '30px', mt: 0.5 }}>
          <Typography sx={textSx}>{[item.written > 0 && tr('记了 {0} 条笔记', item.written), item.done > 0 && tr('办完 {0} 件待办', item.done)].filter(Boolean).join(tr('，'))}</Typography>
          {item.titles.map((title, index) => <Typography key={index} sx={labelSx} noWrap>✓ {title}</Typography>)}
        </Box>
      )}
      {item.more > 0 && <Typography sx={{ ...labelSx, ml: '30px' }}>{tr('还有 {0} 件', item.more)}</Typography>}
      {actions.notice(item) && (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ ml: '30px', mt: 0.5 }}>
          <Typography sx={labelSx}>{tr('这类提示已调少')}</Typography>
          <Button sx={actionSx} onClick={setPace('normal', tr('已恢复正常'))}>{tr('恢复')}</Button>
        </Stack>
      )}
      <AppContextMenu anchor={menu} onClose={() => setMenu(null)} items={[
        less ? { label: tr('恢复正常'), onClick: setPace('normal', tr('已恢复正常')) }
          : { label: tr('少来一点'), onClick: setPace('less', tr('已调少')) },
        { label: tr('关闭这类提示'), onClick: setPace('off', tr('已关闭这类提示')) },
        { label: tr('今天先收起'), onClick: setPace('today', tr('今天已收起')), hidden: item.kind !== 'due' && item.kind !== 'followup' },
      ]} />
      {shine && <Box aria-hidden onAnimationEnd={() => setShine(false)} sx={{
        pointerEvents: 'none', position: 'absolute', inset: '8px 0 0 30px', zIndex: -1,
        display: 'none', background: 'linear-gradient(105deg, transparent 25%, rgba(185,155,234,.25), transparent 75%)',
        [motionQuery]: { display: 'block', animation: `${sweep} 1100ms ease-in-out both` },
      }} />}
    </Box>
  )
}
