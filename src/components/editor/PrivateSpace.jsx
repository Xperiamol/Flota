import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Typography, Stack, ListItemButton } from '@mui/material'
import { useStore } from '../../store/useStore'
import { openVaultFile, sealNote, openLocalSpace, saveLocalSpace, generateRecoveryCode, hasSpaceRecovery, enableSpaceRecovery, resetSpacePassword, spaceKey as storageKey } from '../../utils/noteVault.mjs'

const read = () => localStorage.getItem(storageKey) || ''

// Decrypted notes stay inside this dialog. Never put them in the searchable note store.
export default function PrivateSpace({ close }) {
  const [sealed, setSealed] = useState(read)
  const [key, setKey] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [notes, setNotes] = useState(null)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [incoming, setIncoming] = useState(null)
  const [fileKey, setFileKey] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [resetting, setResetting] = useState(false)
  const [notice, setNotice] = useState('')
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    const hide = () => { live.current = false; close() }
    const onVisibility = () => { if (document.hidden) hide() }
    const onBlur = () => { if (notes) hide() }
    let timer
    const reset = () => { clearTimeout(timer); timer = setTimeout(hide, 120000) }
    reset()
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', reset)
    window.addEventListener('pointerdown', reset)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      live.current = false
      clearTimeout(timer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', reset)
      window.removeEventListener('pointerdown', reset)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [notes])
  async function run(action) {
    setError('')
    setBusy(true)
    try { await action() }
    catch (e) {
      setError(e.name === 'QuotaExceededError' ? '本机存储空间不足，原数据已保留' : '请检查密码和文件，或重新打开隐私空间')
    } finally { setBusy(false) }
  }
  function commit(encrypted) {
    if (!live.current || read() !== sealed) throw Error()
    localStorage.setItem(storageKey, encrypted)
    setSealed(encrypted)
  }
  async function persist(next, dataKey) {
    const resolved = dataKey ?? (sealed ? (await openLocalSpace(sealed, key)).dataKey : key)
    commit(await saveLocalSpace(sealed, next, resolved))
    setNotes(next)
    setDraft(null)
  }
  async function unlock() {
    const { notes: current, dataKey } = sealed ? await openLocalSpace(sealed, key) : { notes: [], dataKey: key }
    if (!live.current) return
    if (incoming) {
      const imported = await openVaultFile(await incoming.text(), fileKey)
      const merged = [...current]
      for (const n of imported) {
        const old = current.find(item => item.id === n.id)
        if (!old) merged.push(n)
        else if (old.title !== n.title || old.content !== n.content || JSON.stringify(old.tags) !== JSON.stringify(n.tags))
          merged.push({ ...n, id: crypto.randomUUID() })
      }
      await persist(merged, dataKey)
      setIncoming(null)
      setFileKey('')
    } else if (sealed) setNotes(current)
    else await persist([])
    setConfirmation('')
  }
  async function moveOut() {
    const saved = await useStore.getState().createNote({
      title: draft.title, content: draft.content, tags: draft.tags, selectAfterCreate: false,
    })
    if (!saved?.success || !saved.data?.id || saved.data.content !== draft.content) throw Error()
    await persist(notes.filter(n => n.id !== draft.id))
  }
  async function download() {
    // Export the portable format, never the local password/recovery envelope.
    const portable = await sealNote(notes, key)
    if (!live.current || read() !== sealed) throw Error()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([portable], {type:'application/octet-stream'}))
    a.download = 'Flota.flota-vault'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  async function reset() {
    commit(await resetSpacePassword(sealed, recoveryCode, key))
    setRecoveryCode(''); setKey(''); setConfirmation(''); setResetting(false)
    setNotice('密码已重设，请用新密码解锁。')
  }
  return <Dialog open fullWidth maxWidth="sm" onClose={busy ? undefined : close} PaperProps={{sx:{borderRadius:5}}}>
    <DialogTitle>{draft ? '私密笔记' : '隐私空间'}</DialogTitle>
    <DialogContent>
      <Stack spacing={2} sx={{pt:1}}>
        {notice && <Typography variant="body2">{notice}</Typography>}
        {resetting ? <>
          <TextField autoFocus disabled={busy} type="password" autoComplete="off" label="恢复码" value={recoveryCode} onChange={e => setRecoveryCode(e.target.value)} />
          <TextField disabled={busy} type="password" label="新密码（至少 10 位）" value={key} onChange={e => setKey(e.target.value)} />
          <TextField disabled={busy} type="password" label="确认新密码" value={confirmation} onChange={e => setConfirmation(e.target.value)} />
        </> : recoveryCode && notes ? <>
          <Typography>请把恢复码保存在安全处。它能重设本机隐私空间密码，不会上传，保存后无法再次查看。</Typography>
          <Typography component="code" sx={{ overflowWrap: 'anywhere', userSelect: 'text' }}>{recoveryCode}</Typography>
        </> : !notes ? <>
          <Typography variant="body2" color="text.secondary">{sealed ? '输入本机密码，或选择手机导出的加密文件一并导入。' : '创建本机隐私空间。创建后可选择启用恢复码。'}</Typography>
          <TextField autoFocus disabled={busy} type="password" label="本机密码" value={key} onChange={e => setKey(e.target.value)} />
          {!sealed && <TextField disabled={busy} type="password" label="确认密码（至少 10 位）" value={confirmation} onChange={e => setConfirmation(e.target.value)} />}
          <Button component="label" disabled={busy}>{incoming?.name || '选择加密文件（可选）'}
            <input hidden type="file" accept=".flota-vault" onChange={e => setIncoming(e.target.files[0])} />
          </Button>
          {incoming && <TextField disabled={busy} type="password" label="文件密码" value={fileKey} onChange={e => setFileKey(e.target.value)} />}
        </> : draft ? <>
          <TextField label="标题" disabled={busy} value={draft.title} onChange={e => setDraft({...draft,title:e.target.value})} />
          <TextField label="正文" disabled={busy} multiline minRows={6} maxRows={14} value={draft.content} onChange={e => setDraft({...draft,content:e.target.value})}/>
        </> : <>
          <Typography variant="body2" color="text.secondary">仅保存在本机。导出后在安卓「设置 → 隐私空间」使用本机密码导入。离开窗口会锁定。</Typography>
          {notes.map(n => <ListItemButton key={n.id} onClick={() => setDraft(n)} sx={{borderRadius:2}}>
            <Typography noWrap>{n.title || n.content || '无标题'}</Typography>
          </ListItemButton>)}
        </>}
        {error && <Typography color="error">{error}</Typography>}
      </Stack>
    </DialogContent>
    <DialogActions>
      <Button onClick={close} disabled={busy}>关闭</Button>
      {resetting ? <>
        <Button disabled={busy} onClick={() => { setResetting(false); setRecoveryCode(''); setKey(''); setConfirmation(''); setError('') }}>取消</Button>
        <Button disabled={busy || !recoveryCode.trim() || key.length < 10 || key !== confirmation} onClick={() => run(reset)}>重设密码</Button>
      </> : recoveryCode && notes ? <>
        <Button disabled={busy} onClick={() => { setRecoveryCode(''); setError('') }}>取消</Button>
        <Button disabled={busy} onClick={() => run(async () => {
          commit(await enableSpaceRecovery(sealed, key, recoveryCode))
          setRecoveryCode(''); setNotice('恢复码已启用，请妥善保管。')
        })}>已保存，启用恢复码</Button>
      </> : !notes ? <>
        {hasSpaceRecovery(sealed) && <Button disabled={busy} onClick={() => {
          setResetting(true); setKey(''); setConfirmation(''); setError(''); setNotice('')
        }}>用恢复码重设</Button>}
        <Button disabled={busy || key.length < 10 || (!sealed && confirmation !== key) || (incoming && !fileKey)}
          onClick={() => run(unlock)}>{incoming ? '解锁并导入' : sealed ? '解锁' : '创建'}</Button>
      </> :
        draft ? <>{notes.some(n => n.id === draft.id) && <Button disabled={busy} onClick={() => run(moveOut)}>移回普通笔记</Button>}
          <Button disabled={busy} onClick={() => setDraft(null)}>取消</Button>
          <Button disabled={busy || !(draft.title.trim() || draft.content.trim())} onClick={() => run(() =>
            persist([{...draft,updatedAt:Date.now()}, ...notes.filter(n => n.id !== draft.id)]))}>保存</Button></> :
          <><Button disabled={busy} onClick={() => run(download)}>导出加密文件</Button>
            <Button disabled={busy} onClick={() => { setNotice(''); setError(''); setRecoveryCode(generateRecoveryCode()) }}>{hasSpaceRecovery(sealed) ? '更换恢复码' : '启用恢复码'}</Button>
            <Button onClick={() => setDraft({id:crypto.randomUUID(),title:'',content:'',tags:[],createdAt:Date.now()})}>新建笔记</Button></>}
    </DialogActions>
  </Dialog>
}
