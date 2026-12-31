import { tr } from '../../../utils/tr.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Box, Button, ButtonBase, Stack, Typography, alpha } from '@mui/material'
import { keyframes } from '@mui/system'
import { Add, Check, Close, RadioButtonUnchecked } from '../../common/AppIcons'
import { FlotaNoteIcon } from '../../common/FlotaIcons'
import AppContextMenu from '../../common/AppContextMenu'
import FlotaFace from '../../common/FlotaFace'
import PanelIconButton from '../../common/PanelIconButton'
import { assistantMood } from '../../../utils/timelineAssistant.ts'
import { INSIGHT_LABELS } from '../../../utils/proactiveAI.ts'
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
const gridSx = { display: 'grid', gridTemplateColumns: 'var(--lead) minmax(0, 1fr) auto', columnGap: '8px', alignItems: 'start' }
const actionSx = { minWidth: 0, minHeight: 24, p: 0, fontSize: 12 }
const quietActionSx = { ...actionSx, color: 'text.secondary' }
const motionQuery = '@media (prefers-reduced-motion: no-preference)'
// 行高固定 22，表情比它大时上下各溢出一点，中线仍对着第一行字
const iconSx = { width: 'var(--lead)', height: 22, display: 'grid', placeItems: 'center' }
const dismissSx = { mr: '-3px', '& svg': { fontSize: 16 } }

// 同一套极光色：叠在卡片上的薄片和左边的气泡都用它，一眼就知道是 Flota
const auroraSx = (theme, paper, { fill, edge }) => {
  const primary = theme.palette.primary.main
  const second = paper ? '#bf915a' : theme.palette.mode === 'dark' ? '#a690d8' : '#957ac4'
  return {
    position: 'relative', isolation: 'isolate',
    background: `linear-gradient(105deg, ${alpha(primary, fill)}, ${alpha(second, fill * 0.83)} 53%, transparent)`,
    '&::before': {
      content: '""', position: 'absolute', inset: 0, borderRadius: 'inherit', padding: '1px', pointerEvents: 'none',
      background: `linear-gradient(105deg, ${alpha(primary, edge)}, ${alpha(second, edge * 0.8)} 55%, ${alpha(second, edge * 0.28)})`,
      mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)', maskComposite: 'exclude',
    },
  }
}

export default function AssistantBubble({ items, clock, actions }: { items: any[]; clock?: string; actions: any }) {
  const paper = useStore((state) => state.backgroundPattern === 'paper')
  if (items[0].kind !== 'followup') return <Message item={items[0]} clock={clock} actions={actions} paper={paper} />
  const isolate = (event) => event.stopPropagation()
  return (
    <Box data-assistant-layer="" onClick={isolate} onDoubleClick={isolate} onContextMenu={isolate}
      sx={(theme) => ({
        ...auroraSx(theme, paper, { fill: 0.12, edge: 0.32 }),
        cursor: 'default', mt: 1, mx: '-7px', mb: 'calc(6px - 8.8px)', p: '6px', borderRadius: '10px', overflow: 'hidden',
      })}>
      {items.map((item) => <Hint key={item.id} item={item} actions={actions} />)}
    </Box>
  )
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const easing = 'cubic-bezier(0.2, 0, 0, 1)'
const FRESH_MS = 4000

/** 左边的一条消息。想的时候只有一张脸，想好了卡片从脸那里长出来；没话说就收走。 */
function Message({ item, clock, actions, paper }: { item: any; clock?: string; actions: any; paper: any }) {
  const rowRef = useRef(null)
  const cardRef = useRef(null)
  const contentRef = useRef(null)
  const thinkingSize = useRef(null)
  const [shine, setShine] = useState(false)
  const thinking = item.kind === 'pending'

  useLayoutEffect(() => {
    const card = cardRef.current
    const content = contentRef.current
    const { offsetWidth: width, offsetHeight: height } = card
    if (thinking) {
      thinkingSize.current = { width, height }
      return undefined
    }
    const from = thinkingSize.current
    thinkingSize.current = null
    if (calm() || (!from && !(Date.now() - item.at < FRESH_MS))) return undefined
    if (!from) {
      const enter = card.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing })
      enter.onfinish = () => setShine(true)
      return () => enter.cancel()
    }
    // 里面的文字先按最终宽度排好，长的过程中不会重新折行
    content.style.width = `${Math.ceil(content.getBoundingClientRect().width)}px`
    card.style.overflow = 'hidden'
    const reset = () => { content.style.width = ''; card.style.overflow = '' }
    const grow = card.animate([
      { width: `${from.width}px`, height: `${from.height}px` }, { width: `${width}px`, height: `${height}px` },
    ], { duration: 340, easing })
    const reveals = [...content.querySelectorAll('[data-reveal]')].map((node, index) => (
      node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 120 + Math.min(index, 4) * 45, easing, fill: 'backwards' })))
    grow.onfinish = () => { reset(); setShine(true) }
    return () => {
      grow.cancel()
      reveals.forEach((animation) => animation.cancel())
      reset()
    }
    // 只在“想完了”的那一刻播
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thinking])

  useEffect(() => {
    if (!item.leaving || calm()) return undefined
    const row = rowRef.current
    row.style.overflow = 'hidden'
    const leave = row.animate([
      { height: `${row.offsetHeight}px`, marginBottom: '10px', opacity: 1 }, { height: 0, marginBottom: 0, opacity: 0 },
    ], { duration: 220, easing, fill: 'forwards' })
    return () => leave.cancel()
  }, [item.leaving])

  return (
    <Box ref={rowRef} sx={{ display: 'flex', alignItems: 'flex-start', mb: 1.25 }}>
      <Box ref={cardRef} data-assistant-message="" sx={(theme) => ({
        ...(!thinking && auroraSx(theme, paper, { fill: theme.palette.mode === 'dark' ? 0.16 : 0.1, edge: 0.55 })),
        boxSizing: 'border-box', borderRadius: '16px', borderBottomLeftRadius: '6px', maxWidth: timelineCardWidth, px: 1.5, py: 1.1, minWidth: 0,
      })}>
        <Box ref={contentRef}><Hint item={item} clock={clock} actions={actions} /></Box>
        {shine && (
          <Box aria-hidden sx={{ position: 'absolute', inset: 0, zIndex: -1, borderRadius: 'inherit', overflow: 'hidden', pointerEvents: 'none' }}>
            <Sweep onEnd={() => setShine(false)} />
          </Box>
        )}
      </Box>
    </Box>
  )
}

