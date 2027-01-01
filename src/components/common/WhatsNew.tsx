import { tr } from '../../utils/tr.ts'
import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { usePrefsStore } from '../../store/usePrefsStore'

// 随版本一起改，详细说明在 CHANGELOG.md。
const VERSION = '4.11.3'
const SEEN_KEY = 'flota.whatsNewSeen'
const SECTIONS = [
  [tr('优化'), [
    tr('「?」里的配置步骤写得更细，补上了实名认证、充值和各项该填哪里。'),
    tr('MCP 写明了配置文件为空和已有其他服务时怎么粘贴。'),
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
