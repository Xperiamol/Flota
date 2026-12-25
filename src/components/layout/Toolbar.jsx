import { useMemo, useState, useCallback, useRef, useLayoutEffect } from 'react'
import {
  Box,
  Toolbar as MuiToolbar,
  IconButton,
  Typography,
  Button,
  Tooltip,
  Badge,
  Menu,
  MenuItem,
  ListItemText,
  Switch,
  useMediaQuery
} from '@mui/material'
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  ArrowBackRounded as NotesBackIcon,
  AutoAwesome,
  ChevronLeft,
  ChevronRight,
  EditNote as EditNoteIcon,
  VisibilityRounded as VisibilityIcon,
  VisibilityOffRounded as VisibilityOffIcon,
  RestoreFromTrashRounded,
  DeleteSweepRounded
} from '../common/AppIcons'
import { openTrashSettings, useTrashActions } from '../notes/TrashView'
import { FlotaCalendarIcon as Today } from '../common/FlotaIcons'
import FlotaAIIcon from '../common/FlotaAIIcon'
import { useStore } from '../../store/useStore'
import { parseWidgetViewId } from '../../store/useWidgetStore'
import { WidgetToolbarLeft, WidgetToolbarRight } from '../widgets/WidgetToolbar'
import { useShallow } from 'zustand/react/shallow'
import DropdownMenu from '../common/DropdownMenu'
import { executePluginCommand } from '../../api/pluginAPI'
import { getPluginCommandIcon } from '../../utils/pluginCommandUtils.jsx'
import SegmentedControl from '../common/SegmentedControl'
import { wallpaperControlGlassSx } from '../../styles/paneStyles'
import PanelIconButton from '../common/PanelIconButton'
import { readPrefs, writePrefs } from '../../utils/timelineAssistant.mjs'
import { useTranslation } from '../../utils/i18n'

