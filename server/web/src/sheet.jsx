import { useEffect, useRef } from 'react'
import { t } from './i18n.js'

/** 从底部升起的面板；宽屏时居中。按住顶部往下拖可以关闭。 */
export function Sheet({ label, close, children }) {
  const dialog = useRef(null)
  const drag = useRef(null)
  const leaving = useRef(false)
  useEffect(() => { dialog.current.showModal() }, [])
  const dismiss = () => {
    if (leaving.current) return
    leaving.current = true
    dialog.current.classList.add('leaving')
    setTimeout(close, 200)
  }
  const move = (event) => {
    if (drag.current === null) return
    dialog.current.style.translate = `0 ${Math.max(0, event.clientY - drag.current)}px`
  }
  const end = (event) => {
    if (drag.current === null) return
    const distance = event.clientY - drag.current
    drag.current = null
    if (distance > 90) dismiss()
    else dialog.current.style.translate = ''
  }
  return (
    <dialog ref={dialog} className="sheet" aria-label={label} onCancel={(event) => { event.preventDefault(); dismiss() }}
      onClick={(event) => { if (event.target === dialog.current) dismiss() }}>
      <div className="grip" onPointerDown={(event) => { drag.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId) }}
        onPointerMove={move} onPointerUp={end} onPointerCancel={end}><i /></div>
      <div className="sheet-body">{typeof children === 'function' ? children(dismiss) : children}</div>
      <button className="visually-hidden" onClick={dismiss}>{t('关闭')}</button>
    </dialog>
  )
}
