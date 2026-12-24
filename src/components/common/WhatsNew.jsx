import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { usePrefsStore } from '../../store/usePrefsStore'

// 随版本一起改，详细说明在 CHANGELOG.md。
const VERSION = '4.8.0'
const SEEN_KEY = 'flota.whatsNewSeen'
const NOTES = [
  '密码箱改为独立页面：能搜索、能排版，切换窗口不再丢正在输入的字。',
  '时间轴列出今天的待办，每周一给出上周小结；本机统计，不调用 AI。',
  '首页列出最近笔记里没办完的事，认得出日期、取件码和开票时间。',
  'AI 改过的笔记和待办可以撤销；待办右键能改到今天、明天或下周一。',
  '长待办列表、日历和时间轴打开时不再卡住，大画布保存时也不卡。',
  '打字后马上关窗不再丢最后几个字；两台设备分别改标题和标签不再互相覆盖。',
  '中文 Mac 上不再中英混杂；深色模式的画布不再发灰，按钮不再跳动。',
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
        <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 14, lineHeight: 1.7, '& li + li': { mt: 0.75 } }}>
          {NOTES.map(note => <li key={note}>{note}</li>)}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={() => setOpen(false)}>知道了</Button>
      </DialogActions>
    </Dialog>
  )
}
