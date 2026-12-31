import { tr } from '../../utils/tr.ts'
import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Box, Button, ButtonBase, Modal, Typography, useMediaQuery, useTheme } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { VisibilityOffOutlined, MicNoneRounded, HistoryRounded, BackupOutlined } from '@mui/icons-material'
import {
  FlotaCalendarIcon,
  FlotaNoteIcon,
  FlotaSettingsIcon,
  FlotaSparkleIcon,
  FlotaTimelineIcon,
  FlotaTodoIcon,
} from './FlotaIcons'
import { glassSx } from '../../styles/materials'
import { DURATION, DURATION_MS, EASING } from '../../utils/animationConfig'
import { reportResult } from '../../utils/notify'
import { computeTourLayout } from '../../utils/onboardingLayout'
import { WHITEBOARD_AI_EXAMPLES } from '../../utils/whiteboardAIPrompts'
import { usePrefsStore } from '../../store/usePrefsStore'
import { useStore } from '../../store/useStore'

const features = [
  { title: tr('隐藏模式'), text: tr('设置 → 通用，为窗口开启系统级内容保护。'), Icon: VisibilityOffOutlined },
  { title: tr('离线语音'), text: tr('下载模型后，录音在本机转成文字。'), Icon: MicNoneRounded },
  { title: tr('历史版本'), text: tr('找回笔记旧内容，间隔和保留数量可调。'), Icon: HistoryRounded },
  { title: tr('多网盘备份'), text: tr('给笔记、历史和附件多留几份副本。'), Icon: BackupOutlined },
]

const steps = [
  { title: tr('你好，欢迎来到 Flota'), text: tr('几步认识你的记录空间。随时可以跳过，之后也能在设置里重新打开。') },
  { target: 'notes', Icon: FlotaNoteIcon, title: tr('先把灵感记下来'), text: tr('笔记支持 Markdown、图片和录音，也可以切换到画布，让想法自由展开。') },
  { target: 'todo', Icon: FlotaTodoIcon, title: tr('给下一步留个位置'), text: tr('把要做的事放进待办，按优先级整理，再用专注计时开始。') },
  { target: 'calendar', Icon: FlotaCalendarIcon, title: tr('让安排落在日历上'), text: tr('按日期查看笔记和待办，把计划与当天的记录放在一起。') },
  { target: 'timeline', Icon: FlotaTimelineIcon, title: tr('所有记录，一条时间线'), text: tr('在时间轴里回看笔记、画布和待办，再用搜索、标签和时间筛选找到它们。') },
  { target: 'ai-quick', Icon: FlotaSparkleIcon, title: tr('右上角，随时问 AI'), text: tr('点右上角星光按钮，不离开当前页面就能问 AI：做组件、分章节写长文、记住偏好。左侧可进入完整对话，服务与记忆需要先在设置里配置。') },
  { target: 'settings', Icon: FlotaSettingsIcon, title: tr('把这里变成你的样子'), text: tr('挑选主题和材质纹理，调整编辑习惯，或设置同步、备份与历史版本。') },
  { target: 'ai-quick', title: tr('画布 AI，能做这些'), text: tr('打开一篇画布笔记，再点右上角 AI。选个示例，改好描述后发送。'), cards: WHITEBOARD_AI_EXAMPLES.map(({ label, description }) => ({ title: label, text: description })) },
  { title: tr('还有几件，可能正合你意'), text: tr('需要时，到设置里开启或调整。'), cards: features },
  { title: tr('现在，写下第一句话'), text: tr('不必一次学会全部功能。从一篇笔记、一个待办，或今天的灵感开始就好。') },
]

const LAST = steps.length - 1

const glide = properties => properties.map(name => `${name} ${DURATION.verySlow} ${EASING.standard}`).join(', ')
const fade = properties => properties.map(name => `${name} ${DURATION.normal} ${EASING.standard}`).join(', ')

interface TourStageProps {
  step: number
  leaving: boolean
  reducedMotion: boolean
  onStep: (index: number) => void
  onFinish: () => void
  onStartNote: () => void
}

