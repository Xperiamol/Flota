import { tr } from '../../utils/tr.ts'
import { forwardRef, lazy, Suspense, useImperativeHandle, useRef, useState } from 'react'
import { noteLabel } from '../../utils/markdownTextUtils'
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material'
import { Add, FormatBold, FormatListBulleted, Link as LinkIcon } from '../common/AppIcons'
import { referencesIn } from '../../utils/todoReferences'
import NoteReferencePicker from '../editor/NoteReferencePicker'
import { isLockedNote } from '../../../electron/utils/notePrivacy.mjs'
const loadEditor = () => import('../editor/WYSIWYGEditor')
const WYSIWYGEditor = lazy(loadEditor)
// 空闲时先把编辑器拉下来，第一次打开待办弹窗不闪「加载编辑器」
if (typeof window !== 'undefined') window.requestIdleCallback?.(() => loadEditor().catch(() => {}), { timeout: 5000 })

export interface TodoDescriptionHandle {
  getMarkdown: () => Promise<string | undefined>
}

interface TodoDescriptionProps {
  value: string
  onChange: (markdown: string) => void
  identity?: string | number
}

const TodoDescription = forwardRef<TodoDescriptionHandle, TodoDescriptionProps>(({ value, onChange, identity }, ref) => {
  const editorRef = useRef<any>(null)
  const files = useRef<HTMLInputElement | null>(null)
  const [editor, setEditor] = useState<any>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  useImperativeHandle(ref, () => ({ getMarkdown: async () => { await editorRef.current?.flushUploads(); return editorRef.current?.getMarkdown() ?? value } }))
  return <Box sx={{ mb: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden', '&:focus-within': { borderColor: 'primary.main' } }}>
    <Box sx={{ px: 1.5, pt: 1 }}><Typography variant="caption" color="text.secondary">{tr('详情')}</Typography></Box>
    <Box sx={{ display: 'flex', height: 210, '& .ProseMirror': { p: '12px !important', fontSize: '0.9rem !important' } }}>
      <Suspense fallback={<Typography variant="caption" sx={{ p: 2 }}>{tr('加载编辑器…')}</Typography>}>
        <WYSIWYGEditor ref={editorRef} noteId={`todo-description:${identity}`} enableTodoReferences={false} content={value} onChange={onChange} onEditorReady={setEditor} placeholder={tr('补充说明，粘贴或拖入图片…')} />
      </Suspense>
    </Box>
    <Box sx={{ display: 'flex', alignItems: 'center', px: 1, pb: 0.5, gap: 0.25 }}>
      <Tooltip title={tr('添加图片')}><span><IconButton size="small" disabled={!editor} aria-label={tr('添加图片')} onClick={() => files.current?.click()}><Add fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title={tr('加粗')}><span><IconButton size="small" disabled={!editor} aria-label={tr('加粗')} onClick={() => editor.chain().focus().toggleBold().run()}><FormatBold fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title={tr('列表')}><span><IconButton size="small" disabled={!editor} aria-label={tr('列表')} onClick={() => editor.chain().focus().toggleBulletList().run()}><FormatListBulleted fontSize="small" /></IconButton></span></Tooltip>
      <Box sx={{ flex: 1 }} /><Button size="small" disabled={!editor} startIcon={<LinkIcon fontSize="small" />} onClick={() => setPickerOpen(true)}>{tr('关联笔记')}</Button>
    </Box>
    <input ref={files} type="file" accept="image/*" multiple hidden onChange={e => { editorRef.current?.insertImageFiles(e.target.files); e.target.value = '' }} />
    {pickerOpen && <NoteReferencePicker open onClose={() => setPickerOpen(false)} allowCreate title={tr('关联笔记')} confirmText={tr('关联')} onSelect={note => {
      if (!editor || editor.isDestroyed) throw new Error(tr('编辑器已关闭'))
      if (referencesIn(editor.storage.markdown.getMarkdown(), 'note').has(String(note.sync_id || note.id))) return
      const title = isLockedNote(note) ? tr('来源笔记') : noteLabel(note)
      editor.chain().focus().insertContentAt(editor.state.doc.content.size, [{ type: 'paragraph', content: [{ type: 'text', text: title, marks: [{ type: 'link', attrs: { href: `app://note/${encodeURIComponent(note.sync_id || note.id)}` } }] }] }, { type: 'paragraph' }]).scrollIntoView().run()
    }} />}
  </Box>
})
export default TodoDescription
