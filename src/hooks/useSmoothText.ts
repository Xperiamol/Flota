import { useEffect, useRef, useState } from 'react'
import { useMediaQuery } from '@mui/material'
import { nextSmoothCount, splitGraphemes } from '../utils/aiCore/smoothText.ts'

const isDocumentHidden = () => typeof document !== 'undefined' && Boolean(document.hidden)

/**
 * 流式输出平滑吐字：
 * - active=true 时按 rAF 逐帧放出积压字素，每帧放出 max(1, ceil(积压 / 14))
 * - target 变成非前缀时直接切换为全文
 * - active 从 true 变为 false 时在 200ms 内放完剩余字素
 * - 一开始就不处于 active 的历史消息、reduced-motion 或窗口隐藏时直接显示全文
 */
export default function useSmoothText(target: string, active: boolean) {
  const text = String(target || '')
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const wasActiveRef = useRef(Boolean(active))
  const immediate = reducedMotion || isDocumentHidden() || (!active && !wasActiveRef.current)

  const [display, setDisplay] = useState(() => (immediate ? text : ''))

  const activeRef = useRef(Boolean(active))
  activeRef.current = Boolean(active)
  const targetRef = useRef(text)
  targetRef.current = text
  const reducedMotionRef = useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion

  const stateRef = useRef(null)
  if (stateRef.current === null) {
    const initialText = immediate ? text : ''
    const initialSegments = splitGraphemes(initialText)
    stateRef.current = {
      prevTarget: initialText,
      segments: initialSegments,
      shownCount: initialSegments.length,
      shownText: initialText,
      draining: false,
      drainStartTime: 0,
      drainStartCount: initialSegments.length,
      rafId: null,
    }
  }

  const cancelFrame = () => {
    const state = stateRef.current
    if (state.rafId != null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(state.rafId)
      state.rafId = null
    }
  }

  const snapTo = (nextText) => {
    cancelFrame()
    const state = stateRef.current
    const segments = splitGraphemes(nextText)
    state.prevTarget = nextText
    state.segments = segments
    state.shownCount = segments.length
    state.shownText = nextText
    state.draining = false
    setDisplay(nextText)
  }

  useEffect(() => {
    const state = stateRef.current

    if (reducedMotion || isDocumentHidden()) {
      snapTo(text)
      return undefined
    }

    if (!active && !wasActiveRef.current) {
      snapTo(text)
      return undefined
    }

    if (active) {
      wasActiveRef.current = true
      state.draining = false
    }

    // 目标文本不再是已展示内容或上次目标的前缀时，直接切到新全文
    const isPrefix = text.startsWith(state.prevTarget) && text.startsWith(state.shownText)
    if (!isPrefix) {
      snapTo(text)
      return undefined
    }

    if (text !== state.prevTarget) {
      state.prevTarget = text
      state.segments = splitGraphemes(text)
    }

    if (state.shownCount >= state.segments.length) {
      cancelFrame()
      state.shownText = text
      state.draining = false
      if (!active) wasActiveRef.current = false
      setDisplay(text)
      return undefined
    }

    if (!active && !state.draining) {
      state.draining = true
      state.drainStartTime = typeof performance !== 'undefined' ? performance.now() : Date.now()
      state.drainStartCount = state.shownCount
    }

    if (state.rafId == null && typeof window !== 'undefined') {
      const tick = (now) => {
        state.rafId = null
        if (reducedMotionRef.current || isDocumentHidden()) {
          snapTo(targetRef.current)
          return
        }
        const totalCount = state.segments.length
        const elapsedMs = state.draining ? Math.max(0, now - state.drainStartTime) : 0
        const nextCount = nextSmoothCount({
          shownCount: state.shownCount,
          totalCount,
          active: activeRef.current,
          drainStartCount: state.drainStartCount,
          elapsedMs,
        })
        if (nextCount !== state.shownCount) {
          state.shownCount = nextCount
          state.shownText = nextCount >= totalCount
            ? state.prevTarget
            : state.segments.slice(0, nextCount).join('')
          setDisplay(state.shownText)
        }
        if (state.shownCount < totalCount) {
          state.rafId = window.requestAnimationFrame(tick)
        } else {
          state.draining = false
          if (!activeRef.current) wasActiveRef.current = false
        }
      }
      state.rafId = window.requestAnimationFrame(tick)
    }

    return undefined
  }, [text, active, reducedMotion])

  // 窗口切到后台时 rAF 不会运行，直接同步为全文并停掉待执行帧
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onVisibility = () => {
      if (document.hidden) snapTo(targetRef.current)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cancelFrame()
    }
  }, [])

  const nonPrefix = stateRef.current.prevTarget !== '' && !text.startsWith(stateRef.current.prevTarget)
  return immediate || nonPrefix ? text : display
}
