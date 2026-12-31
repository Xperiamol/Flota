import { useCallback, useEffect, useState } from 'react'

const EDGE_TOLERANCE = 1

export function computeScrollFade(scrollTop: number, clientHeight: number, scrollHeight: number) {
  if (!clientHeight || scrollHeight <= clientHeight + EDGE_TOLERANCE) {
    return { top: false, bottom: false }
  }
  return {
    top: scrollTop > EDGE_TOLERANCE,
    bottom: scrollTop + clientHeight < scrollHeight - EDGE_TOLERANCE,
  }
}

export function buildScrollFadeMask({ top, bottom }, size = 16) {
  if (!top && !bottom) return 'none'
  if (top && bottom) {
    return `linear-gradient(to bottom, transparent 0, #000 ${size}px, #000 calc(100% - ${size}px), transparent 100%)`
  }
  if (top) {
    return `linear-gradient(to bottom, transparent 0, #000 ${size}px, #000 100%)`
  }
  return `linear-gradient(to bottom, #000 0, #000 calc(100% - ${size}px), transparent 100%)`
}

/**
 * 悬浮输入框上方的时间轴底部渐隐遮罩：
 * 使用 mask-image 而非实色覆盖层，在简洁、纸感、磨砂、液态玻璃四种主题及壁纸下都能自然过渡，
 * 且输入框下沿缝隙处完全透明，避免卡片从底部露底。
 */
export function buildTimelineBottomMask(composerHeight = 96) {
  const height = Number.isFinite(composerHeight) ? composerHeight : 96
  const fadeEnd = 16
  const fadeStart = Math.max(fadeEnd + 28, Math.round(height - 24))
  return `linear-gradient(to bottom, #000 0, #000 calc(100% - ${fadeStart}px), transparent calc(100% - ${fadeEnd}px), transparent 100%)`
}

/**
 * 监听滚动容器与内容尺寸变化，在上下仍有可滚内容时返回 mask-image 渐隐样式，滚到头取消。
 */
export function useScrollFade(size = 16) {
  const [element, setElement] = useState(null)
  const [fade, setFade] = useState({ top: false, bottom: false })

  const ref = useCallback((node) => {
    setElement(node)
  }, [])

  useEffect(() => {
    if (!element) {
      setFade((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev))
      return undefined
    }

    const update = () => {
      const next = computeScrollFade(element.scrollTop, element.clientHeight, element.scrollHeight)
      setFade((prev) => (prev.top === next.top && prev.bottom === next.bottom ? prev : next))
    }

    update()
    element.addEventListener('scroll', update, { passive: true })

    let resizeObserver = null
    const observeTargets = () => {
      if (!resizeObserver) return
      resizeObserver.disconnect()
      resizeObserver.observe(element)
      // 列表项增删或展开子任务会改变 scrollHeight，但滚动容器自身尺寸不变，需同时观察直接子元素
      for (const child of element.children) {
        resizeObserver.observe(child)
      }
    }

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(update)
      observeTargets()
    }

    let mutationObserver = null
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        observeTargets()
        update()
      })
      mutationObserver.observe(element, { childList: true })
    }

    return () => {
      element.removeEventListener('scroll', update)
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
    }
  }, [element])

  const maskImage = buildScrollFadeMask(fade, size)
  const fadeSx = maskImage === 'none'
    ? undefined
    : { maskImage, WebkitMaskImage: maskImage }

  return { ref, top: fade.top, bottom: fade.bottom, maskImage, fadeSx }
}

export default useScrollFade
