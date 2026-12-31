import { tr } from '../../utils/tr.ts'
import { useEffect, useState } from 'react'
import { Box, Slide, Switch } from '@mui/material'
import { TodoReminderCard } from './TodoReminderWindow'
import { SettingRow } from '../settings/SettingRow'

const supported = 'Notification' in window
const granted = () => supported && Notification.permission === 'granted'

/** 网页版的到期提醒：页面右上角的卡片；页面在后台而且用户允许过，再发一条系统通知 */
export default function WebReminders() {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => window.electronAPI?.todoReminder?.onUpdate?.((payload) => {
    setOpen(Boolean(payload))
    if (!payload) return // 留着内容，卡片滑出时不会变空
    setData(payload)
    if (!document.hidden || !granted()) return
    const notification = new Notification(payload.todo.content, { tag: `flota-todo-${payload.todo.id}` })
    notification.onclick = () => { window.focus(); notification.close() }
  }), [])

  return (
    <Slide direction="left" in={open} mountOnEnter unmountOnExit>
      <Box role="status" sx={{ position: 'fixed', top: 56, right: 16, width: 340, height: 132, zIndex: 'snackbar' }}>
        <TodoReminderCard data={data} />
      </Box>
    </Slide>
  )
}

/** 设置 → 待办：允许浏览器发系统通知。允许之后只能在浏览器里收回，所以开了就不能在这里关 */
export function BrowserNotificationSetting() {
  const [on, setOn] = useState(granted)
  if (!supported) return null
  return (
    <SettingRow
      primary={tr('系统通知')}
      action={<Switch checked={on} disabled={on || Notification.permission === 'denied'}
        onChange={() => Notification.requestPermission().then(() => setOn(granted()))}
        inputProps={{ 'aria-label': tr('系统通知') }} />}
    />
  )
}
