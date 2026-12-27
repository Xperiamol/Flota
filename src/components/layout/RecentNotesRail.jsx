import { tr } from '../../utils/tr.mjs'
import { useMemo, useState } from 'react'
import { Box, Tooltip, Menu, MenuItem, ListItemIcon, ListItemText, Typography, ButtonBase, Divider } from '@mui/material'
import { FlotaPinIcon as PushPinIcon, FlotaWhiteboardIcon as WhiteboardIcon } from '../common/FlotaIcons'
import { Close as CloseIcon } from '../common/AppIcons'
import { VerticalAlignTop as VerticalAlignTopIcon } from '../common/AppIcons'
import { VerticalAlignBottom as VerticalAlignBottomIcon } from '../common/AppIcons'
import { ClearAll as ClearAllIcon } from '../common/AppIcons'
import { useTheme } from '@mui/material/styles'
import { useStore } from '../../store/useStore'
import { useRecentNotes } from '../../store/useRecentNotes'
import { hasRealNoteTitle } from '../../utils/notePreviewCache'
import { railLabels } from '../../utils/railLabels.mjs'
import { stripMarkdownToPreviewText } from '../../utils/markdownTextUtils'
import { EASING, DURATION_MS } from '../../utils/animationConfig'

const NAV_EASING = EASING.standard
const NAV_DURATION = DURATION_MS.normal
const NAV_DURATION_FAST = DURATION_MS.fast

// 保留无标题笔记的正文提示，方便悬停时辨认。
const deriveUntitledDisplayTitle = (note) => {
  if (note.note_type === 'whiteboard') return tr('画布笔记')
  if (note.content) {
    try {
      const clean = stripMarkdownToPreviewText(note.content) || ''
      const trimmed = clean.trim()
      if (trimmed) {
        const arr = Array.from(trimmed)
        return arr.slice(0, 9).join('') + (arr.length > 9 ? '...' : '')
      }
    } catch {}
  }
  return tr('无标题')
}