// 工具栏左侧的文字按钮（新建、随手记、回收站的全部恢复 / 清空）统一尺寸
const TIMELINE_RANGES = [
  { value: 'all', label: '全部' },
  { value: 'today', label: '今天' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
]

const ASSISTANT_OPTIONS = [
  ['reply', '记完回一句（用 AI）'],
  ['followUps', '待跟进提醒'],
  ['due', '今天到期'],
  ['weekly', '每周小结'],
]

const TOOLBAR_PILL_SX = {
  ml: 0.5,
  height: '30px',
  minHeight: '30px',
  px: 1.25,
  borderRadius: '10px',
  fontSize: '0.8125rem',
}

const Toolbar = ({
  onToggleSidebar,
  sidebarOpen,
  showDeleted,
  onToggleDeleted,
  currentView,
  todoViewMode,
  onTodoViewModeChange,
  todoShowCompleted,
  onTodoShowCompletedChange,
  onCreateTodo,
  todoSortBy,
  onTodoSortByChange,
  // 日历相关的props
  calendarCurrentDate,
  onCalendarDateChange,
  calendarShowCompleted,
  onCalendarShowCompletedChange,
  onSelectedDateChange,
  selectedDate,
  calendarViewMode,
  onCalendarViewModeChange
}) => {
  const {
    createNote,
    setSelectedNoteId,
    aiNewChat,
    setAiCommandCenterOpen
  } = useStore(useShallow((state) => ({
    createNote: state.createNote,
    setSelectedNoteId: state.setSelectedNoteId,
    aiNewChat: state.aiNewChat,
    setAiCommandCenterOpen: state.setAiCommandCenterOpen,
  })))
  // 回收站数量：只订阅数字，避免工具栏随笔记编辑重渲染
  const deletedNotesCount = useStore((state) => state.trashNotes.length)
  // 回收站自动清理天数（0 / 空为不自动清理），显示在回收站工具栏右侧
  const trashPolicyDays = useStore((state) => state.trashPolicy?.days || 0)
  const { empty: emptyTrash, restoreAll: restoreAllTrash } = useTrashActions()
  const pluginCommands = useStore((state) => state.pluginCommands)
  const onWallpaper = useStore((state) => state.backgroundPattern === 'custom' && Boolean(state.wallpaperPath))
  const widgetPageId = parseWidgetViewId(currentView)
  const { t, language } = useTranslation()
  const compact = useMediaQuery('(max-width:1080px)')
  const timelineFilter = useStore((state) => state.timelineFilter)
  const [assistantMenu, setAssistantMenu] = useState(null)
  const [assistantPrefs, setAssistantPrefs] = useState(() => readPrefs(localStorage))
  const toggleAssistantPref = (key) => {
    const prefs = readPrefs(localStorage)
    setAssistantPrefs(writePrefs(localStorage, {
      [key]: !prefs[key],
      ...(key === 'reply' ? { replyAsked: true } : {}),
    }))
    window.dispatchEvent(new CustomEvent('timeline:assistant-prefs'))
  }
  const setTimelineFilter = useStore((state) => state.setTimelineFilter)
  const [pluginCommandPending, setPluginCommandPending] = useState(null)

  const noteToolbarCommands = useMemo(() => {
    if (!Array.isArray(pluginCommands) || pluginCommands.length === 0) return []
    return pluginCommands.filter((command) =>
      Array.isArray(command.surfaces) && command.surfaces.includes('toolbar:notes')
    )
  }, [pluginCommands])

  const todoToolbarCommands = useMemo(() => {
    if (!Array.isArray(pluginCommands) || pluginCommands.length === 0) return []
    return pluginCommands.filter((command) =>
      Array.isArray(command.surfaces) && command.surfaces.includes('toolbar:todos')
    )
  }, [pluginCommands])

  const handleOpenTaskPlanning = useCallback(() => {
    aiNewChat({ title: '任务规划', mode: 'task-planning' })
    setAiCommandCenterOpen(true)
  }, [aiNewChat, setAiCommandCenterOpen])

  // 移除settingsAnchor状态，改用DropdownMenu组件


  const handleCreateNote = useCallback(async () => {
    try {
      const result = await createNote({
        title: '',
        content: '',
        tags: []
      })
      if (result?.success && result.data) {
        setSelectedNoteId(result.data.id)
      }
    } catch (error) {
      console.error('创建笔记失败:', error)
    }
  }, [createNote, setSelectedNoteId])

  // 快速输入：创建空白笔记并在独立窗口打开
  const handleQuickInput = useCallback(async () => {
    try {
      const result = await createNote({
        title: '',
        content: '',
        tags: []
      })
      if (result?.success && result.data) {
        // 立即在独立窗口打开
        await window.electronAPI.createNoteWindow(result.data.id, { discardIfBlank: true })
      }
    } catch (error) {
      console.error('快速输入失败:', error)
    }
  }, [createNote])


  // 其他视图的创建处理函数
  const handleCreateTodo = useCallback(async () => {
    if (onCreateTodo) {
      onCreateTodo();
    }
  }, [onCreateTodo]);

  const handleCreateEvent = useCallback(async () => {
    // 创建日历事件，预设选中的日期
    const initialData = {}

    // 如果有选中的日期，预设截止日期
    if (selectedDate) {
      // 格式化日期为 YYYY-MM-DD 格式
      const year = selectedDate.getFullYear()
      const month = String(selectedDate.getMonth() + 1).padStart(2, '0')
      const day = String(selectedDate.getDate()).padStart(2, '0')
      initialData.due_date = `${year}-${month}-${day}`
    }

    if (onCreateTodo) {
      onCreateTodo(initialData)
    }
  }, [selectedDate, onCreateTodo]);

  // 日历导航函数 - 遵循DRY原则的通用日期处理
  const createDateNavigationHandler = (dateTransform) => {
    return () => {
      if (calendarCurrentDate && onCalendarDateChange) {
        const newDate = dateTransform(calendarCurrentDate);
        onCalendarDateChange(newDate);
      }
    };
  };

  const goToPreviousMonth = createDateNavigationHandler(
    (date) => new Date(date.getFullYear(), date.getMonth() - 1, 1)
  );

  const goToNextMonth = createDateNavigationHandler(
    (date) => new Date(date.getFullYear(), date.getMonth() + 1, 1)
  );

  const goToToday = () => {
    const today = new Date();
    if (onCalendarDateChange) {
      onCalendarDateChange(today);
    }
    // 同时设置选中日期为今天
    if (onSelectedDateChange) {
      onSelectedDateChange(today);
    }
  };

  const calendarNavButtonSx = {
    borderRadius: '8px',
    color: 'text.secondary',
    '&:hover': {
      backgroundColor: 'action.hover',
      color: 'text.primary',
    }
  };

  const calendarTodayButtonSx = {
    ...calendarNavButtonSx,
    color: 'primary.main',
    ml: compact ? 0.25 : 0.5,
  };

  const renderCalendarNav = () => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: compact ? 0.5 : 1 }}>
      <Tooltip title={t('common.previous')}>
        <IconButton aria-label={t('common.previous')} onClick={goToPreviousMonth} size="small" sx={calendarNavButtonSx}>
          <ChevronLeft fontSize={compact ? 'small' : 'medium'} />
        </IconButton>
      </Tooltip>
      <Box sx={{ minWidth: compact ? 84 : 112, textAlign: 'center', px: compact ? 0.5 : 1, whiteSpace: 'nowrap', py: 0.5, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
        <Typography variant="body2" sx={{ fontWeight: 600, fontSize: compact ? '0.8125rem' : '0.875rem' }}>
          {calendarCurrentDate
            ? `${calendarCurrentDate.getFullYear()}年${calendarCurrentDate.getMonth() + 1}月`
            : t('sidebar.calendar')}
        </Typography>
      </Box>
      <Tooltip title={t('common.next')}>
        <IconButton aria-label={t('common.next')} onClick={goToNextMonth} size="small" sx={calendarNavButtonSx}>
          <ChevronRight fontSize={compact ? 'small' : 'medium'} />
        </IconButton>
      </Tooltip>
      <Tooltip title={t('common.today')}>
        <IconButton aria-label={t('common.today')} onClick={goToToday} size="small" color="primary" sx={calendarTodayButtonSx}>
          <Today fontSize={compact ? 'small' : 'medium'} />
        </IconButton>
      </Tooltip>
    </Box>
  );

  const handlePluginCommandExecute = async (command) => {
    if (!command) return
    const commandKey = `${command.pluginId}:${command.commandId}`
    try {
      setPluginCommandPending(commandKey)
      await executePluginCommand(command.pluginId, command.commandId)
    } catch (error) {
      console.error('执行插件命令失败:', error)
    } finally {
      setPluginCommandPending(null)
    }
  }

  const renderPluginCommandIcon = (command) =>
    getPluginCommandIcon(command, { fontSize: 'small', size: 20 })

  const handleTimelineScrollLatest = () => {
    window.dispatchEvent(new CustomEvent('timeline:scroll-latest'))
  }

  const viewConfig = useMemo(() => {
    if (widgetPageId) return {};
    switch (currentView) {
      case 'notes':
        return {
          createButtonText: showDeleted ? null : t('common.new'),
          createAction: handleCreateNote,
          showDeletedButton: true,
          showSidebarToggle: true,
          quickInputButton: !showDeleted // 启用快速输入按钮（回收站中隐藏）
        };
      case 'todo':
        return {
          createButtonText: t('common.new'),
          createAction: handleCreateTodo,
          showDeletedButton: false,
          showSidebarToggle: true,
          customButtons: [
            {
              type: 'viewToggle',
              label: t('toolbar.view'),
              position: 'center',
              options: [
                { value: 'quadrant', label: t('todos.quadrantView') },
                { value: 'focus', label: t('todos.focusView') }
              ]
            },
            {
              type: 'checkbox',
              label: t('todos.showCompleted'),
              position: 'left',
              key: 'showCompleted'
            }
          ],

        };
      case 'calendar':
        return {
          createButtonText: t('common.new'),
          createAction: handleCreateEvent,
          showDeletedButton: false,
          showSidebarToggle: true,
          customButtons: [
            {
              type: 'checkbox',
              label: t('todos.showCompleted'),
              key: 'showCompleted'
            },
            {
              type: 'calendarViewMode',
              position: 'right',
              options: [
                { value: 'todos', label: t('sidebar.calendarViewMode.todos'), compactLabel: t('sidebar.todos') },
                { value: 'notes', label: t('sidebar.calendarViewMode.notes'), compactLabel: t('sidebar.notes') },
                { value: 'focus', label: t('sidebar.calendarViewMode.focus'), compactLabel: language === 'en-US' ? 'Focus' : '专注' }
              ]
            }
          ]
        };
      case 'timeline':
        return {
          createButtonText: null,
          createAction: null,
          showDeletedButton: false,
          showSidebarToggle: true
        };
      case 'settings':
        return {
          createButtonText: null,
          createAction: null,
          showDeletedButton: false,
          showSidebarToggle: true
        };
      case 'plugins':
        return {
          createButtonText: null,
          createAction: null,
          showDeletedButton: false,
          showSidebarToggle: true
        };
      case 'profile':
        return {
          createButtonText: null,
          createAction: null,
          showDeletedButton: false,
          showSidebarToggle: false
        };
      case 'ai':
        return {
          createButtonText: '新对话',
          createAction: () => useStore.getState().aiNewChat(),
          showDeletedButton: false,
          showSidebarToggle: true
        };
      default:
        // 插件视图（如知识图谱）没有自己的"新建"语义，这里新建的是笔记，文案要说清楚
        return {
          createButtonText: t('common.newNote'),
          createAction: handleCreateNote,
          showDeletedButton: false,
          showSidebarToggle: true
        };
    }
  }, [currentView, widgetPageId, showDeleted, handleCreateNote, handleCreateTodo, handleCreateEvent, t, language]);

  const toolbarRef = useRef(null)
  const leftGroupRef = useRef(null)
  const centerGroupRef = useRef(null)
  const rightGroupRef = useRef(null)
  const [centerLeft, setCenterLeft] = useState(null)
  const hasCenterGroup = currentView === 'timeline' || Boolean(viewConfig.customButtons)

  useLayoutEffect(() => {
    if (!hasCenterGroup) return undefined
    const toolbar = toolbarRef.current
    const left = leftGroupRef.current
    const center = centerGroupRef.current
    const right = rightGroupRef.current

    const measure = () => {
      const windowCenter = window.innerWidth / 2
      const centerHalfWidth = center.getBoundingClientRect().width / 2
      const toolbarBounds = toolbar.getBoundingClientRect()
      const style = window.getComputedStyle(toolbar)
      const gap = parseFloat(style.columnGap)
      const rightStart = toolbarBounds.right - parseFloat(style.paddingRight) - right.getBoundingClientRect().width
      const fits = windowCenter - centerHalfWidth >= left.getBoundingClientRect().right + gap
        && windowCenter + centerHalfWidth <= rightStart - gap
      setCenterLeft(fits ? windowCenter - toolbarBounds.left : null)
    }

    measure()
    const observer = new ResizeObserver(measure)
    for (const group of [toolbar, left, center, right]) observer.observe(group)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [hasCenterGroup, currentView])

  return (
    <MuiToolbar
      ref={toolbarRef}
      disableGutters
      sx={(theme) => ({
        // 工具栏直接放在应用背景上，下面是面板
        backgroundColor: 'transparent',
        minHeight: '44px !important',
        width: '100%',
        px: 0.5,
        py: 0,
        gap: compact ? 0.5 : 1,
        flexWrap: 'nowrap',
        position: 'relative',
        '& :is(button, [role="button"], [role="radiogroup"], .flota-segmented, input)': {
          WebkitAppRegion: 'no-drag',
        },
        '& .MuiButton-root': { whiteSpace: 'nowrap' },
        '& .MuiIconButton-root': { minWidth: 32, minHeight: 32 },
        // 设了壁纸时，工具栏上没有底色的按钮垫一层轻玻璃，避免文字和图标融进壁纸
        ...(onWallpaper ? {
          // 分段控件的按钮不是 MuiButton，只给它的底座垫玻璃
          '& .flota-segmented': wallpaperControlGlassSx(theme),
          '& :is(.MuiIconButton-root, .MuiButton-text, .MuiButton-outlined)': {
            ...wallpaperControlGlassSx(theme),
            '&:hover': { backgroundColor: theme.palette.mode === 'dark' ? 'rgba(52,52,58,0.7)' : 'rgba(255,255,255,0.8)' },
          },
          '& :is(.MuiButton-text, .MuiButton-outlined)': { color: 'text.primary', borderColor: 'transparent' },
        } : {}),
      })}
    >
      {/* 左侧按钮组 */}
      <Box ref={leftGroupRef} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, flexShrink: widgetPageId ? 1 : 0 }}>
        {viewConfig.showSidebarToggle && (
          <Tooltip title={sidebarOpen ? '收起侧栏' : '展开侧栏'}>
            <IconButton
              size="small"
              onClick={onToggleSidebar}
              aria-label={sidebarOpen ? '收起侧栏' : '展开侧栏'}
            >
              {sidebarOpen ? <ChevronLeft fontSize="small" /> : <ChevronRight fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}

        {widgetPageId && <WidgetToolbarLeft widgetId={widgetPageId} />}

        {/* 通用新建按钮 */}
        {viewConfig.createButtonText && (
          <Tooltip title={viewConfig.createButtonText}>
            <Button
              variant="contained"
              size="small"
              startIcon={<AddIcon />}
              onClick={viewConfig.createAction}
              sx={TOOLBAR_PILL_SX}
            >
              {viewConfig.createButtonText}
            </Button>
          </Tooltip>
        )}

        {/* 回收站：批量操作放在工具栏，与笔记页「新建 / 随手记」同一种按钮；为空时置灰而不隐藏，避免工具栏跳动 */}
        {currentView === 'notes' && showDeleted && (
          <>
            <Button
              variant="contained"
              size="small"
              startIcon={<RestoreFromTrashRounded />}
              disabled={!deletedNotesCount}
              onClick={() => restoreAllTrash(useStore.getState().trashNotes)}
              sx={TOOLBAR_PILL_SX}
            >
              全部恢复
            </Button>
            <Button
              variant="outlined"
              size="small"
              startIcon={<DeleteSweepRounded />}
              disabled={!deletedNotesCount}
              onClick={() => emptyTrash(deletedNotesCount)}
              sx={TOOLBAR_PILL_SX}
            >
              清空回收站
            </Button>
          </>
        )}

        {/* 快速输入按钮（仅笔记视图） */}
        {viewConfig.quickInputButton && (
          <Tooltip title={t('toolbar.newNote')}>
            <Button
              variant="outlined"
              size="small"
              aria-label={t('toolbar.newNote')}
              startIcon={compact ? undefined : <EditNoteIcon />}
              onClick={handleQuickInput}
              sx={compact ? { ...TOOLBAR_PILL_SX, minWidth: 32, px: 0.5 } : TOOLBAR_PILL_SX}
            >
              {compact ? <EditNoteIcon fontSize="small" /> : t('toolbar.newNote')}
            </Button>
          </Tooltip>
        )}

        {/* 左侧区域的复选框（待办/日历视图） */}
        {viewConfig.customButtons && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, ml: compact ? 0.5 : 1.25 }}>
            {viewConfig.customButtons
              .filter(button => button.position === 'left' || (button.type === 'checkbox' && currentView === 'calendar'))
              .map((button, index) => {
                if (button.type === 'checkbox') {
                  const isCalendarView = currentView === 'calendar';
                  const checked = isCalendarView ? calendarShowCompleted : todoShowCompleted;
                  const onChange = isCalendarView ? onCalendarShowCompletedChange : onTodoShowCompletedChange;

                  const label = checked ? '隐藏已完成事项' : '显示已完成事项';
                  const Visibility = checked ? VisibilityIcon : VisibilityOffIcon;

                  return (
                    <Tooltip
                      key={index}
                      title={label}
                    >
                      <Button
                        variant="text"
                        disableRipple
                        aria-pressed={Boolean(checked)}
                        aria-label={label}
                        startIcon={compact ? undefined : <Visibility sx={{ fontSize: '17px !important' }} />}
                        onClick={() => onChange?.(!checked)}
                        sx={(theme) => ({
                          height: 30,
                          minHeight: 30,
                          minWidth: 0,
                          px: 1,
                          borderRadius: '10px',
                          border: '1px solid',
                          borderColor: checked
                            ? theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(22,22,24,0.09)'
                            : 'transparent',
                          bgcolor: checked
                            ? theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(22,22,24,0.045)'
                            : 'transparent',
                          color: checked ? 'text.primary' : 'text.secondary',
                          boxShadow: checked
                            ? theme.palette.mode === 'dark'
                              ? 'inset 0 1px 0 rgba(255,255,255,0.04)'
                              : '0 1px 3px rgba(22,22,24,0.045), inset 0 1px 0 rgba(255,255,255,0.65)'
                            : 'none',
                          textTransform: 'none',
                          fontSize: '0.8125rem',
                          fontWeight: 550,
                          whiteSpace: 'nowrap',
                          '& .MuiButton-startIcon': {
                            mr: 0.65,
                            ml: 0,
                            color: checked ? 'text.primary' : 'text.disabled',
                          },
                          '&:hover': {
                            bgcolor: theme.palette.mode === 'dark'
                              ? 'rgba(255,255,255,0.07)'
                              : 'rgba(22,22,24,0.05)',
                            color: 'text.primary',
                          },
                        })}
                      >
                        {compact ? <Visibility sx={{ fontSize: 17 }} /> : button.label}
                      </Button>
                    </Tooltip>
                  );
                }
                return null;
              })}
          </Box>
        )}
      </Box>



      {/* 居中区域：各页面的视图切换（待办视图、日历视图、时间轴范围）统一放在顶部栏正中 */}
      {hasCenterGroup && (
        <Box
          ref={centerGroupRef}
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1,
            mx: 'auto',
            flexShrink: 0,
            WebkitAppRegion: 'no-drag',
            ...(centerLeft !== null && {
              position: 'absolute',
              left: `${centerLeft}px`,
              top: '50%',
              transform: 'translate(-50%, -50%)',
              mx: 0,
              zIndex: 1
            })
          }}
        >
          {currentView === 'timeline' && (
            <SegmentedControl
              ariaLabel="时间范围"
              options={TIMELINE_RANGES}
              value={timelineFilter?.dateRange || 'all'}
              onChange={(value) => setTimelineFilter({ dateRange: value })}
            />
          )}
          {(viewConfig.customButtons || [])
            .filter(button =>
              (button.type === 'calendarViewMode' && button.position === 'right') ||
              (button.type === 'viewToggle' && button.position === 'center')
            )
            .map((button, index) => {
              if (button.type === 'calendarViewMode') {
                return (
                  <SegmentedControl
                    key={index}
                    ariaLabel="日历视图"
                    size={compact ? 'small' : 'medium'}
                    sx={compact ? { '& .MuiButtonBase-root': { px: 0.625 } } : undefined}
                    options={compact ? button.options.map(({ value, label, compactLabel }) => ({
                      value, label: compactLabel, tooltip: label
                    })) : button.options}
                    value={calendarViewMode || 'todos'}
                    onChange={(value) => onCalendarViewModeChange?.(value)}
                  />
                );
              }
              if (button.type === 'viewToggle') {
                return (
                  <SegmentedControl
                    key={index}
                    ariaLabel="待办视图"
                    options={button.options}
                    value={todoViewMode}
                    onChange={(value) => onTodoViewModeChange?.(value)}
                  />
                );
              }
              return null;
            })}
        </Box>
      )}

      <Box ref={rightGroupRef} sx={{
        display: 'flex',
        alignItems: 'center',
        flexShrink: 0,
        gap: 0.5,
        ml: 'auto',
        pr: 1,
        position: 'relative',
        '&:empty': { pr: 0 },
        '&:not(:empty)::after': {
          content: '""',
          position: 'absolute',
          right: 0,
          top: '50%',
          transform: 'translateY(-50%)',
          width: '1px',
          height: '20px',
          backgroundColor: (theme) => theme.palette.mode === 'dark'
            ? 'rgba(255,255,255,0.08)'
            : 'rgba(0,0,0,0.08)',
        }
      }}>
        {currentView === 'calendar' && renderCalendarNav()}
        {widgetPageId && <WidgetToolbarRight widgetId={widgetPageId} />}

        {currentView === 'todo' && (
          <Tooltip title="使用 FlotaAI 规划和拆解待办" placement="bottom">
            <IconButton
              size="small"
              color="primary"
              onClick={handleOpenTaskPlanning}
              aria-label="AI 任务规划"
            >
              <FlotaAIIcon sx={{ fontSize: 22 }} />
            </IconButton>
          </Tooltip>
        )}

        {currentView === 'timeline' && (
          <Button
            size="small"
            variant="outlined"
            onClick={handleTimelineScrollLatest}
            sx={{ height: 32, minHeight: 32, boxSizing: 'border-box', px: 1.25, mr: 0.5, fontSize: '0.8125rem' }}
          >
            最新
          </Button>
        )}
        {currentView === 'timeline' && (
          <>
            <PanelIconButton
              title="Flota 的消息"
              aria-haspopup="menu"
              aria-expanded={Boolean(assistantMenu)}
              onClick={(event) => {
                setAssistantPrefs(readPrefs(localStorage))
                setAssistantMenu(event.currentTarget)
              }}
            >
              <AutoAwesome />
            </PanelIconButton>
            <Menu anchorEl={assistantMenu} open={Boolean(assistantMenu)} onClose={() => setAssistantMenu(null)}>
              {ASSISTANT_OPTIONS.map(([key, label]) => (
                <MenuItem key={key} role="menuitemcheckbox" aria-checked={assistantPrefs[key]} onClick={() => toggleAssistantPref(key)}>
                  <ListItemText>{label}</ListItemText>
                  <Switch size="small" checked={assistantPrefs[key]} tabIndex={-1} aria-hidden sx={{ ml: 1, pointerEvents: 'none' }} />
                </MenuItem>
              ))}
            </Menu>
          </>
        )}

        {/* 插件命令按钮 */}
        {[
          { view: 'notes', commands: showDeleted ? [] : noteToolbarCommands },
          { view: 'todo', commands: todoToolbarCommands },
        ].map(({ view, commands }) =>
          currentView === view && commands.length > 0 && (
            <Box key={view} sx={{ display: 'flex', alignItems: 'center', gap: 0.375, mr: 0.375 }}>
              {commands.map((command) => {
                const commandKey = `${command.pluginId}:${command.commandId}`
                const baseLabel = command.description || command.title || command.commandId
                const shortcutHint =
                  command?.shortcutBinding?.currentKey ||
                  command?.shortcutBinding?.defaultKey ||
                  (typeof command?.shortcut === 'string'
                    ? command.shortcut
                    : command?.shortcut?.default || '')
                const tooltipText = shortcutHint ? `${baseLabel} (${shortcutHint})` : baseLabel
                return (
                  <Tooltip key={commandKey} title={tooltipText} placement="bottom">
                    <span>
                      <IconButton
                        size="small"
                        color="primary"
                        onClick={() => handlePluginCommandExecute(command)}
                        disabled={pluginCommandPending === commandKey}
                        aria-label={command.title}
                        sx={{ '&.Mui-disabled': { opacity: 0.35 } }}
                      >
                        {renderPluginCommandIcon(command)}
                      </IconButton>
                    </span>
                  </Tooltip>
                )
              })}
            </Box>
          )
        )}

        {/* 视图特定的右侧按钮 */}
        {viewConfig.rightButtons && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mr: 0.5 }}>
            {viewConfig.rightButtons.map((button, index) => {
              if (button.type === 'sortMenu') {
                return (
                  <DropdownMenu
                    key={index}
                    icon={<button.icon />}
                    tooltip={button.label}
                    options={button.options}
                    selectedValue={todoSortBy}
                    onSelect={onTodoSortByChange}
                  />
                );
              }
              return null;
            })}
          </Box>
        )}

        {currentView === 'notes' && showDeleted && (
          <Tooltip title="回收站设置">
            <Button
              variant="text"
              size="small"
              onClick={openTrashSettings}
              sx={{ height: '30px', minHeight: '30px', px: 1.25, borderRadius: '10px', fontSize: '0.75rem', fontWeight: 400, color: 'text.secondary' }}
            >
              {deletedNotesCount ? `${deletedNotesCount} 篇 · ` : ''}{trashPolicyDays ? `删除 ${trashPolicyDays} 天后自动清除` : '不自动清除'}
            </Button>
          </Tooltip>
        )}

        {/* 回收站按钮 - 仅在笔记视图显示 */}
        {viewConfig.showDeletedButton && (
          <Tooltip title={showDeleted ? '返回笔记' : `回收站${deletedNotesCount ? `（${deletedNotesCount}）` : ''}`}>
            <IconButton size="small" onClick={onToggleDeleted} aria-label={showDeleted ? '返回笔记' : '回收站'} aria-pressed={Boolean(showDeleted)} color={showDeleted ? 'primary' : 'default'}>
              {/* 只显示小圆点：数字徽标会让人误以为是未读消息 */}
              <Badge variant="dot" invisible={showDeleted || !deletedNotesCount} color="default"
                sx={{ '& .MuiBadge-dot': { bgcolor: 'text.disabled', minWidth: 6, height: 6 } }}>
                {showDeleted ? <NotesBackIcon fontSize="small" /> : <DeleteIcon fontSize="small" />}
              </Badge>
            </IconButton>
          </Tooltip>
        )}

      </Box>
    </MuiToolbar>
  )
}

export default Toolbar