type TourLayout = ReturnType<typeof computeTourLayout> & {
  scroll?: boolean
  key?: string
  viewportWidth?: number
  viewportHeight?: number
}

const TourStage = forwardRef<HTMLDivElement, TourStageProps>(function TourStage({ step, leaving, reducedMotion, onStep, onFinish, onStartNote, ...rest }, ref) {
  const theme = useTheme()
  const item = steps[step]
  const [layout, setLayout] = useState<TourLayout | null>(null)
  // 第一次定位直接到位，之后的移动才做过渡
  const [settled, setSettled] = useState(false)
  const header = useRef<HTMLDivElement | null>(null)
  const content = useRef<HTMLDivElement | null>(null)
  const footer = useRef<HTMLDivElement | null>(null)
  const card = useRef<HTMLDivElement | null>(null)
  const primaryButton = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), 50)
    return () => clearTimeout(timer)
  }, [])

  // 点过的按钮可能在换步后消失（第一步没有「上一步」），把焦点收回来，键盘操作不中断
  useEffect(() => {
    if (!card.current?.contains(document.activeElement)) primaryButton.current?.focus({ preventScroll: true })
  }, [step])

  useLayoutEffect(() => {
    const find = () => item.target ? document.querySelector(`[data-tour="${item.target}"]`) : null
    let target = find()
    let frame = 0
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const measure = () => {
      frame = 0
      target = find()
      const shown = target && (target.checkVisibility?.({ visibilityProperty: true }) ?? true)
      const cardHeight = header.current.offsetHeight + content.current.offsetHeight + footer.current.offsetHeight + 2
      const next: TourLayout = computeTourLayout({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        rect: shown ? target.getBoundingClientRect() : null,
        cardHeight,
      })
      // 只有窗口矮到装不下时才允许滚动，否则过渡途中会闪一下滚动条
      next.scroll = next.height < cardHeight
      const key = JSON.stringify([next, window.innerWidth, window.innerHeight])
      setLayout(previous => previous?.key === key ? previous : { ...next, key, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight })
    }
    const schedule = () => { frame ||= requestAnimationFrame(measure) }
    // 只有包着目标的滚动容器会让它移位，卡片自己和无关列表的滚动不用重新测量
    const onScroll = event => { if (target && event.target.contains?.(target)) schedule() }
    measure()
    const observer = new ResizeObserver(schedule)
    for (const node of [content.current, footer.current, target]) if (node) observer.observe(node)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', onScroll, true)
    }
    // 卡片宽度变了，内容高度跟着变，需要在绘制前再量一次
  }, [item, layout?.width])

  const primary = step === 0 ? tr('带我看看') : step === LAST ? tr('写一篇笔记') : tr('下一步')
  const advance = () => step === LAST ? onStartNote() : onStep(step + 1)
  const handleKeyDown = event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    if (event.key === 'ArrowRight') { event.preventDefault(); onStep(step + 1) }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); onStep(step - 1) }
    else if (event.key === 'Enter') {
      // 长按回车不连续翻页；焦点在按钮上时交给按钮自己处理
      if (event.repeat) event.preventDefault()
      else if (!event.target.closest('button')) { event.preventDefault(); advance() }
    }
  }

  const accent = theme.palette.primary.main
  const surface = theme.custom?.surface
  const glass = glassSx(theme, 'popover', { radius: 'lg', shadow: 'menu' })
  const scrim = glassSx(theme, 'scrim').backgroundColor
  const hole = layout?.hole
  const spot = hole || { x: (layout?.viewportWidth || 0) / 2, y: (layout?.viewportHeight || 0) / 2, width: 0, height: 0 }
  const animate = settled && !reducedMotion

  return <Box ref={ref} {...rest} role="dialog" aria-modal="true" aria-labelledby="flota-tour-title" aria-describedby="flota-tour-description" tabIndex={-1} data-onboarding-tour onKeyDown={handleKeyDown}
    sx={{
      position: 'fixed', inset: 0, overflow: 'hidden', outline: 'none', pointerEvents: leaving ? 'none' : 'auto',
      '@keyframes flota-tour-scrim-in': { from: { opacity: 0 } },
      '@keyframes flota-tour-card-in': { from: { opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.97)' } },
      '@keyframes flota-tour-content-in': { from: { opacity: 0, transform: 'translate3d(0, 4px, 0)' } },
    }}>
    <Box aria-hidden="true" data-onboarding-highlight={hole ? '' : undefined}
      style={{ left: spot.x, top: spot.y, width: spot.width, height: spot.height }}
      sx={{
        position: 'absolute', borderRadius: '14px', pointerEvents: 'none', opacity: leaving ? 0 : 1,
        boxShadow: `0 0 0 1.5px ${hole ? accent : 'transparent'}, 0 0 0 5px ${hole ? alpha(accent, 0.22) : 'transparent'}, 0 0 0 200vmax ${scrim}`,
        animation: reducedMotion ? 'none' : `flota-tour-scrim-in ${DURATION.verySlow} ${EASING.standard} backwards`,
        transition: animate ? `${glide(['left', 'top', 'width', 'height', 'box-shadow'])}, ${fade(['opacity'])}` : 'none',
      }} />
    <Box ref={card} data-onboarding-card
      style={layout ? { width: layout.width, height: layout.height, translate: `${layout.left}px ${layout.top}px` } : undefined}
      sx={{
        ...glass,
        // clip 而不是 hidden：过渡途中聚焦按钮也不会把卡片内容滚走
        position: 'absolute', left: 0, top: 0, boxSizing: 'border-box', overflow: 'clip', color: 'text.primary',
        // 卡片可能盖在标题栏上，不排除拖拽区域按钮会点不动
        WebkitAppRegion: 'no-drag',
        opacity: leaving ? 0 : 1,
        transform: leaving && !reducedMotion ? 'translate3d(0, 6px, 0) scale(0.98)' : 'none',
        animation: reducedMotion ? 'none' : `flota-tour-card-in ${DURATION.verySlow} ${EASING.standard} backwards`,
        transition: animate ? `${glide(['translate', 'width', 'height'])}, ${fade(['opacity', 'transform'])}` : 'none',
      }}>
      {/* 内层直接用最终宽度排版，卡片过渡时只裁切、不反复换行 */}
      <Box style={layout ? { width: layout.width - 2 } : undefined} sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        <Box ref={header} sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, px: 2.5, pt: 1.5, pb: 1 }}>
          <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>{tr('初次见面')}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary', opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>{step + 1} / {steps.length}</Typography>
          <Button size="small" onClick={onFinish} sx={{ ml: 'auto', mr: -0.75, minWidth: 0, px: 0.75, py: 0.25, fontSize: 12, color: 'text.secondary' }}>{tr('跳过')}</Button>
        </Box>
        <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: layout?.scroll ? 'auto' : 'hidden', overflowX: 'hidden' }}>
          <Box key={step} ref={content} sx={{ px: 2.5, pt: 0.5, pb: 2, animation: reducedMotion ? 'none' : `flota-tour-content-in ${DURATION.slow} ${EASING.standard} backwards` }}>
            {item.Icon && <Box aria-hidden="true" sx={{ width: 36, height: 36, mb: 1.5, borderRadius: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'center', color: accent, bgcolor: alpha(accent, theme.palette.mode === 'dark' ? 0.18 : 0.1) }}><item.Icon sx={{ fontSize: 20 }} /></Box>}
            <Typography id="flota-tour-title" component="h2" sx={{ fontSize: step === 0 || step === LAST ? 21 : 18, lineHeight: 1.4, fontWeight: 650, letterSpacing: '-0.01em', mb: 0.75 }}>{item.title}</Typography>
            <Typography id="flota-tour-description" sx={{ fontSize: 13, lineHeight: 1.75, color: 'text.secondary' }}>{item.text}</Typography>
            {item.cards && <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 0.75, mt: 1.5 }}>
              {item.cards.map(({ title, text, Icon }) => <Box key={title} sx={{ px: 1.25, py: 1, borderRadius: 1, bgcolor: surface?.inset || 'action.hover' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.25 }}>
                  {Icon && <Icon sx={{ fontSize: 15, color: accent }} />}
                  <Typography sx={{ fontSize: 12.5, fontWeight: 650 }}>{title}</Typography>
                </Box>
                <Typography sx={{ fontSize: 11.5, lineHeight: 1.55, color: 'text.secondary' }}>{text}</Typography>
              </Box>)}
            </Box>}
          </Box>
        </Box>
        <Box ref={footer} sx={{ flexShrink: 0, px: 2.5, pb: 2 }}>
          <Box role="group" aria-label={tr('引导进度')} sx={{ display: 'flex', gap: 0.5, mb: 1 }}>
            {steps.map(({ title }, index) => <ButtonBase key={title} disableRipple aria-label={tr('第 {0} 步：{1}', index + 1, title)} aria-current={index === step ? 'step' : undefined} onClick={() => onStep(index)}
              sx={{
                flex: 1, height: 14, borderRadius: '4px',
                '&::before': { content: '""', width: '100%', height: 3, borderRadius: 999, backgroundColor: index === step ? accent : index < step ? alpha(accent, 0.4) : surface?.strongBorder || 'divider', transition: reducedMotion ? 'none' : fade(['background-color', 'height']) },
                '&:hover::before': { height: 5 },
                '&.Mui-focusVisible': { outline: `2px solid ${alpha(accent, 0.6)}` },
              }} />)}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1 }}>
            {step > 0 && <Button size="small" onClick={() => onStep(step - 1)} sx={{ mr: 'auto', ml: -0.75, color: 'text.secondary' }}>{tr('上一步')}</Button>}
            {step === LAST && <Button size="small" onClick={onFinish} sx={{ color: 'text.secondary' }}>{tr('开始使用')}</Button>}
            <Button ref={primaryButton} autoFocus disableFocusRipple size="small" variant="contained" disableElevation onClick={advance} sx={{ px: 2 }}>{primary}</Button>
          </Box>
        </Box>
      </Box>
    </Box>
  </Box>
})

