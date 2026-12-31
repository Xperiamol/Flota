import { tr } from '../../utils/tr.ts'
import { ButtonBase, Tooltip } from '@mui/material'
import { styled } from '@mui/material/styles'
import {
  CheckCircle as CheckCircleIcon,
  RadioButtonUnchecked as RadioButtonUncheckedIcon,
  Schedule as ScheduleIcon,
} from '../common/AppIcons'
import { ANIMATIONS, createAnimationString, createTransitionString, GREEN_SWEEP_KEYFRAMES } from '../../utils/animationConfig'

// 月视图一屏可能有几百条待办：样式在这里只编译一次（不用 sx 逐条现算），
// 淡入用 CSS（MUI Fade 每挂载一个就强制重排一次）。颜色经 --chip 传入。
const Chip = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  padding: 4,
  borderRadius: theme.shape.borderRadius,
  backgroundColor: 'color-mix(in srgb, var(--chip) 8%, transparent)',
  border: '1px solid color-mix(in srgb, var(--chip) 19%, transparent)',
  cursor: 'grab',
  position: 'relative',
  overflow: 'hidden',
  minHeight: 22,
  containerType: 'inline-size',
  transition: createTransitionString(ANIMATIONS.listItem),
  animation: 'calendarChipIn 200ms ease both',
  '@keyframes calendarChipIn': { from: { opacity: 0 } },
  '&:hover': { backgroundColor: 'color-mix(in srgb, var(--chip) 25%, transparent)' },
  '&:active': { cursor: 'grabbing', backgroundColor: 'color-mix(in srgb, var(--chip) 31%, transparent)' },
  '&[data-celebrating]::before': {
    content: '""',
    position: 'absolute',
    inset: 0,
    background: 'rgba(76, 175, 80, 0.4)',
    transform: 'translateX(-100%)',
    animation: createAnimationString(ANIMATIONS.completion),
    zIndex: 1,
    pointerEvents: 'none',
  },
  ...GREEN_SWEEP_KEYFRAMES,
}))

const Toggle = styled(ButtonBase)(({ theme }) => ({
  width: 20,
  height: 20,
  flexShrink: 0,
  marginRight: 4,
  borderRadius: '50%',
  zIndex: 2,
  fontSize: 16,
  // 窗口窄到放不下几个字时让位给文字，完成操作仍在详情里
  '@container (max-width: 64px)': { display: 'none' },
  color: theme.palette.text.secondary,
  transition: createTransitionString(ANIMATIONS.stateChange),
  '& svg': { fontSize: 16 },
  '&:hover': { backgroundColor: theme.palette.action.hover },
  '&[data-state="done"]': { color: theme.palette.success.main },
  '&[data-state="pending"]': {
    color: theme.palette.warning.main,
    backgroundColor: theme.palette.warning.light,
    '& svg': { animation: createAnimationString(ANIMATIONS.pulse) },
    '&:hover': { backgroundColor: theme.palette.warning.main },
  },
}))

// 格子窄，一行只放得下两三个字，允许折成两行
const Text = styled('span')(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  zIndex: 2,
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: 2,
  overflow: 'hidden',
  wordBreak: 'break-all',
  fontSize: '0.68rem',
  lineHeight: 1.25,
  color: theme.palette.text.primary,
  '&[data-done]': { textDecoration: 'line-through', opacity: 0.6 },
}))

interface CalendarTodoChipProps {
  content: React.ReactNode
  color?: string
  done?: boolean
  future?: boolean
  pending?: boolean
  celebrating?: boolean
  tooltip?: React.ReactNode
  onToggle?: (...args: any[]) => void
  onSelect?: (...args: any[]) => void
  onDragStart?: (event: React.DragEvent) => void
  onDragEnd?: (event: React.DragEvent) => void
}

export default function CalendarTodoChip({
  content, color, done, future, pending, celebrating, tooltip,
  onToggle, onSelect, onDragStart, onDragEnd,
}: CalendarTodoChipProps) {
  return (
    <Tooltip title={tooltip} placement="top">
      <Chip
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        data-celebrating={celebrating || undefined}
        style={{ '--chip': color } as React.CSSProperties}
      >
        {future && !done ? (
          <ScheduleIcon sx={{ color: 'text.disabled', fontSize: 16, mr: 0.5, opacity: 0.35 }} />
        ) : (
          <Toggle
            aria-label={tr('切换完成状态')}
            data-state={done || celebrating ? 'done' : pending ? 'pending' : undefined}
            onClick={(event) => {
              event.stopPropagation()
              onToggle()
            }}
          >
            {done || celebrating ? <CheckCircleIcon /> : <RadioButtonUncheckedIcon />}
          </Toggle>
        )}
        <Text data-done={done || undefined} onClick={onSelect}>{content}</Text>
      </Chip>
    </Tooltip>
  )
}
