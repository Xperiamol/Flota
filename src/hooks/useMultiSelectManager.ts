import { useEffect, useMemo, useRef } from 'react'
import { useMultiSelect } from './useMultiSelect'

/** 列表的多选状态单向通知给 App 顶层工具栏 */
export const useMultiSelectManager = ({ items = [], itemType = '', onMultiSelectChange, onMultiSelectRefChange }: { items?: any[]; itemType?: string; onMultiSelectChange?: (value: any) => void; onMultiSelectRefChange?: (ref: any) => void }) => {
  const order = useMemo(() => items.map((item) => item.id), [items])
  const multiSelect = useMultiSelect(order)
  const { isMultiSelectMode: active, selectedIds, selectAll, selectNone, exitMultiSelectMode } = multiSelect

  const callbacks = useRef(null)
  callbacks.current = { onMultiSelectChange, onMultiSelectRefChange, itemType }
  const wasActive = useRef(false)

  useEffect(() => {
    // 从没进入过多选的列表不上报，免得盖掉别的列表的状态
    if (!active && !wasActive.current) return
    wasActive.current = active
    const { onMultiSelectChange: notify, itemType: type } = callbacks.current
    notify?.({ isActive: active, selectedIds, selectedCount: selectedIds.length, totalCount: order.length, itemType: type })
  }, [active, selectedIds, order.length])

  useEffect(() => {
    if (!active) return undefined
    callbacks.current.onMultiSelectRefChange?.({ selectAll, selectNone, exitMultiSelectMode })
    return () => callbacks.current.onMultiSelectRefChange?.(null)
  }, [active, selectAll, selectNone, exitMultiSelectMode])

  // 列表卸载（切视图、进回收站）时收起工具栏
  useEffect(() => () => {
    if (!wasActive.current) return
    const { onMultiSelectChange: notify, itemType: type } = callbacks.current
    notify?.({ isActive: false, selectedIds: [], selectedCount: 0, totalCount: 0, itemType: type })
  }, [])

  return multiSelect
}
