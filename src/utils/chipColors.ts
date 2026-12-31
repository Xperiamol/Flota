import { alpha, getContrastRatio, hslToRgb, lighten } from '@mui/system/colorManipulator'

// 主题给默认芯片铺的是一层灰（盖过 sx 里的同色底），深色下它叠在选中行上时最亮，按这个算对比度
export const DARK_CHIP_BACKGROUND = 'rgb(69, 69, 76)'
const TINT = 0.125

/** 彩色标签/芯片的颜色。浅色模式用原色；深色模式把文字提亮到对芯片底色至少 4.5:1。 */
export function chipColors(color, isDark) {
  const rgb = color.startsWith('hsl') ? hslToRgb(color) : color
  const backgroundColor = alpha(rgb, TINT)
  if (!isDark) return { color, backgroundColor }
  let text = rgb
  for (let step = 1; step <= 20 && getContrastRatio(text, DARK_CHIP_BACKGROUND) < 4.5; step++) text = lighten(rgb, step * 0.05)
  return { color: text, backgroundColor }
}
