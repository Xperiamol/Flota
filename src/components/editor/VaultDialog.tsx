import { tr } from '../../utils/tr.ts'
import type { Note } from '../../types/models'
import { useEffect, useState } from 'react'
import { Box, Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Typography } from '@mui/material'
import MarkdownPreview from './MarkdownPreview'
import { openNote, sealNote, vaultPrefix } from '../../utils/noteVault.ts'
import { vaultSession } from '../../store/vaultSession'
import { useStore } from '../../store/useStore'

/** 单篇笔记的两个动作：把明文笔记移入密码箱；查看从前上锁的笔记 */
interface VaultDialogProps {
  note: Note
  save: (updates: { title: string; content: string; tags: string }, ...rest: any[]) => any
  close: () => void
}

export default function VaultDialog({ note, save, close }: VaultDialogProps) {
  const locked = note.content.startsWith(vaultPrefix)
  const [password, setPassword] = useState('')
  const [plain, setPlain] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [exists] = useState(() => vaultSession.exists())
  const unlocked = vaultSession.getState().status === 'unlocked'
  const needsPassword = locked ? !plain : exists && !unlocked

  // 只在明文显示出来后限时关闭；输密码时切去别处复制是正常操作
  useEffect(() => {
    if (!plain) return
    const hide = () => { if (document.hidden) close() }
    const timer = setTimeout(close, 120000)
    document.addEventListener('visibilitychange', hide)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', hide) }
  }, [plain])

  async function moveIn() {
    const data = { title: note.title || '', content: note.content, tags: Array.isArray(note.tags) ? note.tags.join(',') : note.tags || '' }
    const wasLocked = vaultSession.getState().status !== 'unlocked'
    if (wasLocked) await vaultSession.unlock(password)
    try {
      const secret = wasLocked ? password : vaultSession.password()
      const content = await sealNote(data, secret)
      if (JSON.stringify(await openNote(content, secret)) !== JSON.stringify(data)) throw Error(tr('加密校验没有通过'))
      vaultSession.add({ ...data, tags: data.tags.split(',').filter(Boolean) })
      await vaultSession.flush()
      try { await save({ title: tr('已上锁'), content, tags: '' }, true) }
      catch { throw Error(tr('密码箱里已经有一份，但原笔记没有移走（可能刚被改过），请核对两处')) }
    } finally {
      if (wasLocked) await vaultSession.lock()
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || (needsPassword && !password)) return
    setBusy(true)
    setError('')
    try {
      if (plain) await save(plain)
      else if (locked) {
        try { setPlain(await openNote(note.content, password)) }
        catch { throw Error(tr('密码错误或密文不完整')) }
        setPassword('')
        return
      } else await moveIn()
      close()
    } catch (e) { setError(e.message || (plain ? tr('未能保存，请检查笔记是否已变化') : tr('操作没有完成'))) }
    finally { setBusy(false) }
  }

  if (!locked && !exists) {
    return <Dialog open onClose={close} fullWidth maxWidth="xs">
      <DialogTitle>{tr('移入密码箱')}</DialogTitle>
      <DialogContent><Typography variant="body2">{tr('还没有密码箱。先创建一个，再回到这篇笔记移入。')}</Typography></DialogContent>
      <DialogActions>
        <Button onClick={close}>{tr('取消')}</Button>
        <Button variant="contained" onClick={() => { close(); useStore.getState().setCurrentView('vault') }}>{tr('去创建')}</Button>
      </DialogActions>
    </Dialog>
  }

  return <Dialog open onClose={busy ? undefined : close} fullWidth maxWidth={plain ? 'md' : 'xs'}>
    <Box component="form" onSubmit={submit}>
      <DialogTitle>{plain ? plain.title || tr('临时查看') : locked ? tr('解锁查看') : tr('移入密码箱')}</DialogTitle>
      <DialogContent>
        {plain ? <MarkdownPreview content={plain.content} sx={{ maxHeight: '55vh', overflow: 'auto' }} /> : <>
          <Typography variant="body2" color="text.secondary">
            {locked ? tr('只是临时查看，两分钟后自动关闭。') : tr('笔记会加密存进这台电脑的密码箱，原笔记变成密文进回收站。附件和已有备份仍在原处。')}
          </Typography>
          {needsPassword && <TextField disabled={busy} autoFocus type="password" size="small" label={tr('密码箱密码')} autoComplete="off" value={password} onChange={e => { setPassword(e.target.value); setError('') }} fullWidth margin="normal" />}
        </>}
        {error && <Typography variant="body2" color="error" role="alert" sx={{ mt: 1 }}>{error}</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>{plain ? tr('关闭') : tr('取消')}</Button>
        <Button type="submit" variant={plain ? 'text' : 'contained'} disabled={busy || (needsPassword && !password)}>
          {busy ? tr('请稍候…') : plain ? tr('取消上锁并保存明文') : locked ? tr('查看') : tr('移入')}
        </Button>
      </DialogActions>
    </Box>
  </Dialog>
}
