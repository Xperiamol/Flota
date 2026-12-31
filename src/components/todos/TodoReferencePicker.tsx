import { tr } from '../../utils/tr.ts'
import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItemButton, ListItemText, TextField, Typography } from '@mui/material'
import SegmentedControl from '../common/SegmentedControl'
import useTodoReferences from '../../hooks/useTodoReferences'
import { createTodo } from '../../api/todoAPI'
import { referenceLink, tasksForScope } from '../../utils/todoReferences'
import type { Note } from '../../types/models'

interface TodoReferencePickerProps {
  open: boolean
  onClose: () => void
  onSelect: (...args: any[]) => unknown
  sourceNote?: Note | null
  initialText?: string
  initialKind?: string
}

export default function TodoReferencePicker({ open, onClose, onSelect, sourceNote, initialText = '', initialKind = 'single' }: TodoReferencePickerProps) {
  const { todos, loading, error: loadError } = useTodoReferences()
  const [kind, setKind] = useState(initialKind)
  const [scope, setScope] = useState(sourceNote ? 'note' : 'all')
  const [tag, setTag] = useState('')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const created = useRef(null)
  useEffect(() => { if (open) { setQuery(initialText); setError(''); created.current = null } }, [open, initialText])
  const finish = async (todo) => {
    if (submitting.current) return
    submitting.current = true; setBusy(true); setError('')
    try {
      if (kind === 'list') { await onSelect({ kind: 'list', reference: listReference, content: listTitle }); onClose(); return }
      if (!todo) {
        if (!created.current) created.current = await createTodo({ content: query.trim(), description: sourceNote ? referenceLink('note', sourceNote) : '' })
        todo = created.current
      }
      await onSelect(todo)
      onClose()
    } catch (e) { setError(e.message || tr('插入失败')) }
    finally { submitting.current = false; setBusy(false) }
  }
  const listReference = scope === 'note' ? `note/${sourceNote?.sync_id || sourceNote?.id}` : scope === 'tag' ? `tag/${tag.trim()}` : 'all'
  const listTitle = scope === 'note' ? tr('{0} · 待办', sourceNote?.title || tr('当前笔记')) : scope === 'tag' ? tr('{0} · 待办', tag.trim()) : tr('全部待办')
  const listTasks = tasksForScope(todos, listReference, sourceNote ? [sourceNote] : [])
  const candidates = todos.filter(todo => todo.content.toLowerCase().includes(query.trim().toLowerCase()))
  return <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
    <DialogTitle>{kind === 'list' ? tr('插入待办清单') : tr('引用待办')}</DialogTitle>
    <DialogContent>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{tr('引用已有任务，或新建一条。勾选与编辑会同步到待办页。')}</Typography>
      <SegmentedControl size="small" ariaLabel={tr('插入方式')} value={kind} onChange={setKind} options={[{ value: 'single', label: tr('单条待办') }, { value: 'list', label: tr('待办清单') }]} sx={{ mb: 2 }} />
      {(error || loadError) && <Alert severity="error" sx={{ mb: 1 }}>{error || loadError}</Alert>}
      {kind === 'list' ? <Box sx={{ minHeight: 280 }}>
        <SegmentedControl size="small" fullWidth ariaLabel={tr('清单范围')} value={scope} onChange={setScope} sx={{ mb: 2 }}
          options={[...(sourceNote ? [{ value: 'note', label: tr('当前笔记') }] : []), { value: 'tag', label: tr('标签') }, { value: 'all', label: tr('全部') }]} />
        {scope === 'tag' && <TextField autoFocus fullWidth size="small" label={tr('标签')} value={tag} onChange={e => setTag(e.target.value)} sx={{ mb: 2 }} />}
        <Typography variant="body2" color="text.secondary">{tr('{0} 条任务；清单会随新增、勾选和编辑自动更新。', listTasks.length)}</Typography>
      </Box> : <>
      <TextField autoFocus fullWidth size="small" label={tr('搜索待办，或输入新任务')} value={query} disabled={busy} onChange={e => setQuery(e.target.value)} />
      <List sx={{ height: 280, overflow: 'auto', mt: 1 }}>
        {candidates.map(todo => <ListItemButton key={todo.sync_id || todo.id} disabled={busy} onClick={() => finish(todo)} sx={{ borderRadius: 2 }}>
          <Checkbox checked={Boolean(todo.is_completed)} tabIndex={-1} disableRipple sx={{ pointerEvents: 'none' }} />
          <ListItemText primary={todo.content} secondary={todo.due_date?.slice(0, 10)} slotProps={{ primary: { noWrap: true } }} />
        </ListItemButton>)}
        {!candidates.length && <Typography color="text.secondary" variant="body2" sx={{ p: 3, textAlign: 'center' }}>{loading ? tr('正在加载…') : tr('没有匹配的待办，可以在下方新建')}</Typography>}
      </List></> }
    </DialogContent>
    <DialogActions sx={{ px: 3, pb: 2 }}><Button disabled={busy} onClick={onClose}>{tr('取消')}</Button><Box sx={{ flex: 1 }} /><Button disabled={busy || (kind === 'list' ? scope === 'tag' && !tag.trim() : !query.trim())} variant="contained" onClick={() => finish(null)}>{kind === 'list' ? tr('插入清单') : tr('新建并插入')}</Button></DialogActions>
  </Dialog>
}
