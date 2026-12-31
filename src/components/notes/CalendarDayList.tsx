import { useLayoutEffect, useRef, useState } from 'react'
import { Box, Button } from '@mui/material'
import { fitCount } from '../../utils/fitCount.ts'
import { t } from '../../utils/i18n'

const GAP = 4
const MORE_HEIGHT = 18
const MIN_ITEM_HEIGHT = 22

interface CalendarDayListProps {
  items: any[]
  renderItem: (item: any, index?: number) => React.ReactNode
  onMore?: (...args: any[]) => void
}

/** 月视图格子里的列表：只显示能完整放下的几条，其余折成「还有 N 项」 */
export default function CalendarDayList({ items, renderItem, onMore }: CalendarDayListProps) {
  const ref = useRef(null)
  const [size, setSize] = useState(null)
  const [count, setCount] = useState(0)

  useLayoutEffect(() => {
    const node = ref.current
    const read = () => setSize((prev) => (prev && prev.width === node.clientWidth && prev.height === node.clientHeight
      ? prev : { width: node.clientWidth, height: node.clientHeight }))
    read()
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // 最多只挂载高度上装得下的条数，几百条待办时不全量渲染
  const candidates = size ? items.slice(0, Math.floor((size.height + GAP) / (MIN_ITEM_HEIGHT + GAP)) + 1) : []

  // 内容、宽度任何变化都可能改变折行，每次渲染后重量一遍；结果相同时 React 不会再渲染
  useLayoutEffect(() => {
    if (!size) return
    const heights = candidates.map((_, i) => ref.current.children[i].offsetHeight)
    setCount(fitCount(heights, { total: items.length, available: size.height, gap: GAP, moreHeight: MORE_HEIGHT }))
  })

  const hidden = items.length - Math.min(count, candidates.length)

  return (
    <Box ref={ref} sx={{ position: 'relative', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: `${GAP}px` }}>
      {candidates.map((item, i) => (
        // 放不下的移出文档流但保留尺寸，下次仍能量到
        <Box key={item.id} sx={i < count ? { flexShrink: 0 } : { position: 'absolute', left: 0, right: 0, visibility: 'hidden' }}>
          {renderItem(item)}
        </Box>
      ))}
      {size && hidden > 0 && (
        <Button
          color="inherit"
          onClick={(event) => { event.stopPropagation(); onMore(event) }}
          sx={{ flexShrink: 0, height: MORE_HEIGHT, minWidth: 0, p: '0 4px', justifyContent: 'flex-start', fontSize: '0.66rem', fontWeight: 500, color: 'text.secondary', whiteSpace: 'nowrap' }}
        >
          {t('calendar.more', { count: hidden })}
        </Button>
      )}
    </Box>
  )
}
