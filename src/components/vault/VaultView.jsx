// 密码箱页面：左侧列表 + 右侧编辑器，和笔记页同一套行、编辑器与格式栏。
// 明文只来自 vaultSession，绝不能写进笔记 store。
import { tr } from '../../utils/tr.mjs'
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, InputBase, Link, List, Stack, TextField, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { Add as AddIcon, ContentCopy as CopyIcon, DeleteOutline as DeleteIcon, DriveFileMoveOutlined as MoveOutIcon, FileDownloadOutlined as ExportIcon, FileUploadOutlined as ImportIcon, KeyOutlined as KeyIcon, LockOutlined as LockIcon, MoreVert as MoreIcon, Search as SearchIcon } from '../common/AppIcons'
import PanelIconButton from '../common/PanelIconButton'
import AppContextMenu from '../common/AppContextMenu'
import NoteRow from '../notes/NoteRow'
import MarkdownToolbar from '../editor/MarkdownToolbar'
import { vaultSession, useVault } from '../../store/vaultSession'
import { useStore } from '../../store/useStore'
import { generateRecoveryCode } from '../../utils/noteVault.mjs'
import { isEmptyEntry } from '../../utils/vaultSession.mjs'
import { stripMarkdownToPreviewText } from '../../utils/markdownTextUtils'
import { formatRelativeNoteTime } from '../../utils/noteDateUtils'
import { confirmAction, notifyError, notifySuccess } from '../../utils/notify'
import { dateLocale } from '../../utils/dateLocale'

const WYSIWYGEditor = lazy(() => import('../editor/WYSIWYGEditor'))

const BORROWED = 20
const plainStart = entry => stripMarkdownToPreviewText(entry.content.slice(0, 300))
const displayTitle = entry => entry.title.trim() || plainStart(entry).slice(0, BORROWED) || tr('无标题')
// 标题借用了正文开头时，摘要从后面接着显示
const rowPreview = entry => plainStart(entry).slice(entry.title.trim() ? 0 : BORROWED).trim().slice(0, 100) || null
const report = error => notifyError(error.message || tr('操作没有完成'))

export default function VaultView() {
  const { status } = useVault()
  return status === 'unlocked' ? <VaultWorkspace /> : <VaultLockScreen />
}

const PasswordField = props => <TextField type="password" size="small" fullWidth autoComplete="off" {...props} />

function VaultLockScreen() {
  const [mode, setMode] = useState(() => (vaultSession.exists() ? 'unlock' : 'create'))
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const needsConfirm = mode !== 'unlock'
  const mismatch = needsConfirm && confirmation && confirmation !== password
  const ready = mode === 'unlock'
    ? password
    : password.length >= 10 && confirmation === password && (mode !== 'reset' || code.trim())

  const switchMode = next => { setMode(next); setPassword(''); setConfirmation(''); setCode(''); setError('') }

  async function submit(event) {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      if (mode === 'create') await vaultSession.create(password)
      else if (mode === 'reset') {
        await vaultSession.resetPassword(code, password)
        switchMode('unlock')
        notifySuccess(tr('密码已重设，请用新密码解锁'))
      } else await vaultSession.unlock(password)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }

  return (
    <Box sx={{ height: '100%', overflow: 'auto', display: 'flex', p: 3 }}>
      <Stack component="form" onSubmit={submit} spacing={1.5} sx={{ m: 'auto', width: '100%', maxWidth: 320, alignItems: 'center' }}>
        <Box sx={theme => ({ width: 56, height: 56, borderRadius: '50%', display: 'grid', placeItems: 'center', color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.1) })}>
          <LockIcon />
        </Box>
        <Typography variant="h6">{mode === 'create' ? tr('创建密码箱') : mode === 'reset' ? tr('用恢复码重设') : tr('密码箱已锁定')}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
          {mode === 'create' ? tr('内容加密后只存在这台电脑，不同步，AI 和搜索也读不到。忘记密码将无法找回。') : mode === 'reset' ? tr('输入当初保存的恢复码和一个新密码。') : tr('内容加密后只存在这台电脑。')}
        </Typography>
        {mode === 'reset' && <TextField size="small" fullWidth autoFocus label={tr('恢复码')} autoComplete="off" disabled={busy} value={code} onChange={e => setCode(e.target.value)} />}
        <PasswordField key={mode} autoFocus={mode !== 'reset'} disabled={busy} label={mode === 'unlock' ? tr('密码') : tr('新密码（至少 10 位）')} value={password} onChange={e => { setPassword(e.target.value); setError('') }} />
        {needsConfirm && <PasswordField disabled={busy} label={tr('确认密码')} value={confirmation} error={Boolean(mismatch)} helperText={mismatch ? tr('两次输入不一致') : undefined} onChange={e => setConfirmation(e.target.value)} />}
        {error && <Typography variant="body2" color="error" role="alert">{error}</Typography>}
        <Button type="submit" variant="contained" fullWidth disabled={busy || !ready}>
          {busy ? tr('请稍候…') : mode === 'create' ? tr('创建') : mode === 'reset' ? tr('重设密码') : tr('解锁')}
        </Button>
        {mode === 'unlock' && vaultSession.hasRecovery() && <Link component="button" type="button" variant="body2" onClick={() => switchMode('reset')}>{tr('忘记密码？用恢复码重设')}</Link>}
        {mode === 'reset' && <Link component="button" type="button" variant="body2" onClick={() => switchMode('unlock')}>{tr('返回解锁')}</Link>}
      </Stack>
    </Box>
  )
}

