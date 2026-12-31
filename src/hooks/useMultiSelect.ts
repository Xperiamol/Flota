import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { range, retain, selectAll as selectEvery, toggle } from '../utils/selection.ts'

const IDLE = { active: false, ids: new Set(), anchor: null }
const EDGE = 36
// 弹层开着时 Esc 归弹层
const OVERLAY = '.MuiModal-root:not(.MuiModal-hidden), [role="dialog"]'
const TEXT_FIELD = 'input:not([type="checkbox"]), textarea, [contenteditable="true"]'

const scrollerOf = (node) => {
  for (let el = node.parentElement; el; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  }
  return null
}

/**
 * 列表多选。order 是当前可见项的 id（按显示顺序），选中集合永远是它的子集。
 * 行元素需带 data-select-id，供划选定位。
 */
export const useMultiSelect = (order: any[]) => {
  const [state, setState] = useState(IDLE)
  const orderRef = useRef(order)
  orderRef.current = order
  const selected = useMemo(() => retain(order, state.ids), [order, state.ids])
  const stateRef = useRef(state)
  stateRef.current = { ...state, ids: selected }
  const stopDrag = useRef(null)

  // 筛掉、删掉的项不能在重新出现时又带着勾
  useEffect(() => {
    if (selected !== state.ids) setState((current) => ({ ...current, ids: retain(orderRef.current, current.ids) }))
  }, [selected, state.ids])

  const enterMultiSelectMode = useCallback((id = null) => {
    setState({ active: true, ids: new Set(id == null ? [] : [id]), anchor: id })
  }, [])
  const exitMultiSelectMode = useCallback(() => {
    stopDrag.current?.()
    setState(IDLE)
  }, [])
  const selectAll = useCallback(() => {
    setState((current) => current.active ? { ...current, ids: selectEvery(orderRef.current) } : current)
  }, [])
  const selectNone = useCallback(() => {
    setState((current) => current.active ? { ...current, ids: new Set() } : current)
  }, [])

  const pick = useCallback((id, extend) => {
    const { ids, anchor } = stateRef.current
    const next = extend && anchor != null && orderRef.current.includes(anchor)
      ? { active: true, ids: range(orderRef.current, anchor, id, ids), anchor }
      : { active: true, ids: toggle(ids, id), anchor: id }
    stateRef.current = next
    setState(next)
  }, [])

  const handleClick = useCallback((event, id, normalClick) => {
    if (stateRef.current.active) {
      event.preventDefault()
      pick(id, event.shiftKey)
    } else if (event.metaKey || event.ctrlKey) {
      event.preventDefault()
      enterMultiSelectMode(id)
    } else {
      normalClick?.(id)
    }
  }, [pick, enterMultiSelectMode])

  const handleContextMenu = useCallback((event, openMenu) => {
    event.preventDefault()
    if (!stateRef.current.active) openMenu()
  }, [])

  // 在勾选框上按下：切换这一项；按住上下拖动把经过的项设成同一状态
  const startDragSelect = useCallback((event, id) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    if (event.shiftKey) return pick(id, true)
    const base = stateRef.current.ids
    const on = !base.has(id)
    pick(id, false)

    const row = event.currentTarget.closest('[data-select-id]')
    const scroller = row && scrollerOf(row)
    if (!scroller) return undefined
    const x = event.clientX
    let y = event.clientY
    let frame = 0
    const paint = () => {
      const box = scroller.getBoundingClientRect()
      const at = Math.min(box.bottom - 2, Math.max(box.top + 2, y))
      const key = document.elementFromPoint(x, at)?.closest<HTMLElement>('[data-select-id]')?.dataset.selectId
      const target = key == null ? undefined : orderRef.current.find((item) => String(item) === key)
      if (target === undefined) return
      setState({ active: true, ids: range(orderRef.current, id, target, base, on), anchor: id })
    }
    const scroll = () => {
      const box = scroller.getBoundingClientRect()
      const speed = y < box.top + EDGE ? y - box.top - EDGE : y > box.bottom - EDGE ? y - box.bottom + EDGE : 0
      if (speed) {
        scroller.scrollTop += Math.max(-14, Math.min(14, speed / 3))
        paint()
      }
      frame = requestAnimationFrame(scroll)
    }
    const move = (next) => {
      if (!(next.buttons & 1)) return stop()
      y = next.clientY
      paint()
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stop)
      stopDrag.current = null
    }
    stopDrag.current?.()
    stopDrag.current = stop
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
    frame = requestAnimationFrame(scroll)
    return undefined
  }, [pick])

  useEffect(() => () => stopDrag.current?.(), [])

  useEffect(() => {
    if (!state.active) return undefined
    const onKeyDown = (event) => {
      if (document.querySelector(OVERLAY)) return
      if (event.key === 'Escape') {
        exitMultiSelectMode()
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && !event.target.closest?.(TEXT_FIELD)) {
        event.preventDefault()
        selectAll()
      }
    }
    // 捕获阶段：此时弹层还没被这次按键关掉，能判断出来
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [state.active, exitMultiSelectMode, selectAll])

  return {
    isMultiSelectMode: state.active,
    selectedIds: useMemo(() => [...selected], [selected]),
    isSelected: (id) => selected.has(id),
    enterMultiSelectMode,
    exitMultiSelectMode,
    selectAll,
    selectNone,
    handleClick,
    handleContextMenu,
    startDragSelect,
  }
}
