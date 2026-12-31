import { useCallback, useRef, useState } from 'react'
import type { ElementType, ReactNode } from 'react'

/** 长列表分批渲染：先画一屏多一点，快滚到末尾时再画下一批。一次画上千条会让界面卡住几秒。 */
interface ProgressiveItemsProps<T> {
  items: T[]
  renderItem: (item: T, index: number, array: T[]) => ReactNode
  batch?: number
  component?: ElementType
}

const ProgressiveItems = <T,>({ items, renderItem, batch = 40, component: Sentinel = 'div' }: ProgressiveItemsProps<T>) => {
  const [limit, setLimit] = useState(batch)
  const observer = useRef<IntersectionObserver | null>(null)
  // 依赖 limit：每画完一批重新观察，哨兵仍在可视范围内时会接着画
  const sentinel = useCallback((node: Element | null) => {
    observer.current?.disconnect()
    if (!node) return
    observer.current = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLimit(limit + batch)
    }, { rootMargin: '400px', scrollMargin: '400px' } as IntersectionObserverInit)
    observer.current.observe(node)
  }, [limit, batch])

  return (
    <>
      {items.slice(0, limit).map(renderItem)}
      {items.length > limit && <Sentinel ref={sentinel} aria-hidden style={{ height: 1, flexShrink: 0, listStyle: 'none' }} />}
    </>
  )
}

export default ProgressiveItems
