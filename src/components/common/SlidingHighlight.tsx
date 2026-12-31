import { useLayoutEffect, useRef } from 'react'
import { Box } from '@mui/material'

const TRANSITION = ['transform', 'width', 'height'].map((name) => `${name} 280ms cubic-bezier(0.32, 0.72, 0, 1)`).join(', ')

/**
 * 选中项的底色：换选中项时从旧位置滑到新位置，而不是一灭一亮。
 * 放进 position: relative 的容器里，selector 用来找当前选中的元素；没有选中项时淡出。
 * 直接写 DOM 样式，不触发 React 重渲染。
 */
interface SlidingHighlightProps {
  selector: string
  color?: string
  radius?: number | string
  shadow?: string
}

export default function SlidingHighlight({ selector, color, radius, shadow = 'none' }: SlidingHighlightProps) {
  const ref = useRef(null)

  useLayoutEffect(() => {
    const pill = ref.current
    const host = pill.parentElement
    let shown = false
    let target = null

    const place = (animate) => {
      const next = host.querySelector(selector)
      if (next !== target) {
        if (target) sizes.unobserve(target)
        if (next) sizes.observe(next)
        target = next
      }
      if (!next || !next.offsetWidth) {
        pill.style.opacity = 0
        shown = false
        return
      }
      const from = host.getBoundingClientRect()
      const rect = next.getBoundingClientRect()
      // 进场动画会缩放祖先元素，换算回布局尺寸；菜单弹出时横竖比例不一样，分开算
      const scaleX = host.offsetWidth ? from.width / host.offsetWidth : 1
      const scaleY = host.offsetHeight ? from.height / host.offsetHeight : 1
      pill.style.transition = animate && shown ? TRANSITION : 'none'
      pill.style.width = `${rect.width / scaleX}px`
      pill.style.height = `${rect.height / scaleY}px`
      pill.style.transform = `translate(${(rect.left - from.left) / scaleX - host.clientLeft + host.scrollLeft}px, ${(rect.top - from.top) / scaleY - host.clientTop + host.scrollTop}px)`
      pill.style.opacity = 1
      shown = true
    }

    // 尺寸变化（窗口缩放、字体加载）直接到位；换选中项才滑动
    const sizes = new ResizeObserver(() => place(false))
    sizes.observe(host)
    const changes = new MutationObserver(() => place(true))
    changes.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-current'] })
    place(false)
    return () => { sizes.disconnect(); changes.disconnect() }
  }, [selector])

  return (
    <Box
      ref={ref}
      aria-hidden
      sx={{
        position: 'absolute', top: 0, left: 0, opacity: 0, pointerEvents: 'none',
        borderRadius: `${radius}px`, backgroundColor: color, boxShadow: shadow,
        '@media (prefers-reduced-motion: reduce)': { transition: 'none !important' },
      }}
    />
  )
}
