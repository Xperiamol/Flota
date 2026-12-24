// 分屏时编辑框与预览按滚动比例联动。只有用户正在操作的那一侧带动另一侧，不会来回打架。

const range = (el) => Math.max(0, el.scrollHeight - el.clientHeight)

/** 源滚到哪个比例，目标就滚到同一比例（到顶对到顶，到底对到底） */
export const mapScrollTop = (from, to) => {
  const fromRange = range(from)
  return fromRange ? Math.min(1, from.scrollTop / fromRange) * range(to) : 0
}

const INTENT = ['wheel', 'pointerdown', 'keydown', 'touchstart', 'focusin']

export function linkScroll(editor, preview, {
  schedule = (fn) => requestAnimationFrame(fn),
  cancel = (id) => cancelAnimationFrame(id),
  Observer = globalThis.MutationObserver,
} = {}) {
  // 进入分屏时保留已经滚到位置的那一侧
  let driver = !editor.scrollTop && preview.scrollTop ? preview : editor
  let frame = 0
  const sync = () => {
    cancel(frame)
    frame = schedule(() => {
      const target = driver === editor ? preview : editor
      const top = mapScrollTop(driver, target)
      if (Math.abs(target.scrollTop - top) >= 1) target.scrollTop = top
    })
  }
  const unbind = [editor, preview].flatMap((el) => {
    const take = () => { driver = el }
    const onScroll = () => { if (driver === el) sync() }
    INTENT.forEach((type) => el.addEventListener(type, take, { passive: true }))
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      INTENT.forEach((type) => el.removeEventListener(type, take))
      el.removeEventListener('scroll', onScroll)
    }
  })
  // 预览的段落更新后内容高度会变，编辑中要重新对齐
  const observer = Observer ? new Observer(() => { if (driver === editor) sync() }) : null
  observer?.observe(preview, { childList: true })
  if (driver.scrollTop) sync()

  return () => {
    cancel(frame)
    observer?.disconnect()
    unbind.forEach((off) => off())
  }
}
