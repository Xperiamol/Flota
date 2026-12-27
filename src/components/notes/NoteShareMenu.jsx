import { tr, locale } from '../../utils/tr.mjs'
import { useState } from 'react'
import { Divider, ListItemIcon, ListItemText, Menu, MenuItem } from '@mui/material'
import { Check } from '../common/AppIcons'
import { buildExportHtml } from '../../utils/noteExport'
import { plainText, redactPrivateLinks } from '../../utils/noteShare.mjs'
import { parseNoteDate } from '../../utils/noteDateUtils'
import { notifyError, notifySuccess } from '../../utils/notify'
import { isLockedContent } from '../../../electron/utils/notePrivacy.mjs'

const HEADING_KEY = 'flota.share.heading'
const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)

/**
 * 分享笔记的菜单，编辑器（后面接导出项）和列表共用。
 * loadNote 返回当前最新内容；上锁笔记由调用方禁用入口，这里再拦一次。
 */
export default function NoteShareMenu({ anchorEl, onClose, loadNote, children }) {
  const [heading, setHeading] = useState(() => localStorage.getItem(HEADING_KEY) !== 'false')

  const share = async (target) => {
    onClose()
    try {
      const loaded = await loadNote()
      if (isLockedContent(loaded.content)) throw new Error(tr('解锁后才能分享'))
      const targets = await window.electronAPI.notes.sharePrivateTargets()
      if (!targets?.success) throw new Error(tr('分享失败，请重试'))
      const note = { ...loaded, content: redactPrivateLinks(loaded.content, targets.data) }
      const title = redactPrivateLinks(loaded.title, targets.data).trim()
      const shownTitle = title === '无标题' || title === '未命名笔记' ? '' : title
      if (target === 'text') {
        await navigator.clipboard.writeText(plainText(shownTitle, note.content))
        notifySuccess(tr('已复制文字'))
        return
      }
      const html = await buildExportHtml(
        { ...note, title: shownTitle, theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light' },
        { card: { heading, date: parseNoteDate(note.created_at)?.toLocaleDateString(locale(), { dateStyle: 'long' }) } },
      )
      const result = await window.electronAPI.notes.shareImage({ target, title: shownTitle || tr('笔记'), html })
      if (!result?.success) throw new Error(result?.error || tr('分享失败'))
      if (target === 'clipboard') notifySuccess(tr('已复制图片'))
    } catch (error) {
      notifyError(error?.message || tr('分享失败'))
    }
  }

  const toggleHeading = () => {
    localStorage.setItem(HEADING_KEY, String(!heading))
    setHeading(!heading)
  }

  return (
    <Menu anchorEl={anchorEl} open={Boolean(anchorEl)} onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
      <MenuItem onClick={() => share('clipboard')}><ListItemText inset primary={tr('复制为图片')} /></MenuItem>
      <MenuItem onClick={() => share('text')}><ListItemText inset primary={tr('复制文字')} /></MenuItem>
      {isMac && <MenuItem onClick={() => share('system')}><ListItemText inset primary={tr('系统分享…')} /></MenuItem>}
      <MenuItem role="menuitemcheckbox" aria-checked={heading} onClick={toggleHeading}>
        {heading && <ListItemIcon><Check fontSize="small" /></ListItemIcon>}
        <ListItemText inset={!heading} primary={tr('图片带标题和日期')} />
      </MenuItem>
      {children && [<Divider key="divider" />, children]}
    </Menu>
  )
}