function VaultWorkspace() {
  const { notes, save, error } = useVault()
  const [selectedId, setSelectedId] = useState(() => notes[0]?.id ?? null)
  const [query, setQuery] = useState('')
  const [headerMenu, setHeaderMenu] = useState(null)
  const [rowMenu, setRowMenu] = useState(null)
  const [recoveryCode, setRecoveryCode] = useState('')
  const [incoming, setIncoming] = useState(null)
  const fileInput = useRef(null)
  const selected = notes.find(n => n.id === selectedId) || null

  useEffect(() => { vaultSession.touch() }, [])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = needle ? notes.filter(n => `${n.title}\n${n.content}`.toLowerCase().includes(needle)) : notes
    return [...list].sort((a, b) => b.createdAt - a.createdAt)
  }, [notes, query])

  // 离开一条什么都没写的新条目时顺手删掉。要等编辑器卸载、交出还在防抖里的正文之后再判断，
  // 否则打完字立刻点别处，会被当成空条目整条删掉
  const previousId = useRef(selectedId)
  useEffect(() => {
    const left = previousId.current
    previousId.current = selectedId
    if (!left || left === selectedId) return
    const entry = vaultSession.getState().notes.find(n => n.id === left)
    if (entry && isEmptyEntry(entry)) vaultSession.remove(left).catch(report)
  }, [selectedId])
  const select = id => setSelectedId(id)
  const create = () => {
    setQuery('')
    if (selected && isEmptyEntry(selected)) return
    select(vaultSession.add())
  }
  const remove = async entry => {
    if (!isEmptyEntry(entry)) {
      const ok = await confirmAction({ title: tr('删除私密笔记'), message: tr('删除「{0}」？删除后无法找回。', displayTitle(entry)), confirmText: tr('删除'), danger: true })
      if (!ok) return
    }
    await vaultSession.remove(entry.id).catch(report)
  }
  const moveOut = async entry => {
    const ok = await confirmAction({ title: tr('移回普通笔记'), message: tr('「{0}」会以明文保存到笔记，之后搜索、AI 和同步都能读到。', displayTitle(entry)), confirmText: tr('移回') })
    if (!ok) return
    try {
      // 取最新内容：确认框打开期间编辑器可能刚交上最后几个字
      const current = vaultSession.getState().notes.find(n => n.id === entry.id)
      if (!current) return
      const saved = await useStore.getState().createNote({ title: current.title, content: current.content, tags: current.tags, selectAfterCreate: false })
      if (!saved?.success || !saved.data?.id || saved.data.content !== current.content) throw Error(tr('没有保存到笔记，原内容仍在密码箱'))
      await vaultSession.remove(entry.id)
      notifySuccess(tr('已移回笔记'))
    } catch (e) { report(e) }
  }
  const exportFile = async () => {
    try {
      const data = await vaultSession.exportFile()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
      link.download = 'Flota.flota-vault'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } catch (e) { report(e) }
  }

  const rowHandlers = useRef(null)
  rowHandlers.current = { select, setRowMenu }
  const rowActions = useMemo(() => ({
    onClick: (_event, row) => rowHandlers.current.select(row.id),
    onContextMenu: (event, row) => {
      event.preventDefault()
      rowHandlers.current.setRowMenu({ anchor: { x: event.clientX, y: event.clientY }, id: row.id })
    },
    onMenuClick: (event, row) => {
      event.stopPropagation()
      rowHandlers.current.setRowMenu({ anchor: { el: event.currentTarget }, id: row.id })
    },
  }), [])
  const menuEntry = rowMenu && notes.find(n => n.id === rowMenu.id)

  return (
    <Box sx={{ height: '100%', display: 'flex', minWidth: 0 }} onKeyDownCapture={() => vaultSession.touch()} onPointerDownCapture={() => vaultSession.touch()}>
      <Box sx={{ width: { xs: 200, md: 280 }, flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0, borderRight: 1, borderColor: 'divider' }}>
        <Stack direction="row" spacing={0.5} sx={{ p: 1, alignItems: 'center' }}>
          <TextField
            size="small" fullWidth value={query} placeholder={tr('搜索')} onChange={e => setQuery(e.target.value)}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon color="action" fontSize="small" /></InputAdornment> } }}
            sx={theme => ({ '& .MuiOutlinedInput-root': { height: 32, borderRadius: 1, fontSize: '0.8125rem', bgcolor: alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.09 : 0.06), '& fieldset': { borderColor: 'transparent' }, '&:hover fieldset': { borderColor: 'transparent' } } })}
          />
          <PanelIconButton title={tr('新建私密笔记')} onClick={create}><AddIcon /></PanelIconButton>
          <PanelIconButton title={tr('锁定')} onClick={() => vaultSession.lock()}><LockIcon /></PanelIconButton>
          <PanelIconButton title={tr('更多')} onClick={e => setHeaderMenu({ el: e.currentTarget })}><MoreIcon /></PanelIconButton>
        </Stack>
        <List dense sx={{ flex: 1, overflow: 'auto', px: '10px', pt: 0 }}>
          {visible.map(entry => (
            <NoteRow
              key={entry.id}
              note={entry}
              title={displayTitle(entry)}
              preview={rowPreview(entry)}
              timeLabel={formatRelativeNoteTime(new Date(entry.updatedAt).toISOString(), { locale: dateLocale, unknownText: '' })}
              selected={entry.id === selectedId}
              isCurrent={entry.id === selectedId}
              menuOpen={rowMenu?.id === entry.id}
              actions={rowActions}
            />
          ))}
          {!visible.length && <Typography variant="body2" color="text.secondary" sx={{ p: 2, textAlign: 'center' }}>{query ? tr('没有匹配的内容') : tr('还没有私密笔记')}</Typography>}
        </List>
      </Box>
      {selected
        ? <VaultEntryEditor key={selected.id} entry={selected} saveState={save} saveError={error} />
        : <Box sx={{ flex: 1, display: 'grid', placeItems: 'center' }}><Button startIcon={<AddIcon />} onClick={create}>{tr('新建私密笔记')}</Button></Box>}

      <input ref={fileInput} hidden type="file" accept=".flota-vault" onChange={async e => {
        const file = e.target.files[0]
        e.target.value = ''
        if (file) setIncoming({ name: file.name, text: await file.text() })
      }} />
      <AppContextMenu anchor={headerMenu} onClose={() => setHeaderMenu(null)} items={[
        { key: 'import', label: tr('导入加密文件'), icon: <ImportIcon fontSize="small" />, onClick: () => fileInput.current?.click() },
        { key: 'export', label: tr('导出加密文件（给手机用）'), icon: <ExportIcon fontSize="small" />, onClick: exportFile },
        { key: 'recovery', label: vaultSession.hasRecovery() ? tr('更换恢复码') : tr('启用恢复码'), icon: <KeyIcon fontSize="small" />, onClick: () => setRecoveryCode(generateRecoveryCode()) },
      ]} />
      <AppContextMenu anchor={rowMenu?.anchor} onClose={() => setRowMenu(null)} items={menuEntry ? [
        { key: 'out', label: tr('移回普通笔记'), icon: <MoveOutIcon fontSize="small" />, disabled: isEmptyEntry(menuEntry), onClick: () => moveOut(menuEntry) },
        { key: 'delete', label: tr('删除'), icon: <DeleteIcon fontSize="small" />, danger: true, onClick: () => remove(menuEntry) },
      ] : []} />
      {recoveryCode && <RecoveryDialog code={recoveryCode} onClose={() => setRecoveryCode('')} />}
      {incoming && <ImportDialog file={incoming} onClose={() => setIncoming(null)} />}
    </Box>
  )
}

