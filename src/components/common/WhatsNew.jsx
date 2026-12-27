import { tr } from '../../utils/tr.mjs'
import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { usePrefsStore } from '../../store/usePrefsStore'

// 随版本一起改，详细说明在 CHANGELOG.md。
const VERSION = '4.10.1'
const SEEN_KEY = 'flota.whatsNewSeen'
const SECTIONS = [
  [tr('新功能'), [
    tr('AI 页可以搜索对话，也能重新生成回复。'),
    tr('四象限里可以直接新建待办。'),
  ]],
  [tr('优化'), [
    tr('AI 页的「新建」移到顶部，和笔记、待办一致。'),
    tr('AI 回复重新排版，文字逐字出现。'),
    tr('四象限对齐，日期写法统一。'),
  ]],
  [tr('问题修复'), [
    tr('导出到 Obsidian 缺少笔记、图片和录音，请重新导出一次。'),
    tr('AI 回复里的代码显示为空白。'),
    tr('早上 8 点前到期的待办提前显示为逾期。'),
  ]],
]

export default function WhatsNew({ ready }) {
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
