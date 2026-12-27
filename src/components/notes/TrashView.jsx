import { tr } from '../../utils/tr.mjs'
import { LIST_SEARCH_TOP, listSearchFieldSx } from '../../styles/listSearch'
import { useEffect, useMemo, useState } from 'react'
import { Box, Button, IconButton, InputAdornment, List, TextField, Typography, alpha } from '@mui/material'
import AppContextMenu from '../common/AppContextMenu'
import { useShallow } from 'zustand/react/shallow'
import { dateLocale } from '../../utils/dateLocale'
import { DeleteForever, DeleteSweepRounded, RestoreFromTrashRounded, Search, Close } from '../common/AppIcons'
import MarkdownPreview from '../editor/MarkdownPreview'
import { useStore } from '../../store/useStore'
import { confirmAction, notifyError, notifySuccess } from '../../utils/notify'
import { formatRelativeNoteTime } from '../../utils/noteDateUtils'
import { getNoteDisplayTitle, getNoteRowPreview } from '../../utils/notePreviewCache'
import { thinScrollbarSx } from '../../styles/commonStyles'
import NoteRow, { NOTE_LIST_GUTTER } from './NoteRow'

const noteTitle = (note) => note?.title?.trim() || (note?.note_type === 'whiteboard' ? tr('未命名画布') : tr('未命名笔记'))

const deletedLabel = (note) => {
  const when = note?.deleted_at || note?.updated_at
  return when ? tr('删除于{0}', formatRelativeNoteTime(when, { locale: dateLocale })) : tr('已删除')
}

