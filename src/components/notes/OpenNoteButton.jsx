import { tr } from '../../utils/tr.mjs'
import { useEffect, useRef, useState } from 'react'
import { Alert, IconButton, Snackbar, Tooltip } from '@mui/material'
import { FolderOpen } from '../common/AppIcons'
import { createTransitionString, ANIMATIONS } from '../../utils/animationConfig'
import { useStore } from '../../store/useStore'
import { replaceDataImagesInMarkdown } from '../../utils/dataUrlImage'

// 与主进程同一份类型表（设置 → 笔记与文件 可以关掉某些类型）；读取失败时的兜底
const DEFAULT_EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd', 'txt', 'text', 'log', 'excalidraw']
// 直接按文本读入的格式；其余（网页、Office、WPS、PDF 等）交给主进程转换成 Markdown
const PLAIN_EXTENSIONS = new Set(DEFAULT_EXTENSIONS)
const MAX_PLAIN_BYTES = 20 * 1024 * 1024
let enabledExtensions = DEFAULT_EXTENSIONS
export const refreshOpenableExtensions = async () => {
  try {
    const result = await window.electronAPI?.externalFiles?.getFileTypes?.()
    if (result?.success) {
      const { types, enabled } = result.data
      enabledExtensions = types.filter((type) => enabled.includes(type.id)).flatMap((type) => type.extensions)
    }
  } catch {
    // 读取失败时沿用默认列表
  }
  return enabledExtensions
}
const extensionOf = (name) => String(name || '').split('.').pop().toLowerCase()
const supported = (file) => enabledExtensions.includes(extensionOf(file.name))

export default function OpenNoteButton() {
  const inputRef = useRef(null)
  const [accept, setAccept] = useState(DEFAULT_EXTENSIONS.map((ext) => `.${ext}`).join(','))
  useEffect(() => {
    const load = () => refreshOpenableExtensions().then((list) => setAccept(list.map((ext) => `.${ext}`).join(',')))
    load()
    window.addEventListener('flota:file-types-changed', load)
    return () => window.removeEventListener('flota:file-types-changed', load)
  }, [])
  const busyRef = useRef(false)
  const [notice, setNotice] = useState(null)
  const openFiles = async (files) => {
    if (busyRef.current) return
    busyRef.current = true
    let count = 0
    let lastId = null
    const errors = []
    try {
      await window.__saveBeforeClose?.()
      for (const file of files) {
        try {
          if (!supported(file)) throw new Error(tr('这种文件没有在「设置 → 笔记与文件」里开启'))
          const whiteboard = /\.excalidraw$/i.test(file.name)
          let content
          let title = file.name.replace(/\.[^.]+$/, '')
          if (PLAIN_EXTENSIONS.has(extensionOf(file.name))) {
            if (file.size > MAX_PLAIN_BYTES) throw new Error(tr('文件超过 20 MB'))
            content = (await file.text()).replace(/^\uFEFF/, '')
            if (whiteboard) {
              const data = JSON.parse(content)
              if (!Array.isArray(data.elements)) throw new Error(tr('画布格式无效'))
            }
          } else {
            const converted = await window.electronAPI?.externalFiles?.convert?.(new Uint8Array(await file.arrayBuffer()), file.name)
            if (!converted?.success) throw new Error(converted?.error || tr('无法解析这个文件'))
            // 文档内的图片保存进应用图片目录，笔记里不留 data URL
            content = await replaceDataImagesInMarkdown(converted.data.markdown)
            title = converted.data.title || title
          }
          // 用文件的修改时间作为创建时间，批量导入的笔记按原来的日子分布在日历上，而不是全堆在今天
          const fileTime = file.lastModified > 0 ? new Date(file.lastModified).toISOString() : undefined
          const result = await useStore.getState().createNote({
            title, content,
            note_type: whiteboard ? 'whiteboard' : 'markdown',
            created_at: fileTime, updated_at: fileTime,
            selectAfterCreate: false,
          })
          if (!result?.success) throw new Error(result?.error || tr('保存失败'))
          count++
          lastId = result.data.id
        } catch (error) { errors.push(tr('{0}：{1}', file.name, error.message)) }
      }
      if (count) {
        useStore.getState().setSelectedNoteId(lastId)
        useStore.getState().setCurrentView('notes')
      }
      setNotice({ severity: errors.length ? 'warning' : 'success', message: [tr('已打开 {0} 个文件并保存为笔记', count), ...errors].join(tr('；')) })
    } catch (error) {
      setNotice({ severity: 'error', message: error.message })
    } finally { busyRef.current = false }
  }
  useEffect(() => {
    let activeList = null
    const clearFeedback = () => {
      activeList?.removeAttribute('data-file-drag-over')
      activeList = null
    }
    const drop = (event) => {
      const onList = Boolean(event.target?.closest?.('[data-note-file-drop]'))
      clearFeedback()
      const files = Array.from(event.dataTransfer?.files || [])
      if (!files.length || (!onList && !files.some(supported))) return
      event.preventDefault()
      event.stopPropagation()
      void openFiles(files)
    }
    const over = (event) => {
      if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      const list = event.target?.closest?.('[data-note-file-drop]') || null
      if (list !== activeList) {
        clearFeedback()
        activeList = list
        activeList?.setAttribute('data-file-drag-over', 'true')
      }
    }
    const leave = (event) => { if (!event.relatedTarget) clearFeedback() }
    window.addEventListener('drop', drop, true)
    window.addEventListener('dragover', over, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('dragend', clearFeedback, true)
    return () => {
      clearFeedback()
      window.removeEventListener('drop', drop, true)
      window.removeEventListener('dragover', over, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('dragend', clearFeedback, true)
    }
  }, [])
  return <>
    <input ref={inputRef} hidden type="file" multiple accept={accept} onChange={(event) => {
      void openFiles(Array.from(event.target.files || []))
      event.target.value = ''
    }} />
    <Tooltip title={tr('打开文件，保存为笔记')}>
      <IconButton aria-label={tr('打开文件')} size="small" disableRipple onClick={() => inputRef.current?.click()} sx={(theme) => ({
        width: 28, height: 28, p: 0, borderRadius: '7px', color: 'text.secondary', opacity: 0.58,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        backgroundColor: 'transparent',
        transition: createTransitionString(ANIMATIONS.button),
        '&:hover': {
          opacity: 1,
          backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)',
        },
        '&:active': {
          backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
        },
      })}>
        <FolderOpen sx={{ fontSize: 16, display: 'block' }} />
      </IconButton>
    </Tooltip>
    <Snackbar open={Boolean(notice)} autoHideDuration={6000} onClose={() => setNotice(null)}>
      <Alert severity={notice?.severity || 'success'} onClose={() => setNotice(null)}>{notice?.message}</Alert>
    </Snackbar>
  </>
}
