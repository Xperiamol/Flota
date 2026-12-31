import { tr } from '../../utils/tr.ts'
import { useState, useEffect, useRef, useMemo } from 'react'
import {
  Box,
  Chip,
  InputBase,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
  alpha
} from '@mui/material'
import {
  Close as CloseIcon,
  Search as SearchIcon,
  NoteAdd as NoteAddIcon,
  Info as InfoIcon,
  Dashboard as DashboardIcon,
  FolderOpenRounded as OpenFileIcon
} from '../common/AppIcons'
import { showOpenExternalFileDialog } from '../../utils/externalFiles'
import { FlotaPluginIcon as ExtensionIcon, FlotaTodoIcon as TodoIcon, FlotaSettingsIcon as SettingsIcon, FlotaCalendarIcon as CalendarIcon } from '../common/FlotaIcons'
import { useStore } from '../../store/useStore'
import { useShallow } from 'zustand/react/shallow'
import { executePluginCommand } from '../../api/pluginAPI'
import { getPluginCommandIcon } from '../../utils/pluginCommandUtils.tsx'
import FloatingGlassSurface from '../common/FloatingGlassSurface'
import shortcutManager from '../../utils/ShortcutManager'
import PanelIconButton from '../common/PanelIconButton'
import { WidgetsRounded } from '../common/AppIcons'
import { askAIToCreateWidget } from '../../utils/widgets/askAI'
import { clipUrlFromApp } from '../settings/ClipperSettings'
import { BookmarkBorder } from '../common/AppIcons'
import { reportResult } from '../../utils/notify'
import { isImeComposing } from '../../utils/imeUtils'

const PALETTE_TOP_OFFSET = 84
const IS_MAC =
  typeof navigator !== 'undefined' &&
  String(
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    Reflect.get(navigator, 'platform') ||
    ''
  ).toLowerCase().includes('mac')

const CATEGORY_ORDER = [tr('笔记'), tr('视图'), tr('系统'), tr('插件')]

const formatShortcutDisplay = (shortcut) => {
  if (!shortcut) return ''

  return shortcut
    .replace(/CmdOrCtrl/g, IS_MAC ? '⌘' : 'Ctrl')
    .replace(/Command/g, '⌘')
    .replace(/Cmd/g, '⌘')
    .replace(/Ctrl/g, 'Ctrl')
    .replace(/Alt/g, IS_MAC ? '⌥' : 'Alt')
    .replace(/Shift/g, IS_MAC ? '⇧' : 'Shift')
    .replace(/Meta/g, IS_MAC ? '⌘' : 'Win')
    .replace(/\+/g, IS_MAC ? '' : ' + ')
}

/**
 * 命令面板组件
 * 快捷键: Ctrl+Shift+P (Windows/Linux) 或 Cmd+Shift+P (Mac)
 */