export default function OnboardingTour({ ready = true }: { ready?: boolean }) {
  const seen = usePrefsStore(state => state.onboardingSeen)
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true })
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [restoreFocus, setRestoreFocus] = useState(true)
  const [step, setStep] = useState(0)
  const exitTimer = useRef<ReturnType<typeof setTimeout> | number>(0)
  const closing = useRef(false)

  const show = useCallback(() => {
    clearTimeout(exitTimer.current)
    closing.current = false
    setLeaving(false)
    setRestoreFocus(true)
    setStep(0)
    setOpen(true)
  }, [])
  // 返回 false 表示已经在退场，避免连点触发两次后续动作
  const finish = useCallback(() => {
    if (closing.current) return false
    closing.current = true
    usePrefsStore.getState().setPref('onboardingSeen', true)
    setLeaving(true)
    exitTimer.current = setTimeout(() => setOpen(false), reducedMotion ? 0 : DURATION_MS.normal)
    return true
  }, [reducedMotion])
  const startNote = useCallback(async () => {
    if (!finish()) return
    // 焦点不还给引导打开前的按钮，留给新笔记
    setRestoreFocus(false)
    const { createNote, setCurrentView, setNoteTrashOpen } = useStore.getState()
    setNoteTrashOpen(false)
    if (reportResult(await createNote(), tr('新建笔记'))) setCurrentView('notes')
  }, [finish])
  const goTo = useCallback((index: number) => setStep(Math.max(0, Math.min(LAST, index))), [])

  useEffect(() => () => clearTimeout(exitTimer.current), [])
  useEffect(() => {
    if (!ready || seen) return
    const timer = setTimeout(show, 700)
    return () => clearTimeout(timer)
  }, [ready, seen, show])
  useEffect(() => {
    window.addEventListener('flota:show-onboarding', show)
    return () => window.removeEventListener('flota:show-onboarding', show)
  }, [show])

  return <Modal open={open} onClose={finish} hideBackdrop disableRestoreFocus={!restoreFocus}>
    <TourStage step={step} leaving={leaving} reducedMotion={reducedMotion} onStep={goTo} onFinish={finish} onStartNote={startNote} />
  </Modal>
}
