import { alpha } from '@mui/material/styles'
import { useStore } from '../store/useStore'
import { BLUR, RADIUS } from './materials'

/**
 * 应用外框的「浮岛」布局：左侧栏、二级侧栏、主内容区是三块独立的圆角面板，
 * 放在应用背景（纯色 / 花纹 / 壁纸）上，面板之间留出间隙。
 * 所有面板共用同一种材质，面板内部的列表不再各自设置底色。
 */
export const PANE_GAP = 8
export const PANE_RADIUS = RADIUS.lg

// 有背景花纹或壁纸时，面板按「遮罩透明度」设置透出背景；没有背景时面板是实心的
const MASK_OPACITY = { none: 0.35, light: 0.6, medium: 0.8, heavy: 0.93 }

export const paneOpacity = (maskOpacity, backgroundPattern) => (
  backgroundPattern && backgroundPattern !== 'none' ? (MASK_OPACITY[maskOpacity] ?? MASK_OPACITY.medium) : 1
)

/** 当前设置下面板的不透明度 */
export const usePaneOpacity = () => {
  const maskOpacity = useStore((state) => state.maskOpacity)
  const backgroundPattern = useStore((state) => state.backgroundPattern)
  return paneOpacity(maskOpacity, backgroundPattern)
}

/**
 * 半透明面板的背景处理（类似 macOS 的毛玻璃）：大半径模糊 + 补饱和度，再压低背景自身的明暗对比。
 * 只靠模糊去不掉照片里大块的暗区（山、树），它们会在面板上留下一团团「阴影」、让文字发虚；
 * 压对比后浅色主题再略提亮、深色主题略压暗，壁纸的颜色还在，但不再有斑块，也不用再叠一层白。
 */
export const paneBackdropFilter = (theme) => (theme.palette.mode === 'dark' ? BLUR.paneDark : BLUR.paneLight)

export const liquidGlassSx = (theme, { opacity = 1, content = false, overlay = false } = {}) => {
  const dark = theme.palette.mode === 'dark'
  const onWallpaper = theme.custom.onWallpaper
  const base = dark ? 0.68 : 0.59
  const tint = onWallpaper ? Math.max(dark ? 0.5 : 0.44, opacity * 0.82) : base
  const surfaceOpacity = Math.min(0.97, tint + (content ? 0.18 : overlay ? 0.30 : 0))
  const highlight = alpha(theme.palette.common.white, dark ? 0.09 : 0.55)
  return {
    borderRadius: `${PANE_RADIUS}px`,
    backgroundColor: alpha(theme.palette.background.paper, surfaceOpacity),
    backgroundImage: `linear-gradient(135deg, ${highlight}, transparent 45%)`,
    border: `1px solid ${dark ? theme.palette.divider : alpha(theme.palette.common.white, 0.8)}`,
    boxShadow: `${theme.custom.surface.shadowSoft}, inset 0 1px 0 ${alpha(theme.palette.common.white, dark ? 0.12 : 0.95)}`,
    ...(onWallpaper ? {
      backdropFilter: paneBackdropFilter(theme),
      WebkitBackdropFilter: paneBackdropFilter(theme),
    } : {}),
  }
}

export const paneBackgroundSx = (theme) => {
  const dark = theme.palette.mode === 'dark'
  const primary = theme.palette.primary.main
  return {
    backgroundImage: [
      `radial-gradient(ellipse at top left, ${alpha(primary, dark ? 0.18 : 0.16)}, transparent 62%)`,
      `radial-gradient(ellipse at bottom right, color-mix(in srgb, ${alpha(primary, dark ? 0.16 : 0.14)}, oklch(from ${primary} l calc(c * 0.7) calc(h + 48) / ${dark ? 0.18 : 0.17}) 72%) 0%, transparent 60%)`,
    ].join(', '),
    // 浅色底要比面板深一档，渐变淡出的角落里面板边缘才看得清
    backgroundColor: dark ? theme.palette.background.default : `color-mix(in srgb, ${primary} 4%, ${theme.palette.background.default})`,
  }
}

/**
 * 直接放在壁纸上的小控件（工具栏按钮等）：设了壁纸时背景花色不可控，
 * 给按钮垫一层轻玻璃保证文字和图标可读；纯色 / 花纹背景下不需要。
 */
export const wallpaperControlGlassSx = (theme) => {
  const dark = theme.palette.mode === 'dark'
  return {
    backgroundColor: dark ? 'rgba(36,36,40,0.52)' : 'rgba(255,255,255,0.58)',
    backdropFilter: BLUR.medium,
    WebkitBackdropFilter: BLUR.medium,
    boxShadow: dark
      ? 'inset 0 0 0 1px rgba(255,255,255,0.08)'
      : 'inset 0 0 0 1px rgba(255,255,255,0.7), 0 1px 3px rgba(22,22,24,0.06)',
  }
}
