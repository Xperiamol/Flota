import { tr, locale } from '../../utils/tr.ts'
import { useCallback, useEffect, useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem, ListItemText, Tab, Tabs,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography
} from '@mui/material'
import { confirmAction, notifyError, notifySuccess } from '../../utils/notify'

export const formatTime = (value: any) => {
  if (!value) return ''
  const date = new Date(typeof value === 'number' ? value : String(value).replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(locale())
}

const formatCell = (value) => {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

interface DataDialogProps {
  instance: any
  open: boolean
  onClose: () => void
}

export function DataDialog({ instance, open, onClose }: DataDialogProps) {
  const [collections, setCollections] = useState<any[]>([])
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (!open || !instance) return
    window.electronAPI.widgets.dataOverview(instance.id).then((result) => {
      setCollections(result?.success ? result.data : [])
      setActive(0)
    })
  }, [open, instance])
  if (!instance) return null
  const current = collections[active]
  const columns = current ? [...new Set<string>(current.records.flatMap((record) => Object.keys(record).filter((key) => !key.startsWith('_'))))] : []
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="lg">
      <DialogTitle>{tr('「{0}」的数据', instance.name)}</DialogTitle>
      <DialogContent>
        {!collections.length ? (
          <Typography color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>{tr('还没有数据')}</Typography>
        ) : (
          <>
            <Tabs value={active} onChange={(_, value) => setActive(value)} sx={{ mb: 1 }}>
              {collections.map((item) => <Tab key={item.collection} label={tr('{0}（{1}）', item.collection, item.count)} />)}
            </Tabs>
            <TableContainer sx={{ maxHeight: 460 }}>
              <Table size="small" stickyHeader>
                <TableHead><TableRow>{columns.map((column) => <TableCell key={column}>{column}</TableCell>)}<TableCell>{tr('更新时间')}</TableCell></TableRow></TableHead>
                <TableBody>
                  {current.records.map((record) => (
                    <TableRow key={record._id}>
                      {columns.map((column) => (
                        <TableCell key={column} sx={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formatCell(record[column])}</TableCell>
                      ))}
                      <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>{formatTime(record._updatedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>{tr('关闭')}</Button></DialogActions>
    </Dialog>
  )
}

interface VersionsDialogProps {
  widget: any
  open: boolean
  onClose: () => void
}

export function VersionsDialog({ widget, open, onClose }: VersionsDialogProps) {
  const [versions, setVersions] = useState<any[]>([])
  const load = useCallback(() => {
    window.electronAPI.widgets.versions(widget.id).then((result) => setVersions(result?.success ? result.data : []))
  }, [widget.id])
  useEffect(() => { if (open) load() }, [open, load])
  const rollback = async (version) => {
    const ok = await confirmAction({ title: tr('回滚组件'), message: tr('把「{0}」恢复到版本 {1}？所有实例都会用这个版本，数据不变。', widget.name, version), confirmText: tr('回滚') })
    if (!ok) return
    const result = await window.electronAPI.widgets.rollback(widget.id, version)
    if (!result?.success) return notifyError(result?.error || tr('回滚失败'))
    notifySuccess(tr('已回滚到版本 {0}', version))
    load()
  }
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{tr('历史版本')}</DialogTitle>
      <DialogContent>
        <List dense>
          {versions.map((item, index) => (
            <ListItem key={item.version} secondaryAction={index === 0
              ? <Typography variant="caption" color="primary">{tr('当前')}</Typography>
              : <Button size="small" onClick={() => rollback(item.version)}>{tr('回滚')}</Button>}>
              <ListItemText primary={tr('版本 {0}{1}', item.version, item.note ? ` · ${item.note}` : '')} secondary={formatTime(item.created_at)} />
            </ListItem>
          ))}
        </List>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>{tr('关闭')}</Button></DialogActions>
    </Dialog>
  )
}