// SQLite 时间（UTC，'YYYY-MM-DD HH:MM:SS'）→ 毫秒
const sqliteTime = (value) => {
  if (!value) return 0
  const text = String(value)
  const time = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`).getTime()
  return Number.isFinite(time) ? time : 0
}

/** 距离自动永久删除还有几天；不自动清理时返回 null。与后端一致：从删除时间和启用清理的时间里取较晚的起算 */
const daysLeft = (note, policy) => {
  if (!policy?.days) return null
  const start = Math.max(sqliteTime(note?.deleted_at || note?.updated_at), sqliteTime(policy.since))
  return Math.max(0, Math.ceil((start + policy.days * 86400000 - Date.now()) / 86400000))
}

const leftLabel = (left) => (left <= 0 ? tr('即将清除') : left === 1 ? tr('明天清除') : tr('{0} 天后清除', left))

export const openTrashSettings = () => {
  const state = useStore.getState()
  state.setSettingsTabValue(8)
  state.setCurrentView('settings')
}

/** 恢复 / 永久删除，列表和预览共用 */
export const useTrashActions = () => {
  const { restoreNote, permanentDeleteNote, emptyTrash, batchRestoreNotes } = useStore(useShallow((state) => ({
    restoreNote: state.restoreNote,
    permanentDeleteNote: state.permanentDeleteNote,
    emptyTrash: state.emptyTrash,
    batchRestoreNotes: state.batchRestoreNotes,
  })))

  const restore = async (note) => {
    const result = await restoreNote(note.id)
    if (result?.success) notifySuccess(tr('已恢复「{0}」', noteTitle(note)))
    else notifyError(result?.error || tr('恢复失败'))
  }

  const destroy = async (note) => {
    const ok = await confirmAction({
      title: tr('永久删除'),
      message: tr('「{0}」将被彻底删除，无法恢复。', noteTitle(note)),
      confirmText: tr('永久删除'),
      danger: true,
    })
    if (!ok) return
    const result = await permanentDeleteNote(note.id)
    if (!result?.success) notifyError(result?.error || tr('删除失败'))
  }

  const empty = async (count) => {
    const ok = await confirmAction({
      title: tr('清空回收站'),
      message: tr('回收站中的 {0} 篇笔记将被彻底删除，无法恢复。', count),
      confirmText: tr('清空'),
      danger: true,
    })
    if (!ok) return
    const result = await emptyTrash()
    if (result?.success) notifySuccess(tr('已清空回收站（{0} 篇）', result.count))
    else notifyError(result?.error || tr('清空失败'))
  }

  const restoreAll = async (notes) => {
    const result = await batchRestoreNotes(notes.map((note) => note.id))
    if (result?.success) notifySuccess(tr('已恢复 {0} 篇笔记', notes.length))
    else notifyError(result?.error || tr('恢复失败'))
  }

  return { restore, destroy, empty, restoreAll }
}

/** 二级侧栏里的回收站列表 */
export function TrashList() {
  const { trashNotes, trashLoaded, loadTrash, selectedId, setSelectedId, policy } = useStore(useShallow((state) => ({
    policy: state.trashPolicy,
    trashNotes: state.trashNotes,
    trashLoaded: state.trashLoaded,
    loadTrash: state.loadTrash,
    selectedId: state.selectedTrashNoteId,
    setSelectedId: state.setSelectedTrashNoteId,
  })))
  const { restore, destroy } = useTrashActions()
  const [query, setQuery] = useState('')
  // 行菜单：与笔记列表一致，行尾「⋮」或右键打开
  const [menu, setMenu] = useState(null) // { anchor, note }

  useEffect(() => { loadTrash() }, [loadTrash])

  // 与笔记列表共用行组件：点击选中，右键或行尾「⋮」打开恢复 / 永久删除菜单
  const rowActions = useMemo(() => ({
    onClick: (event, note) => setSelectedId(note.id),
    onContextMenu: (event, note) => { event.preventDefault(); setMenu({ anchor: { x: event.clientX, y: event.clientY }, note }) },
    onMenuClick: (event, note) => { event.stopPropagation(); setMenu({ anchor: { el: event.currentTarget }, note }) },
  }), [setSelectedId])

  const keyword = query.trim().toLowerCase()
  const visible = useMemo(() => (keyword
    ? trashNotes.filter((note) => `${note.title || ''}\n${note.content || ''}`.toLowerCase().includes(keyword))
    : trashNotes), [trashNotes, keyword])

  return (
    <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {/* 边距与笔记列表的搜索栏一致 */}
      <Box sx={{ pl: NOTE_LIST_GUTTER, pr: `calc(${NOTE_LIST_GUTTER} + 8px)`, pt: LIST_SEARCH_TOP, pb: 1, flexShrink: 0 }}>
        {/* 篇数、清理规则和「全部恢复 / 清空」在上方工具栏 */}
        {trashNotes.length > 0 && (
          <TextField
            fullWidth
            size="small"
            value={query}
            placeholder={tr('搜索回收站')}
            onChange={(event) => setQuery(event.target.value)}
            // 与笔记列表的搜索框同尺寸同样式
            sx={listSearchFieldSx}
            slotProps={{
              input: {
                startAdornment: <InputAdornment position="start"><Search color="action" /></InputAdornment>,
                endAdornment: query ? (
                  <InputAdornment position="end">
                    <IconButton size="small" aria-label={tr('清除搜索')} onClick={() => setQuery('')}><Close /></IconButton>
                  </InputAdornment>
                ) : null,
              },
              htmlInput: { 'aria-label': tr('搜索回收站') },
            }}
          />
        )}
      </Box>

      {/* 列表区域与笔记列表一致：同一套滚动容器、边距和行组件 */}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', scrollbarGutter: 'stable', pb: 1 }}>
        {trashLoaded && trashNotes.length === 0 && (
          <Box sx={{ py: 8, textAlign: 'center', color: 'text.secondary' }}>
            <DeleteSweepRounded sx={{ fontSize: 40, opacity: 0.35 }} />
            <Typography sx={{ fontSize: 14, mt: 1 }}>{tr('回收站是空的')}</Typography>
          </Box>
        )}
        {trashNotes.length > 0 && visible.length === 0 && (
          <Typography sx={{ py: 4, textAlign: 'center', fontSize: 13, color: 'text.secondary' }}>{tr('没有匹配的笔记')}</Typography>
        )}
        {visible.length > 0 && (
          <List sx={{ py: 0, px: NOTE_LIST_GUTTER }}>
            {visible.map((note) => {
              const left = daysLeft(note, policy)
              return (
                <NoteRow
                  key={note.id}
                  note={note}
                  title={getNoteDisplayTitle(note, note.note_type === 'whiteboard' ? tr('未命名画布') : tr('未命名笔记'))}
                  preview={getNoteRowPreview(note, tr('空笔记'))}
                  timeLabel={left == null ? deletedLabel(note) : leftLabel(left)}
                  timeColor={left != null && left <= 3 ? 'warning.main' : undefined}
                  selected={note.id === selectedId}
                  isCurrent={note.id === selectedId}
                  menuOpen={menu?.note?.id === note.id}
                  actions={rowActions}
                  muted
                />
              )
            })}
          </List>
        )}
      </Box>
      <AppContextMenu anchor={menu?.anchor || null} onClose={() => setMenu(null)} items={menu ? [
        { label: tr('恢复'), icon: <RestoreFromTrashRounded fontSize="small" />, onClick: () => restore(menu.note) },
        { divider: true },
        { label: tr('永久删除'), icon: <DeleteForever fontSize="small" />, danger: true, onClick: () => destroy(menu.note) },
      ] : []} />
    </Box>
  )
}

/** 主内容区：回收站里的笔记只读预览（回收站中的笔记不能编辑，以前在这里编辑的内容会静默丢失） */
export function TrashNotePreview() {
  const note = useStore((state) => state.trashNotes.find((item) => item.id === state.selectedTrashNoteId) || null)
  const policy = useStore((state) => state.trashPolicy)
  const { restore, destroy } = useTrashActions()

  if (!note) {
    return (
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'text.secondary', gap: 1 }}>
        <DeleteSweepRounded sx={{ fontSize: 44, opacity: 0.3 }} />
        <Typography sx={{ fontSize: 15, fontWeight: 600, color: 'text.primary' }}>{tr('回收站')}</Typography>
        <Typography sx={{ fontSize: 13 }}>{tr('选择一篇笔记查看内容，可以恢复或永久删除')}</Typography>
      </Box>
    )
  }

  const tags = Array.isArray(note.tags) ? note.tags : []
  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <Box sx={(theme) => ({
        display: 'flex', alignItems: 'center', gap: 1.5, px: 2.5, py: 1.25, flexShrink: 0,
        borderBottom: `1px solid ${theme.palette.divider}`,
        bgcolor: alpha(theme.palette.warning.main, theme.palette.mode === 'dark' ? 0.1 : 0.07),
      })}>
        <DeleteSweepRounded sx={{ fontSize: 20, color: 'warning.main' }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>{tr('这篇笔记在回收站中')}</Typography>
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
            {deletedLabel(note)}{daysLeft(note, policy) != null ? ` · ${leftLabel(daysLeft(note, policy)).replace('清除', '自动永久删除')}` : ''}{' '}{tr('· 恢复后才能编辑')}</Typography>
        </Box>
        <Button size="small" variant="contained" startIcon={<RestoreFromTrashRounded />} onClick={() => restore(note)}
          sx={{ borderRadius: '8px', flexShrink: 0 }}>{tr('恢复')}</Button>
        <Button size="small" color="error" startIcon={<DeleteForever />} onClick={() => destroy(note)}
          sx={{ borderRadius: '8px', flexShrink: 0 }}>{tr('永久删除')}</Button>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: { xs: 2.5, md: 5 }, py: 3, ...thinScrollbarSx }}>
        <Box sx={{ maxWidth: 820, mx: 'auto', opacity: 0.92 }}>
          <Typography component="h1" sx={{ fontSize: 26, fontWeight: 650, mb: tags.length ? 1 : 2 }}>{noteTitle(note)}</Typography>
          {tags.length > 0 && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 2 }}>
              {tags.map((tag) => <Typography key={tag} sx={{ fontSize: 12.5, color: 'text.secondary' }}>#{tag}</Typography>)}
            </Box>
          )}
          {note.note_type === 'whiteboard' ? (
            <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>{tr('这是一张画布，恢复后可以查看和编辑。')}</Typography>
          ) : (
            <MarkdownPreview content={note.content || tr('（空笔记）')} showAudioTranscription={false} sx={{ backgroundColor: 'transparent', p: 0 }} />
          )}
        </Box>
      </Box>
    </Box>
  )
}
