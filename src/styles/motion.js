// 全应用的进场动效。只给进场做动画，离场立即完成：切换要跟手，不让人等。
// 只动 opacity / transform，且用 backwards 填充：结束后不残留 transform，不影响内部的 fixed 浮层。
import { EASING } from '../utils/animationConfig'

export const motionStyles = {
  '@keyframes flota-view-in': {
    from: { opacity: 0, transform: 'translate3d(0, 6px, 0)' },
    to: { opacity: 1, transform: 'none' },
  },
  '@keyframes flota-dialog-in': {
    from: { transform: 'translate3d(0, 8px, 0) scale(0.97)' },
    to: { transform: 'none' },
  },
  '@keyframes flota-fade-in': {
    from: { opacity: 0 },
  },
  // 主内容区换页面时，新页面轻轻浮现（display 从 none 恢复时也会重放）
  '.flota-view-host > *': { animation: `flota-view-in 240ms ${EASING.standard} backwards` },
  '@media (prefers-reduced-motion: reduce)': {
    '.flota-view-host > *, .MuiDialog-paper': { animation: 'none !important' },
  },
}
