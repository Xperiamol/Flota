import { tr } from '../../utils/tr.ts'
import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { usePrefsStore } from '../../store/usePrefsStore'

// 随版本一起改，详细说明在 CHANGELOG.md。
const VERSION = '4.11.0'
const SEEN_KEY = 'flota.whatsNewSeen'
const SECTIONS = [
  [tr('新功能'), [
    tr('MCP 随应用自带，复制配置就能连接 Claude Desktop；以前配置过的请重新复制一次。'),
    tr('CalDAV 日历可以双向同步待办。'),
  ]],
  [tr('优化'), [
    tr('Excel 表格转换速度约为原来的 3 倍。'),
    tr('云同步带来新内容后，待办页立即刷新。'),
  ]],
  [tr('问题修复'), [
    tr('导入旧版备份时，待办和设置没有写入。'),
    tr('macOS 上复制的 MCP 配置路径写错。'),
  ]],
]

export default function WhatsNew({ ready }: { ready?: boolean }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!ready || localStorage.getItem(SEEN_KEY) === VERSION) return
    // 全新安装看引导页就够了，只给升级上来的用户弹。
    if (usePrefsStore.getState().onboardingSeen) setOpen(true)
    localStorage.setItem(SEEN_KEY, VERSION)
  }, [ready])

  return (
    <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
      <DialogTitle>{tr('Flota {0} 更新内容', VERSION.replace(/\.0$/, ''))}</DialogTitle>
      <DialogContent>
        {SECTIONS.map(([heading, notes]) => (
          <Box key={heading} sx={{ '& + &': { mt: 2 } }}>
            <Box sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary', mb: 0.5 }}>{heading}</Box>
            <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 14, lineHeight: 1.7 }}>
              {notes.map(note => <li key={note}>{note}</li>)}
            </Box>
          </Box>
        ))}
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={() => setOpen(false)}>{tr('知道了')}</Button>
      </DialogActions>
    </Dialog>
  )
}
