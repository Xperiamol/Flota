import { cloneElement, forwardRef, isValidElement } from 'react'
import type { ElementType, ReactElement } from 'react'
import type { BoxProps, Theme } from '@mui/material'
import { Box, ButtonBase, Tooltip } from '@mui/material'
import { alpha, useTheme } from '@mui/material/styles'
import SlidingHighlight from './SlidingHighlight'
import { BLUR, RADIUS } from '../../styles/materials'

/**
 * 分段控件：几个互斥选项排成一条，选中项是一块实心小片（视图切换、设置里的单选）。
 *
 * 两种尺寸：
 * - medium：顶部栏、编辑器标题栏，总高 32，与旁边的 32px 图标按钮对齐
 * - small：设置行、对话框里的单选，总高 28
 *
 * 内外圆角保持同心：外圆角 = 选中块圆角 + 内边距 + 1px 边框。
 */
const SIZES = {
  medium: { height: 32, pad: 2, fontSize: '0.78rem', px: 1.5, icon: 15 },
  small: { height: 28, pad: 2, fontSize: '0.75rem', px: 1.1, icon: 14 },
}
const INNER_RADIUS = RADIUS.sm - 1

type SegmentSize = keyof typeof SIZES

const trackSx = (theme: Theme, size: SegmentSize, fullWidth: boolean) => {
  const dark = theme.palette.mode === 'dark'
  const { height, pad } = SIZES[size]
  return {
    position: 'relative',
    display: fullWidth ? 'flex' : 'inline-flex',
    width: fullWidth ? '100%' : 'auto',
    alignItems: 'center',
    flexShrink: 0,
    gap: `${pad}px`,
    p: `${pad}px`,
    height,
    boxSizing: 'border-box',
    borderRadius: `${INNER_RADIUS + pad + 1}px`,
    border: `1px solid ${dark ? 'rgba(255,255,255,0.09)' : 'rgba(22,22,24,0.07)'}`,
    backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(22,22,24,0.035)',
    backdropFilter: BLUR.medium,
    WebkitBackdropFilter: BLUR.medium,
  }
}

const segmentSx = (theme: Theme, size: SegmentSize, active: boolean, { fullWidth, iconOnly }: { fullWidth: boolean; iconOnly: boolean }) => {
  const dark = theme.palette.mode === 'dark'
  const { height, pad, fontSize, px } = SIZES[size]
  const segmentHeight = height - pad * 2 - 2
  return {
    flex: fullWidth ? 1 : '0 0 auto',
    height: segmentHeight,
    minWidth: iconOnly ? segmentHeight + 4 : 0,
    px: iconOnly ? 0 : px,
    gap: 0.5,
    borderRadius: `${INNER_RADIUS}px`,
    fontSize,
    fontWeight: 600,
    lineHeight: 1,
    letterSpacing: '0.01em',
    whiteSpace: 'nowrap',
    color: active ? 'text.primary' : 'text.secondary',
    // 选中的底色由 SlidingHighlight 画
    backgroundColor: 'transparent',
    position: 'relative',
    transition: 'background-color 160ms ease, color 160ms ease',
    '&:hover': active ? null : {
      color: 'text.primary',
      backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(22,22,24,0.05)',
    },
    '&.Mui-focusVisible': { outline: `2px solid ${alpha(theme.palette.primary.main, 0.6)}`, outlineOffset: 1 },
    '&.Mui-disabled': { color: 'text.disabled' },
  }
}

/**
 * @param {object} props
 * @param {Array<{ value: any, label: string, icon?: React.ElementType|React.ReactElement, disabled?: boolean, tooltip?: string }>} props.options
 * @param {any} props.value
 * @param {(value: any) => void} props.onChange 点已选中的项不会触发
 * @param {'medium'|'small'} [props.size]
 * @param {boolean} [props.fullWidth] 撑满父容器，各项等分
 * @param {boolean} [props.iconOnly] 只显示图标（标签进 tooltip）
 * @param {string} [props.ariaLabel]
 */
export interface SegmentedOption {
  value: any
  label?: string
  icon?: ElementType | ReactElement<any>
  disabled?: boolean
  tooltip?: string
}

export interface SegmentedControlProps extends Omit<BoxProps, 'onChange'> {
  options: SegmentedOption[]
  value: any
  onChange?: (value: any) => void
  size?: SegmentSize
  fullWidth?: boolean
  iconOnly?: boolean
  ariaLabel?: string
}

const SegmentedControl = forwardRef<HTMLDivElement, SegmentedControlProps>(function SegmentedControl({ options, value, onChange, size = 'medium', fullWidth = false, iconOnly = false, ariaLabel, sx, ...rest }, ref) {
  const dark = useTheme().palette.mode === 'dark'
  return (
    <Box
      ref={ref}
      className="flota-segmented"
      role="group"
      aria-label={ariaLabel}
      sx={[(theme) => trackSx(theme, size, fullWidth), ...(Array.isArray(sx) ? sx : [sx])]}
      {...rest}
    >
      <SlidingHighlight
        selector='[aria-pressed="true"]'
        radius={INNER_RADIUS}
        color={dark ? 'rgba(255,255,255,0.12)' : '#ffffff'}
        shadow={dark ? '0 1px 2px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.05)' : '0 1px 3px rgba(22,22,24,0.10)'}
      />
      {options.map((option) => {
        const active = option.value === value
        const iconSize = SIZES[size].icon
        // icon 可以是组件（ArticleIcon）也可以是元素（<ArticleIcon />）
        const Icon = option.icon
        const iconNode = isValidElement<any>(Icon)
          ? cloneElement(Icon, { sx: { fontSize: iconSize, ...Icon.props.sx } })
          : Icon ? <Icon sx={{ fontSize: iconSize }} /> : null
        const button = (
          <ButtonBase
            key={String(option.value)}
            aria-pressed={active}
            aria-label={iconOnly ? option.label : undefined}
            disabled={option.disabled}
            onClick={() => { if (!active) onChange?.(option.value) }}
            sx={(theme) => segmentSx(theme, size, active, { fullWidth, iconOnly })}
          >
            {iconNode}
            {!iconOnly && option.label}
          </ButtonBase>
        )
        const title = option.tooltip ?? (iconOnly ? option.label : '')
        return title
          ? <Tooltip key={String(option.value)} title={title}><span style={{ display: 'inline-flex', flex: fullWidth ? 1 : undefined }}>{button}</span></Tooltip>
          : button
      })}
    </Box>
  )
})

export default SegmentedControl
