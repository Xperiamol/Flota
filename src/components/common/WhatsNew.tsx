import { tr } from '../../utils/tr.ts'
import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { usePrefsStore } from '../../store/usePrefsStore'

// 随版本一起改，详细说明在 CHANGELOG.md。
const VERSION = '4.11.2'
const SEEN_KEY = 'flota.whatsNewSeen'
const SECTIONS = [
  [tr('新功能'), [
    tr('应用内直接下载更新，中断了能接着下。从下一版开始生效。'),
    tr('AI、坚果云、联网搜索、语音识别等设置旁有「?」，点开看配置步骤。'),
    tr('可以部署到自己的服务器，在浏览器里使用 Flota。'),
  ]],
  [tr('优化'), [
    tr('AI 模型列表换成现在可用的型号。'),
  ]],
  [tr('问题修复'), [
    tr('DeepSeek 停用了旧模型名，AI 一直报错。'),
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
