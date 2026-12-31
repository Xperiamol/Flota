import { useEffect, useState } from 'react'
import { Box, Button, Fade, Typography } from '@mui/material'
import { CloseRounded, StarRounded } from '@mui/icons-material'
import { tr } from '../../utils/tr.ts'
import { useStore } from '../../store/useStore'
import { usePrefsStore } from '../../store/usePrefsStore'
import { glassSx } from '../../styles/materials'
import { DURATION_MS } from '../../utils/animationConfig'
import { answerStarPrompt, recordActiveDay, shouldAskForStar } from '../../utils/starPrompt.ts'
import PanelIconButton from './PanelIconButton'

const REPO_URL = 'https://github.com/Xperiamol/Flota'
// 打开应用多半是来记东西的，先让人做完手头的事
const DELAY_MS = 90 * 1000
const RETRY_MS = 30 * 1000

/** 正在输入，或有对话框、菜单开着时不打扰 */
const isBusy = () => document.hidden ||
  Boolean(document.activeElement?.closest?.('input, textarea, [contenteditable="true"]')) ||
  Boolean(document.querySelector('.MuiModal-root:not([aria-hidden="true"])'))

export default function StarPrompt({ ready }: { ready?: boolean }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!ready) return undefined
    const { starPrompt, setPref } = usePrefsStore.getState()
    const state = recordActiveDay(starPrompt, new Date().toLocaleDateString('sv'))
    if (state !== starPrompt) setPref('starPrompt', state)
    let timer: ReturnType<typeof setTimeout>
    const ask = () => {
      const current = usePrefsStore.getState().starPrompt
      if (!shouldAskForStar(current, { now: Date.now(), noteCount: useStore.getState().notes.length })) return
      if (isBusy()) timer = setTimeout(ask, RETRY_MS)
      else setOpen(true)
    }
    if (!state.done) timer = setTimeout(ask, DELAY_MS)
    return () => clearTimeout(timer)
  }, [ready])

  const answer = (choice) => {
    setOpen(false)
    const { starPrompt, setPref } = usePrefsStore.getState()
    setPref('starPrompt', answerStarPrompt(starPrompt, choice, Date.now()))
    if (choice === 'star') window.electronAPI?.system?.openExternal?.(REPO_URL)
  }

  return (
    <Fade in={open} timeout={DURATION_MS.normal} mountOnEnter unmountOnExit>
      <Box
        role="complementary"
        aria-label={tr('喜欢 Flota 吗？')}
        sx={[
          (theme) => glassSx(theme, 'popover'),
          { position: 'fixed', right: 20, bottom: 20, width: 320, p: 2, borderRadius: '16px', zIndex: 'snackbar' },
        ]}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <StarRounded sx={{ fontSize: 20, color: '#F5B301' }} />
          <Typography sx={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{tr('喜欢 Flota 吗？')}</Typography>
          <PanelIconButton title={tr('关闭')} onClick={() => answer('close')}><CloseRounded /></PanelIconButton>
        </Box>
        <Typography sx={{ mt: 0.75, fontSize: 13, lineHeight: 1.6, color: 'text.secondary' }}>
          {tr('Flota 是开源项目。如果它帮到了你，点个 Star 能让更多人看到它。')}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
          <Button variant="contained" disableElevation size="small" sx={{ flex: 1 }} onClick={() => answer('star')}>
            {tr('去 GitHub 点 Star')}
          </Button>
          <Button size="small" color="inherit" sx={{ color: 'text.secondary' }} onClick={() => answer('later')}>
            {tr('以后再说')}
          </Button>
        </Box>
      </Box>
    </Fade>
  )
}
