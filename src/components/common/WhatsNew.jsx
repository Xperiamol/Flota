import { tr } from '../../utils/tr.mjs'
import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { usePrefsStore } from '../../store/usePrefsStore'

// 随版本一起改，详细说明在 CHANGELOG.md。
const VERSION = '4.9.0'
const SEEN_KEY = 'flota.whatsNewSeen'
const SECTIONS = [
  [tr('新功能'), [
    tr('笔记可以分享为图片或文字，长图按段落分张。'),
    tr('Flota 的话移到时间轴左边，每类提示可单独调频率。'),
    tr('笔记搜索多出「意思相近」一组（需开启检索索引和向量模型）。'),
    tr('侧栏、待办和日历视图可以记住上次的状态。'),
    tr('窗口顶部并成一行，英文界面补全。'),
  ]],
  [tr('问题修复'), [
    tr('列表多选选中看不见的笔记，数量对不上。'),
    tr('导入 CSV 时，带换行的笔记被拆成好几条。'),
    tr('云端索引有一条损坏，整次同步就中断。'),
    tr('后台刷新时，搜索结果变回全部笔记。'),
    tr('深色模式下部分文字和标签看不清。'),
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