function VaultEntryEditor({ entry, saveState, saveError }) {
  const [editor, setEditor] = useState(null)
  const [blockSelect, setBlockSelect] = useState(false)
  const editorRef = useRef(null)
  const insert = (before, after = '') => editor?.chain().focus().insertContent(before + after).run()
  return (
    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <MarkdownToolbar
        privateContent
        onInsert={insert}
        editor={editor}
        editorMode="wysiwyg"
        viewMode={null}
        onViewModeChange={null}
        blockSelectActive={blockSelect}
        onToggleBlockSelect={() => editorRef.current?.toggleBlockSelect?.()}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2.5, pt: 1 }}>
        <InputBase
          fullWidth autoFocus={isEmptyEntry(entry)} placeholder={tr('标题')} value={entry.title}
          onChange={e => vaultSession.update(entry.id, { title: e.target.value })}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); editorRef.current?.focus() } }}
          inputProps={{ 'aria-label': tr('标题'), spellCheck: false }}
          sx={{ fontSize: '1.25rem', fontWeight: 600 }}
        />
        <Typography variant="caption" color={saveState === 'error' ? 'error' : 'text.disabled'} sx={{ whiteSpace: 'nowrap' }} role="status">
          {saveState === 'error' ? saveError : saveState === 'saving' || saveState === 'pending' ? tr('保存中…') : saveState === 'saved' ? tr('已加密保存') : ''}
        </Typography>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Suspense fallback={null}>
          <WYSIWYGEditor
            ref={editorRef}
            privateContent
            content={entry.content}
            onEditorReady={setEditor}
            onBlockSelectModeChange={setBlockSelect}
            onChange={content => vaultSession.update(entry.id, { content })}
            placeholder={tr('开始输入…')}
          />
        </Suspense>
      </Box>
    </Box>
  )
}