const CommandPalette = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [shortcutMap, setShortcutMap] = useState({})
  const inputRef = useRef(null)
  const listRef = useRef(null)
  
  const { pluginCommands, setCurrentView, createNote } = useStore(useShallow((state) => ({
    pluginCommands: state.pluginCommands,
    setCurrentView: state.setCurrentView,
    createNote: state.createNote,
  })))

  // 内置命令
  const builtInCommands = useMemo(() => [
    {
      id: 'new-note',
      title: tr('新建笔记'),
      description: tr('创建一个新的 Markdown 笔记'),
      category: tr('笔记'),
      icon: <NoteAddIcon />,
      action: async () => {
        // 字段名是 note_type（store 会先填默认的 markdown，传 type 不起作用）
        reportResult(await createNote({ note_type: 'markdown' }), tr('新建笔记'))
        onClose()
      }
    },
    {
      id: 'new-whiteboard',
      title: tr('新建画布笔记'),
      description: tr('创建一个新的画布笔记'),
      category: tr('笔记'),
      icon: <DashboardIcon />,
      action: async () => {
        reportResult(await createNote({ note_type: 'whiteboard' }), tr('新建画布'))
        onClose()
      }
    },
    {
      id: 'new-widget',
      title: tr('新建组件'),
      description: tr('在 AI 小窗里描述需求，生成一个小应用（天气看板、记账导入、定时提醒、读书汇总…）'),
      category: tr('组件'),
      icon: <WidgetsRounded />,
      action: () => {
        onClose()
        askAIToCreateWidget()
      }
    },
    {
      id: 'widget-store',
      title: tr('浏览组件'),
      description: tr('在插件 / 组件中心查看全部组件，或从商店添加'),
      category: tr('组件'),
      icon: <WidgetsRounded />,
      action: () => {
        onClose()
        useStore.getState().openPluginStore({ type: 'widget', tab: 'installed' })
      }
    },
    {
      id: 'clip-url',
      title: tr('剪藏网页链接'),
      description: tr('粘贴链接，抓取正文保存为笔记'),
      category: tr('剪藏'),
      icon: <BookmarkBorder />,
      action: async () => {
        onClose()
        const result = await clipUrlFromApp()
        if (result?.noteId) {
          const state = useStore.getState()
          await state.loadNotes?.()
          state.setCurrentView('notes')
          state.setSelectedNoteId(result.noteId)
        }
      }
    },
    {
      id: 'view-notes',
      title: tr('查看笔记列表'),
      description: tr('切换到笔记视图'),
      category: tr('视图'),
      icon: <NoteAddIcon />,
      action: () => {
        setCurrentView('notes')
        onClose()
      }
    },
    {
      id: 'view-todos',
      title: tr('查看待办事项'),
      description: tr('切换到待办事项视图'),
      category: tr('视图'),
      icon: <TodoIcon />,
      action: () => {
        setCurrentView('todo')
        onClose()
      }
    },
    {
      id: 'view-calendar',
      title: tr('查看日历'),
      description: tr('切换到日历视图'),
      category: tr('视图'),
      icon: <CalendarIcon />,
      action: () => {
        setCurrentView('calendar')
        onClose()
      }
    },
    {
      id: 'open-external-file',
      title: tr('打开文件…'),
      description: tr('只读打开 Markdown / 纯文本 / Excalidraw 文件，可导入为笔记'),
      category: tr('文件'),
      icon: <OpenFileIcon />,
      action: () => {
        onClose()
        showOpenExternalFileDialog()
      }
    },
    {
      id: 'open-settings',
      title: tr('打开设置'),
      description: tr('打开应用设置'),
      category: tr('系统'),
      icon: <SettingsIcon />,
      action: () => {
        setCurrentView('settings')
        onClose()
      }
    },
    {
      id: 'open-plugins',
      title: tr('插件商店'),
      description: tr('浏览和安装插件'),
      category: tr('系统'),
      icon: <ExtensionIcon />,
      action: () => {
        setCurrentView('plugins')
        onClose()
      }
    }
  ], [createNote, setCurrentView, onClose])

  // 转换插件命令为统一格式
  const pluginCommandsList = useMemo(() => {
    if (!Array.isArray(pluginCommands)) return []
    const visibleCommands = pluginCommands.filter(cmd => !cmd.hidden)
    
    return visibleCommands.map(cmd => ({
      id: `plugin-${cmd.pluginId}-${cmd.commandId}`,
      title: cmd.title || cmd.commandId,
      description: cmd.description || tr('来自插件: {0}', cmd.pluginName || cmd.pluginId),
      category: tr('插件'),
      icon: getPluginCommandIcon(cmd) || <ExtensionIcon />,
      plugin: cmd,
      action: async () => {
        try {
          await executePluginCommand(cmd.pluginId, cmd.commandId)
          onClose()
        } catch (error) {
          console.error('[CommandPalette] 执行插件命令失败:', error)
        }
      }
    }))
  }, [pluginCommands, onClose])

  // 合并所有命令
  const allCommands = useMemo(() => {
    return [...builtInCommands, ...pluginCommandsList]
  }, [builtInCommands, pluginCommandsList])

  // 过滤命令
  const filteredCommands = useMemo(() => {
    if (!searchQuery.trim()) return allCommands

    const query = searchQuery.toLowerCase()
    return allCommands.filter(cmd => {
      const titleMatch = cmd.title.toLowerCase().includes(query)
      const descMatch = cmd.description?.toLowerCase().includes(query)
      const categoryMatch = cmd.category?.toLowerCase().includes(query)
      return titleMatch || descMatch || categoryMatch
    })
  }, [allCommands, searchQuery])

  const indexedSections = useMemo(() => {
    const grouped = filteredCommands.reduce((acc, cmd) => {
      const key = cmd.category || tr('其他')
      if (!acc[key]) acc[key] = []
      acc[key].push(cmd)
      return acc
    }, {})

    const orderedKeys = [
      ...CATEGORY_ORDER.filter((key) => grouped[key]?.length),
      ...Object.keys(grouped).filter((key) => !CATEGORY_ORDER.includes(key)).sort()
    ]

    let globalIndex = 0
    return orderedKeys.map((key) => {
      const items = grouped[key].map((cmd) => ({
        ...cmd,
        globalIndex: globalIndex++
      }))
      return { key, items }
    })
  }, [filteredCommands])

  useEffect(() => {
    let active = true

    const loadShortcuts = async () => {
      await shortcutManager.initialize()
      if (active) {
        setShortcutMap({ ...(shortcutManager.shortcuts || {}) })
      }
    }

    if (open) {
      loadShortcuts()
    }

    return () => {
      active = false
    }
  }, [open])

  // 重置状态
  useEffect(() => {
    if (open) {
      setSearchQuery('')
      setSelectedIndex(0)
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [open])

  // 当过滤结果变化时，重置选中索引
  useEffect(() => {
    setSelectedIndex(0)
  }, [filteredCommands])

  // 键盘导航
  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e) => {
      // 拼音等输入法组字时，回车和方向键是在挑候选词
      if (isImeComposing(e)) return
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          setSelectedIndex(prev => 
            prev < filteredCommands.length - 1 ? prev + 1 : 0
          )
          break
        case 'ArrowUp':
          e.preventDefault()
          setSelectedIndex(prev => 
            prev > 0 ? prev - 1 : filteredCommands.length - 1
          )
          break
        case 'Enter':
          e.preventDefault()
          if (filteredCommands[selectedIndex]) {
            filteredCommands[selectedIndex].action()
          }
          break
        case 'Escape':
          e.preventDefault()
          onClose()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, filteredCommands, selectedIndex, onClose])

  // 滚动到选中项
  useEffect(() => {
    if (listRef.current && open) {
      const selectedElement = listRef.current.querySelector(`[data-index="${selectedIndex}"]`)
      if (selectedElement) {
        selectedElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }
    }
  }, [selectedIndex, open])

  const getCommandShortcut = (cmd) => {
    switch (cmd.id) {
      case 'new-note':
        return shortcutMap['global.newNote']?.currentKey || ''
      case 'view-todos':
        return shortcutMap['global.newTodo']?.currentKey || ''
      default:
        break
    }

    const pluginShortcut = cmd.plugin?.shortcutBinding?.currentKey ||
      cmd.plugin?.shortcutBinding?.key ||
      (typeof cmd.plugin?.shortcut === 'string'
        ? cmd.plugin.shortcut
        : cmd.plugin?.shortcut?.current || cmd.plugin?.shortcut?.default || '')

    return pluginShortcut || ''
  }

  return (
    <FloatingGlassSurface
      open={open}
      layer="selectionPanel"
      ariaLabel={tr('命令面板')}
      position={{ y: PALETTE_TOP_OFFSET }}
      width="min(720px, calc(100vw - 32px))"
      maxWidth="calc(100vw - 32px)"
      maxHeight="min(640px, calc(100vh - 120px))"
      pointerPassthrough={false}
      onClickAway={onClose}
      clickAwayDisabled={!open}
      sx={{ left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column' }}
    >
      <Box
        sx={(theme) => ({
          px: 1.5,
          py: 0.9,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          boxShadow: `inset 0 -1px 0 ${alpha(theme.palette.common.white, theme.palette.mode === 'dark' ? 0.03 : 0.36)}`,
          bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.09 : 0.1)
        })}
      >
        <SearchIcon sx={{ fontSize: 17, color: 'primary.main' }} />
        <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2 }}>{tr('命令面板')}</Typography>
        <Chip
          size="small"
          label={searchQuery.trim() ? tr('搜索结果') : tr('全部命令')}
          sx={(theme) => ({
            height: 22,
            fontSize: 11,
            borderRadius: 1,
            bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.08 : 0.18),
            boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.common.white, theme.palette.mode === 'dark' ? 0.035 : 0.32)}`,
            borderColor: 'transparent'
          })}
        />
        <Box sx={{ flex: 1 }} />
        <Chip
          size="small"
          label={tr('{0} 个命令', filteredCommands.length)}
          sx={(theme) => ({
            height: 22,
            fontSize: 11,
            borderRadius: 1,
            bgcolor: alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.16 : 0.1),
            color: 'primary.main',
            borderColor: 'transparent'
          })}
        />
        <PanelIconButton title={tr('关闭命令面板')} onClick={onClose}>
          <CloseIcon />
        </PanelIconButton>
      </Box>

      <Box sx={{ px: 1.5, py: 1.15 }}>
        <Box
          sx={(theme) => ({
            px: 1.25,
            py: 0.95,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            borderRadius: 1.5,
            bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.18 : 0.34),
            boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.common.white, theme.palette.mode === 'dark' ? 0.04 : 0.42)}`
          })}
        >
          <SearchIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
          <InputBase
            inputRef={inputRef}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr('搜索命令、视图或插件动作...')}
            aria-label={tr('搜索命令')}
            sx={{
              flex: 1,
              fontSize: 14,
              '& input::placeholder': {
                opacity: 1,
                color: 'text.secondary'
              }
            }}
          />
          <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
            Esc
          </Typography>
        </Box>
      </Box>

      <Box
        ref={listRef}
        sx={(theme) => ({
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          px: 1,
          pb: 1,
          display: 'flex',
          flexDirection: 'column',
          gap: 0.75,
          bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.03 : 0.045)
        })}
      >
        {filteredCommands.length === 0 ? (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <InfoIcon sx={{ fontSize: 42, color: 'text.disabled', mb: 1.5 }} />
            <Typography variant="body2" color="text.secondary">{tr('没有找到匹配的命令')}</Typography>
            <Typography variant="caption" color="text.disabled">{tr('试试搜索视图、系统动作或插件名称')}</Typography>
          </Box>
        ) : (
          indexedSections.map((section) => (
            <Box key={section.key} sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
              <Box
                sx={{
                  px: 0.6,
                  pt: 0.5,
                  pb: 0.15,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  color: 'text.secondary'
                }}
              >
                <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                  {section.key}
                </Typography>
                <Typography variant="caption" color="text.disabled">
                  {section.items.length}
                </Typography>
              </Box>

              {section.items.map((cmd) => {
                const shortcut = getCommandShortcut(cmd)
                const selected = selectedIndex === cmd.globalIndex

                return (
                  <ListItemButton
                    key={cmd.id}
                    data-index={cmd.globalIndex}
                    onClick={() => cmd.action()}
                    onMouseEnter={() => setSelectedIndex(cmd.globalIndex)}
                    selected={selected}
                    sx={(theme) => ({
                      px: 1.25,
                      py: 1,
                      borderRadius: 1.5,
                      alignItems: 'center',
                      gap: 0.6,
                      bgcolor: selected
                        ? alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.16 : 0.09)
                        : alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.08 : 0.18),
                      boxShadow: selected
                        ? `inset 0 0 0 1px ${alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.26 : 0.16)}`
                        : `inset 0 0 0 1px ${alpha(theme.palette.common.white, theme.palette.mode === 'dark' ? 0.03 : 0.28)}`,
                      '&:hover': {
                        bgcolor: alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.18 : 0.1)
                      }
                    })}
                  >
                    <ListItemIcon sx={{ minWidth: 28, color: selected ? 'primary.main' : 'text.secondary' }}>
                      {cmd.icon}
                    </ListItemIcon>
                    <ListItemText
                      primary={(
                        <Typography sx={{ fontSize: 13.5, fontWeight: 600, minWidth: 0 }} noWrap>
                          {cmd.title}
                        </Typography>
                      )}
                      secondary={cmd.description}
                      sx={{ minWidth: 0, my: 0 }}
                      slotProps={{
                        secondary: {
                          variant: 'body2',
                          color: 'text.secondary',
                          sx: { mt: 0.2, lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }
                        }
                      }}
                    />
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, pl: 1, flexShrink: 0 }}>
                      {shortcut ? (
                        <Chip
                          label={formatShortcutDisplay(shortcut)}
                          size="small"
                          sx={(theme) => ({
                            height: 22,
                            fontSize: 10.5,
                            borderRadius: 1,
                            bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.16 : 0.28),
                            color: 'text.secondary',
                            borderColor: 'transparent',
                            '& .MuiChip-label': { px: 0.8, letterSpacing: IS_MAC ? '0.02em' : 0 }
                          })}
                        />
                      ) : (
                        <Typography variant="caption" color="text.disabled" sx={{ whiteSpace: 'nowrap' }}>
                          Enter
                        </Typography>
                      )}
                    </Box>
                  </ListItemButton>
                )
              })}
            </Box>
          ))
        )}
      </Box>

      <Box
        sx={(theme) => ({
          px: 1.5,
          py: 0.95,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 2,
          boxShadow: `inset 0 1px 0 ${alpha(theme.palette.common.white, theme.palette.mode === 'dark' ? 0.03 : 0.34)}`,
          bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.08 : 0.1)
        })}
      >
        <Typography variant="caption" color="text.secondary">{tr('↑↓ 导航 · Enter 执行 · Esc 关闭')}</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{tr('支持内置与插件命令')}</Typography>
      </Box>
    </FloatingGlassSurface>
  )
}

export default CommandPalette