const RecentNotesRail = () => {
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'

  const recents = useRecentNotes((s) => s.recents)
  const togglePin = useRecentNotes((s) => s.togglePin)
  const remove = useRecentNotes((s) => s.remove)
  const closeAbove = useRecentNotes((s) => s.closeAbove)
  const closeBelow = useRecentNotes((s) => s.closeBelow)
  const closeOthers = useRecentNotes((s) => s.closeOthers)

  const notes = useStore((s) => s.notes)
  const selectedNoteId = useStore((s) => s.selectedNoteId)
  const setSelectedNoteId = useStore((s) => s.setSelectedNoteId)
  const currentView = useStore((s) => s.currentView)
  const setCurrentView = useStore((s) => s.setCurrentView)

  const [menu, setMenu] = useState({ anchor: null, id: null })

  const items = useMemo(() => {
    const recentItems = recents
      .map((r) => {
        const note = notes.find((n) => n.id === r.id)
        if (!note) return null
        const untitled = !hasRealNoteTitle(note) || !note.title.trim()
        const title = untitled ? deriveUntitledDisplayTitle(note) : note.title
        return { ...r, title, untitled, showWhiteboardIcon: untitled && note.note_type === 'whiteboard' }
      })
      .filter(Boolean)
    const labels = railLabels(recentItems.map((item) => item.untitled ? '' : item.title))
    return recentItems.map((item, index) => ({ ...item, label: labels[index] }))
  }, [recents, notes])

  if (items.length === 0) return null

  const onPick = (id) => {
    if (currentView !== 'notes') setCurrentView('notes')
    setSelectedNoteId(id)
  }

  const handleContextMenu = (e, id) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ anchor: e.currentTarget, id })
  }

  const closeMenu = () => setMenu({ anchor: null, id: null })

  const menuItem = items.find((i) => i.id === menu.id)
  const menuIndex = menu.id != null ? items.findIndex((i) => i.id === menu.id) : -1
  // 仅统计非固定项是否存在于目标上/下/其他（固定项不会被批量关闭）
  const hasClosableAbove = menuIndex > 0 && items.slice(0, menuIndex).some((i) => !i.pinned)
  const hasClosableBelow = menuIndex >= 0 && items.slice(menuIndex + 1).some((i) => !i.pinned)
  const hasClosableOthers = menuIndex >= 0 && items.some((i) => i.id !== menu.id && !i.pinned)
  const dimmed = currentView !== 'notes'

  const hoverBg = theme.palette.action.hover
  const activeBg = theme.palette.action.selected
  const pressBg = theme.custom?.surface?.pressed || (isDark ? 'rgba(255,255,255,0.14)' : 'rgba(22,22,24,0.08)')

  return (
    <Box
      sx={{
        flex: '1 1 0',
        // 空间足够时填满剩余高度、内部滚动；导航图标太多时至少露出前 3 条，外层侧边栏整体滚动
        minHeight: `${17 + Math.min(items.length, 3) * 38}px`,
        overflowY: 'auto',
        overflowX: 'visible',
        scrollbarWidth: 'none',
        '&::-webkit-scrollbar': { display: 'none' },
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '2px',
        marginTop: '6px',
        paddingTop: '8px',
        paddingBottom: '4px',
        opacity: dimmed ? 0.55 : 1,
        transition: `opacity ${NAV_DURATION}ms ${NAV_EASING}`,
        position: 'relative',
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: '20px',
          height: '1px',
          backgroundColor: theme.palette.divider,
          opacity: 0.4,
          flexShrink: 0,
          marginBottom: '4px',
        }}
      />
      {items.map((item) => {
        const active = item.id === selectedNoteId && currentView === 'notes'
        const { title, label } = item
        const percent = Math.max(0, Math.min(1, item.scrollPercent || 0))

        return (
          <Tooltip
            key={item.id}
            title={
              <Box sx={{ minWidth: 120 }}>
                <Typography variant="caption" sx={{ fontWeight: 600, display: 'block' }}>
                  {title}
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.7, fontSize: 10 }}>{tr('阅读 {0}% · 右键固定/移除', Math.round(percent * 100))}</Typography>
              </Box>
            }
            placement="right"
            enterDelay={350}
            enterNextDelay={150}
          >
            <Box sx={{ position: 'relative', width: '36px', height: '36px', flexShrink: 0 }}>
              <ButtonBase
                aria-label={title}
                onClick={() => onPick(item.id)}
                onContextMenu={(e) => handleContextMenu(e, item.id)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault()
                    remove(item.id)
                  }
                }}
                focusRipple={false}
                disableRipple
                sx={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  color: active ? theme.palette.primary.main : theme.palette.text.secondary,
                  backgroundColor: active ? activeBg : 'transparent',
                  transition: `background-color ${NAV_DURATION}ms ${NAV_EASING}, color ${NAV_DURATION}ms ${NAV_EASING}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  overflow: 'hidden',
                  fontFamily: 'inherit',
                  fontWeight: 600,
                  fontSize: Array.from(label).length > 1 ? '12px' : '14px',
                  lineHeight: 1,
                  '&:hover': {
                    backgroundColor: active ? activeBg : hoverBg,
                    color: active ? theme.palette.primary.main : theme.palette.text.primary,
                  },
                  '&:active': {
                    backgroundColor: pressBg,
                    transition: `background-color ${NAV_DURATION_FAST}ms ${NAV_EASING}, color ${NAV_DURATION_FAST}ms ${NAV_EASING}`,
                  },
                  '&:focus-visible': {
                    outline: `2px solid ${theme.palette.primary.main}`,
                    outlineOffset: '2px',
                  },
                }}
              >
                {item.showWhiteboardIcon ? <WhiteboardIcon sx={{ fontSize: 16 }} /> : label}

                {/* 阅读进度条：底边 2px */}
                {percent > 0.01 && (
                  <Box
                    aria-hidden
                    sx={{
                      position: 'absolute',
                      left: '6px',
                      right: '6px',
                      bottom: '4px',
                      height: '2px',
                      borderRadius: '1px',
                      backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
                      overflow: 'hidden',
                    }}
                  >
                    <Box
                      sx={{
                        width: `${percent * 100}%`,
                        height: '100%',
                        backgroundColor: active ? theme.palette.primary.main : theme.palette.text.secondary,
                        opacity: active ? 0.9 : 0.5,
                        transition: `width 240ms ${NAV_EASING}`,
                      }}
                    />
                  </Box>
                )}

                {/* pin 角标：右上角小图钉 */}
                {item.pinned && (
                  <PushPinIcon
                    sx={{
                      position: 'absolute',
                      top: '2px',
                      right: '2px',
                      fontSize: '10px',
                      color: theme.palette.primary.main,
                      transform: 'rotate(35deg)',
                    }}
                  />
                )}
              </ButtonBase>
            </Box>
          </Tooltip>
        )
      })}

      <Menu
        anchorEl={menu.anchor}
        open={Boolean(menu.anchor)}
        onClose={closeMenu}
        anchorOrigin={{ vertical: 'center', horizontal: 'right' }}
        transformOrigin={{ vertical: 'center', horizontal: 'left' }}
        slotProps={{ paper: { sx: { ml: 1, minWidth: 160 } } }}
      >
        {menuItem && (
          <MenuItem
            onClick={() => {
              togglePin(menuItem.id)
              closeMenu()
            }}
          >
            <ListItemIcon>
              {menuItem.pinned ? (
                <PushPinIcon fontSize="small" />
              ) : (
                <PushPinIcon fontSize="small" sx={{ opacity: 0.6 }} />
              )}
            </ListItemIcon>
            <ListItemText primary={menuItem.pinned ? tr('取消固定') : tr('固定')} />
          </MenuItem>
        )}
        {menuItem && (
          <MenuItem
            onClick={() => {
              remove(menuItem.id)
              closeMenu()
            }}
          >
            <ListItemIcon>
              <CloseIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={tr('关闭')} />
          </MenuItem>
        )}
        {menuItem && <Divider />}
        {menuItem && (
          <MenuItem
            disabled={!hasClosableAbove}
            onClick={() => {
              closeAbove(menuItem.id)
              closeMenu()
            }}
          >
            <ListItemIcon>
              <VerticalAlignTopIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={tr('关闭以上')} />
          </MenuItem>
        )}
        {menuItem && (
          <MenuItem
            disabled={!hasClosableBelow}
            onClick={() => {
              closeBelow(menuItem.id)
              closeMenu()
            }}
          >
            <ListItemIcon>
              <VerticalAlignBottomIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={tr('关闭以下')} />
          </MenuItem>
        )}
        {menuItem && (
          <MenuItem
            disabled={!hasClosableOthers}
            onClick={() => {
              closeOthers(menuItem.id)
              closeMenu()
            }}
          >
            <ListItemIcon>
              <ClearAllIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={tr('关闭其他')} />
          </MenuItem>
        )}
      </Menu>
    </Box>
  )
}

export default RecentNotesRail