function RecoveryDialog({ code, onClose }) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{tr('恢复码')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2">{tr('忘记密码时用它重设。请抄下来或存进密码管理器，关闭后无法再次查看；更换后旧恢复码失效。')}</Typography>
        <Stack direction="row" spacing={1} sx={{ mt: 2, alignItems: 'center' }}>
          <Typography component="code" sx={{ flex: 1, overflowWrap: 'anywhere', userSelect: 'text' }}>{code}</Typography>
          <PanelIconButton title={tr('复制')} onClick={() => navigator.clipboard.writeText(code).then(() => notifySuccess(tr('已复制')), report)}><CopyIcon /></PanelIconButton>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{tr('取消')}</Button>
        <Button variant="contained" disabled={busy} onClick={async () => {
          setBusy(true)
          try {
            await vaultSession.enableRecovery(code)
            notifySuccess(tr('恢复码已启用'))
            onClose()
          } catch (e) { report(e); setBusy(false) }
        }}>{tr('我已保存，启用')}</Button>
      </DialogActions>
    </Dialog>
  )
}

function ImportDialog({ file, onClose }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <Box component="form" onSubmit={async e => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
          const added = await vaultSession.importFile(file.text, password)
          notifySuccess(added ? tr('已导入 {0} 条', added) : tr('没有新内容'))
          onClose()
        } catch (failure) { setError(failure.message); setBusy(false) }
      }}>
        <DialogTitle>{tr('导入 {0}', file.name)}</DialogTitle>
        <DialogContent>
          <PasswordField autoFocus margin="dense" label={tr('导出这个文件时用的密码')} value={password} disabled={busy} error={Boolean(error)} helperText={error || undefined} onChange={e => setPassword(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>{tr('取消')}</Button>
          <Button type="submit" variant="contained" disabled={busy || !password}>{tr('导入')}</Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}