const Sweep = ({ onEnd }: { onEnd: () => void }) => (
  <Box aria-hidden onAnimationEnd={onEnd} sx={{
    pointerEvents: 'none', position: 'absolute', inset: 0, zIndex: -1,
    display: 'none', background: 'linear-gradient(105deg, transparent 25%, rgba(185,155,234,.22), transparent 75%)',
    [motionQuery]: { display: 'block', animation: `${sweep} 1100ms ease-in-out both` },
  }} />
)

const AddMark = ({ checked }: { checked?: boolean }) => (
  <Box sx={{ ...iconSx, color: checked ? 'success.main' : 'primary.main' }}>
    <Box sx={{ width: 18, height: 18, border: '1px dashed currentColor', borderRadius: '50%', display: 'grid', placeItems: 'center' }}>
      {checked ? <Check sx={{ fontSize: 13 }} /> : <Add sx={{ fontSize: 13 }} />}
    </Box>
  </Box>
)

function Hint({ item, clock, actions }: { item: any; clock?: string; actions: any }) {
  const heading = item.kind === 'due' ? tr('今天要处理的') : item.kind === 'week' ? tr('上周小结')
    : item.kind === 'evening' ? tr('今晚聊两句') : item.kind === 'finding' ? tr('最近的一个发现') : INSIGHT_LABELS[item.insight] || null
  const speaks = item.kind === 'reply' || item.kind === 'evening' || item.kind === 'finding'
  const canDismiss = speaks || item.kind === 'week' || item.kind === 'due'
  const lead = item.kind === 'followup' ? 22 : 28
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

  useEffect(() => {
    if (item.kind !== 'followup' || calm() || swept.has(id)) return undefined
    const timer = setTimeout(() => {
      swept.add(id)
      setShine(true)
    }, 420)
    return () => clearTimeout(timer)
  }, [item.kind, id])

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

  async function take(suggestion) {
    setAdding((current) => new Set(current).add(suggestion.text))
    // 先让加号变成勾，再收走
    await new Promise((resolve) => setTimeout(resolve, 400))
    await actions.takeSuggestion(suggestion, item)
    setAdding((current) => {
      const next = new Set(current)
      next.delete(suggestion.text)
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
      onClickCapture={(event) => { if (menu && !(event.target as HTMLElement).closest('[role=menu]')) event.stopPropagation() }} sx={{ '--lead': `${lead}px`, position: 'relative', isolation: 'isolate', '& + &': { mt: 0.75 } }}>
      <Box sx={gridSx}>
        <Box sx={iconSx}><FlotaFace size={lead} mood={cheering ? 'cheer' : assistantMood(item)} playful sx={{ my: '-3px' }} /></Box>
        <Box data-reveal="" sx={{ minWidth: 0 }}>
          {heading && (
            <Stack direction="row" spacing={1} alignItems="baseline"
              component={item.kind === 'week' ? ButtonBase : 'div'}
              onClick={item.kind === 'week' ? () => actions.feedback(item, true) : undefined}>
              <Typography sx={{ ...textSx, fontWeight: 650 }}>{heading}</Typography>
              {item.kind !== 'reply' && <Typography sx={labelSx}>{clock}</Typography>}
            </Stack>
          )}
          {item.kind === 'followup' && <Typography sx={{ ...labelSx, lineHeight: '22px' }}>{tr('{0} 件事可以记成待办', item.entries.length)}</Typography>}
          {speaks && <Typography sx={{ ...textSx, whiteSpace: 'pre-wrap' }}>{item.text}</Typography>}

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
              <Typography sx={textSx}>{tr('要我在你记下东西后说说看法吗？会用你配置的 AI，只发送刚记的那一条。')}</Typography>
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
      {speaks && item.refs.map((ref) => {
        const label = actions.refLabel(ref)
        return label && (
          <ButtonBase key={ref} data-reveal="" data-assistant-ref="" onClick={() => actions.openRef(ref, item)} sx={{ ...gridSx, width: '100%', textAlign: 'left', borderRadius: 1, mt: 0.75 }}>
            <Box sx={{ ...iconSx, color: 'text.secondary' }}><FlotaNoteIcon sx={{ fontSize: 16 }} /></Box>
            <Typography noWrap sx={{ ...labelSx, lineHeight: '22px' }}>{label}</Typography>
          </ButtonBase>
        )
      })}
      {speaks && item.suggestions.map((suggestion) => {
        const checked = adding.has(suggestion.text)
        return (
          <ButtonBase key={suggestion.text} data-reveal="" data-assistant-suggestion="" disabled={checked} onClick={() => take(suggestion)}
            sx={{ ...gridSx, width: '100%', textAlign: 'left', borderRadius: 1, mt: 0.75 }}>
            <AddMark checked={checked} />
            <Typography sx={textSx}>{suggestion.text}{suggestion.due && <Box component="span" sx={{ ...labelSx, ml: 0.75 }}>{shortDueLabel({ due_date: suggestion.due })}</Box>}</Typography>
          </ButtonBase>
        )
      })}
      {speaks && (
        <Button data-reveal="" sx={{ ...actionSx, ml: 'calc(var(--lead) + 8px)', mt: 0.5 }} onClick={() => actions.discuss(item)}>{tr('接着聊')}</Button>
      )}
      {item.kind === 'followup' && item.entries.map((entry) => {
        const checked = adding.has(entry.key)
        return (
          <Box key={entry.key} sx={{ ...gridSx, mt: 0.75 }}>
            <ButtonBase disabled={checked} onClick={() => add(entry)} sx={{
              gridColumn: '1 / 3', display: 'grid', gridTemplateColumns: 'var(--lead) minmax(0, 1fr)',
              gap: '8px', alignItems: 'start', textAlign: 'left', borderRadius: 1,
            }}>
              <AddMark checked={checked} />
              <Typography sx={textSx}>{entry.text}{entry.label && <Box component="span" sx={{ ...labelSx, ml: 0.75 }}>{entry.label}</Box>}</Typography>
            </ButtonBase>
            <PanelIconButton sx={dismissSx} title={tr('忽略这件事')} size="sm" disabled={checked} onClick={() => actions.ignore(entry, item)}><Close /></PanelIconButton>
          </Box>
        )
      })}
      {item.kind === 'due' && item.entries.map((todo) => (
        <Box key={todo.id} sx={{ ...gridSx, mt: 0.75 }}>
          <Box sx={iconSx}>
            <PanelIconButton title={tr('完成')} size="sm" onClick={() => { setCheering(true); actions.complete(todo.id, item) }}>
              <RadioButtonUnchecked />
            </PanelIconButton>
          </Box>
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
        <Box sx={{ ml: 'calc(var(--lead) + 8px)', mt: 0.5 }}>
          <Typography sx={textSx}>{[item.written > 0 && tr('记了 {0} 条笔记', item.written), item.done > 0 && tr('办完 {0} 件待办', item.done)].filter(Boolean).join(tr('，'))}</Typography>
          {item.titles.map((title, index) => <Typography key={index} sx={labelSx} noWrap>✓ {title}</Typography>)}
        </Box>
      )}
      {item.more > 0 && <Typography sx={{ ...labelSx, ml: 'calc(var(--lead) + 8px)' }}>{tr('还有 {0} 件', item.more)}</Typography>}
      {actions.notice(item) && (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ ml: 'calc(var(--lead) + 8px)', mt: 0.5 }}>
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
      {shine && <Sweep onEnd={() => setShine(false)} />}
    </Box>
  )
}
