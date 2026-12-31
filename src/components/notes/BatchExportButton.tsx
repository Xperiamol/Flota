import { tr } from '../../utils/tr.ts'
import { useState } from 'react'
import { Alert, Button, Snackbar } from '@mui/material'
import { FileDownload } from '../common/AppIcons'
import { fetchNoteById } from '../../api/noteAPI'

interface BatchExportButtonProps {
  ids: Array<number | string>
  sx?: any
}

export default function BatchExportButton({ ids, sx }: BatchExportButtonProps) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const run = async () => {
    if (busy || !ids.length) return
    setBusy(true)
    try {
      await window.__saveBeforeClose?.()
      const documents = []
      for (const id of ids) {
        const result = await fetchNoteById(id)
        const note = result?.data || result
        if (!note?.id) throw new Error(tr('读取笔记失败，请重试'))
        documents.push(note)
      }
      const result = await window.electronAPI.notes.exportDocument({
        format: 'batch', title: tr('笔记导出-{0}篇', documents.length), documents,
      })
      if (result?.canceled) return
      if (!result?.success) throw new Error(result?.error || tr('导出失败'))
      setNotice({ severity: 'success', message: tr('已导出 {0} 篇笔记到 {1}', documents.length, result.filePath) })
    } catch (error) {
      setNotice({ severity: 'error', message: error.message })
    } finally { setBusy(false) }
  }
  return <>
    <Button size="small" startIcon={<FileDownload />} disabled={busy || !ids.length} onClick={run} sx={sx}>
      {busy ? tr('导出中…') : tr('导出 ZIP')}
    </Button>
    <Snackbar open={Boolean(notice)} autoHideDuration={6000} onClose={() => setNotice(null)}>
      <Alert severity={notice?.severity || 'success'} onClose={() => setNotice(null)}>{notice?.message}</Alert>
    </Snackbar>
  </>
}
