import { useEffect, useState, useRef } from 'react'
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Typography } from '@mui/material'
import { openNote, sealNote, vaultPrefix, openLocalSpace, saveLocalSpace, spaceKey } from '../../utils/noteVault.mjs'

export default function VaultDialog({ note, save, close }) {
  const locked = note.content.startsWith(vaultPrefix)
  const [password, setPassword] = useState('')
  const [plain, setPlain] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    const hide = () => { live.current = false; close() }
    window.addEventListener('blur', hide)
    const timer = setTimeout(hide, 120000)
    return () => { live.current = false; clearTimeout(timer); window.removeEventListener('blur', hide) }
  }, [])
  async function apply() {
    setBusy(true)
    setError('')
    try {
      if (plain) await save(plain)
      else if (locked) {
        const value = await openNote(note.content, password)
        if (live.current) { setPlain(value); setPassword('') }
        return
      } else {
        const data = { title: note.title || '', content: note.content, tags: Array.isArray(note.tags) ? note.tags.join(',') : note.tags || '' }
        const content = await sealNote(data, password)
        if (JSON.stringify(await openNote(content, password)) !== JSON.stringify(data)) throw Error()
        const original = localStorage.getItem(spaceKey)
        if (!original) throw Error("请先在隐私空间设置密码")
        const { notes: entries, dataKey } = await openLocalSpace(original, password)
        const now = Date.now()
        const entry = { ...data, tags: data.tags.split(',').filter(Boolean), id: crypto.randomUUID(), createdAt: now, updatedAt: now }
        const sealed = await saveLocalSpace(original, [entry, ...entries], dataKey)
        if (!live.current || localStorage.getItem(spaceKey) !== original) throw Error()
        localStorage.setItem(spaceKey, sealed)
        if (live.current) await save({ title: '已上锁', content, tags: '' }, true)
      }
      close()
    } catch { setError(!locked ? '移入未完成，请确认已设置隐私空间密码，并核对两处笔记' : !plain ? '密码错误或密文不完整' : '未能保存，请检查笔记是否已变化') }
    finally { setBusy(false) }
  }
  return <Dialog open onClose={busy ? undefined : close} fullWidth maxWidth="sm">
    <DialogTitle>{plain ? plain.title || '临时查看' : locked ? '解锁查看' : '移入密码箱'}</DialogTitle>
    <DialogContent>
      {plain ? <Typography sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{plain.content}</Typography> : <>
        <Typography variant="body2">{locked ? '临时查看将在离开窗口或两分钟后关闭。' : '请输入已设置的隐私空间密码。原笔记加密后进入回收站，删除状态会同步。附件和已存在的备份仍在原处。'}</Typography>
        <TextField disabled={busy} autoFocus type="password" label="密码" value={password} onChange={e=>setPassword(e.target.value)} fullWidth margin="normal" />
      </>}
      {error && <Typography color="error">{error}</Typography>}
    </DialogContent>
    <DialogActions><Button onClick={close} disabled={busy}>关闭</Button>
      <Button disabled={busy || (!plain && !password)} onClick={apply}>
        {plain ? '移除密码并保存明文' : locked ? '临时查看' : '确认移入'}
      </Button></DialogActions>
  </Dialog>
}
