import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { usePrefsStore } from '../../store/usePrefsStore'

// 随版本一起改，详细说明在 CHANGELOG.md。
const VERSION = '4.8.0'
const SEEN_KEY = 'flota.whatsNewSeen'
const SECTIONS = [
  ['新功能', [
    '密码箱改为独立页面，可以搜索、排版和删除条目。',
    '时间轴列出今天的待办，每周一给出上周小结。',
    '首页列出最近笔记里没办完的事。',
    'AI 改过的内容可以撤销；待办右键直接改期。',
  ]],
  ['问题修复', [
    '长待办列表、日历和大画布操作时卡住。',
    '打字后马上关窗，最后几个字丢失。',
    '两台设备分别改标题和标签，同步后互相覆盖。',
    '中文 Mac 上界面中英混杂。',
    '深色模式画布发灰，选中图形时按钮跳动。',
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
      <DialogTitle>Flota {VERSION.replace(/\.0$/, '')} 更新内容</DialogTitle>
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
        <Button variant="contained" onClick={() => setOpen(false)}>知道了</Button>
      </DialogActions>
    </Dialog>
  )
}
