import { tr } from '../../utils/tr.ts'
import { useMemo, useState, useCallback } from 'react'
import {
  Box,
  IconButton,
  Typography,
  Button,
  Tooltip,
  Badge,
  Menu,
  MenuItem,
  ListItemText,
  ListSubheader,
  Switch,
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import {
  Add as AddIcon,
  CheckCircle,
  CheckCircleOutlineRounded,
  DeleteOutlined as DeleteIcon,
  Tune,
  ChevronLeft,
  ChevronRight,
  EditNote as EditNoteIcon,
  EventRounded,
  RestoreFromTrashRounded,
  DeleteSweepRounded
} from '../common/AppIcons'
import { openTrashSettings, useTrashActions } from '../notes/TrashView'
import { useStore } from '../../store/useStore'
import { useWidgetStore, parseWidgetViewId } from '../../store/useWidgetStore'
import { WidgetToolbarLeft, WidgetToolbarRight } from '../widgets/WidgetToolbar'
import { useShallow } from 'zustand/react/shallow'
import { executePluginCommand } from '../../api/pluginAPI'
import { getPluginCommandIcon } from '../../utils/pluginCommandUtils.tsx'
import SegmentedControl from '../common/SegmentedControl'
import PanelIconButton from '../common/PanelIconButton'
import TitleBar, { windowToolSx } from './TitleBar'
import { effectivePace, PACE_NOTES, PACE_OPTIONS, readHintState, readPrefs, setHintPace, writePrefs } from '../../utils/timelineAssistant.ts'
import { t } from '../../utils/i18n'

// 工具栏左侧的文字按钮（新建、随手记、回收站的全部恢复 / 清空）统一尺寸
const TIMELINE_RANGES = [
  { value: 'all', label: tr('全部') },
  { value: 'today', label: tr('今天') },
  { value: 'week', label: tr('本周') },
  { value: 'month', label: tr('本月') },
]

const ASSISTANT_OPTIONS = [
  ['due', tr('今天要处理的')],
  ['followUps', tr('笔记里的事')],
  ['weekly', tr('上周小结')],
]
const PROACTIVE_OPTIONS = [
  ['reply', tr('记下后给看法')],
  ['evening', tr('晚间回顾')],
  ['finding', tr('每周发现')],
]

const TOOLBAR_PILL_SX = {
  height: '30px',
  minHeight: '30px',
  px: 1.25,
  borderRadius: '10px',
  fontSize: '0.8125rem',
}

interface ToolbarProps {
  showDeleted?: boolean
  onToggleDeleted?: () => void
  currentView: string
  todoViewMode?: string
  onTodoViewModeChange?: (mode: any) => void
  todoShowCompleted?: boolean
  onTodoShowCompletedChange?: (value: boolean) => void
  onCreateTodo?: (initialData?: { due_date?: string }) => void
  sidebarToggle?: { open: boolean; onToggle: () => void } | null
  multiSelectToolbar?: React.ReactNode
  // 日历相关的props
  calendarCurrentDate?: Date
  onCalendarDateChange?: (date: Date) => void
  calendarShowCompleted?: boolean
  onCalendarShowCompletedChange?: (value: boolean) => void
  onSelectedDateChange?: (date: Date | null) => void
  selectedDate?: Date | null
  calendarViewMode?: string
  onCalendarViewModeChange?: (mode: any) => void
}

const Toolbar = ({
  showDeleted,
  onToggleDeleted,
  currentView,
  todoViewMode,
  onTodoViewModeChange,
  todoShowCompleted,
  onTodoShowCompletedChange,
  onCreateTodo,
  sidebarToggle,
  multiSelectToolbar,
  // 日历相关的props
  calendarCurrentDate,
  onCalendarDateChange,
  calendarShowCompleted,
  onCalendarShowCompletedChange,
  onSelectedDateChange,
  selectedDate,
  calendarViewMode,
  onCalendarViewModeChange
}: ToolbarProps) => {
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
  const widgetTitle = useWidgetStore((state) => {
    const widgetId = parseWidgetViewId(currentView)
    return widgetId ? state.widgets.find((widget) => widget.id === widgetId)?.name || tr('组件') : null
  })
  const timelineFilter = useStore((state) => state.timelineFilter)
  const [assistantMenu, setAssistantMenu] = useState(null)
  const [assistantPrefs, setAssistantPrefs] = useState(() => readPrefs(localStorage))
  const changeAssistantPref = (key, pace) => {
    setAssistantPrefs(setHintPace(localStorage, key, pace))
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
    aiNewChat({ title: tr('任务规划'), mode: 'task-planning' })
    setAiCommandCenterOpen(true)
  }, [aiNewChat, setAiCommandCenterOpen])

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
    const initialData: { due_date?: string } = {}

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
    borderRadius: '7px',
    color: 'text.secondary',
    '&:hover': {
      backgroundColor: 'action.hover',
      color: 'text.primary',
    }
  };


  /** 日历导航按钮组 */
  const CalendarNavButtons = ({ button }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
      <Tooltip title={tr('上一月')}>
        <IconButton aria-label={tr('上一月')} onClick={goToPreviousMonth} size="small" sx={calendarNavButtonSx}>
          <ChevronLeft />
        </IconButton>
      </Tooltip>
      <Box sx={{ minWidth: 112, '@container (max-width: 950px)': { minWidth: 0 }, textAlign: 'center', px: 1, py: 0.5, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
        <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.875rem' }}>
          {button.currentDate
            ? tr('{0}年{1}月', button.currentDate.getFullYear(), button.currentDate.getMonth() + 1)
            : t('sidebar.calendar')}
        </Typography>
      </Box>
      <Tooltip title={tr('下一月')}>
        <IconButton aria-label={tr('下一月')} onClick={goToNextMonth} size="small" sx={calendarNavButtonSx}>
          <ChevronRight />
        </IconButton>
      </Tooltip>
      <Button variant="outlined" size="small" onClick={goToToday} sx={TOOLBAR_PILL_SX}>
        {t('common.today')}
      </Button>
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

  // 根据当前视图获取标题和新建按钮文本
  const viewConfig = useMemo(() => {
    // 组件主页：只显示组件名，新建实例等操作在页面内
    if (widgetTitle) {
      return { title: widgetTitle, createButtonText: null, createAction: null, showDeletedButton: false };
    }
    switch (currentView) {
      case 'notes':
        return {
          title: 'Flota',
          createButtonText: showDeleted ? null : t('common.new'),
          createAction: handleCreateNote,
          showDeletedButton: true,
          quickInputButton: !showDeleted // 启用快速输入按钮（回收站中隐藏）
        };
      case 'todo':
        return {
          title: t('sidebar.todos'),
          createButtonText: t('common.new'),
          createAction: handleCreateTodo,
          showDeletedButton: false,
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
              label: tr('已完成'),
              position: 'left',
              key: 'showCompleted'
            }
          ],

        };
      case 'calendar':
        return {
          title: t('sidebar.calendar'),
          createButtonText: t('common.new'),
          createAction: handleCreateEvent,
          showDeletedButton: false,
          customButtons: [
            {
              type: 'calendarNavigation',
              currentDate: calendarCurrentDate
            },
            {
              type: 'checkbox',
              label: tr('已完成'),
              key: 'showCompleted'
            },
            {
              type: 'calendarViewMode',
              position: 'right',
              options: [
                { value: 'todos', label: t('sidebar.calendarViewMode.todos') },
                { value: 'notes', label: t('sidebar.calendarViewMode.notes') },
                { value: 'focus', label: t('sidebar.calendarViewMode.focus') }
              ]
            }
          ]
        };
      case 'ai':
        return { createButtonText: t('common.new'), createTooltip: tr('新对话'), createAction: () => { aiNewChat(); window.dispatchEvent(new CustomEvent('ai:focus-input')) } };
      case 'profile':
      case 'vault':
      case 'settings':
      case 'plugins':
        return {};
      case 'timeline':
        return {
          title: tr('时间轴'),
          createButtonText: null,
          createAction: null,
          showDeletedButton: false
        };
      default:
        return {
          title: 'Flota',
          createButtonText: t('common.new'),
          createTooltip: t('common.newNote'),
          createAction: handleCreateNote,
          showDeletedButton: false
        };
    }
  }, [currentView, widgetTitle, showDeleted, todoViewMode, calendarShowCompleted, calendarCurrentDate, calendarViewMode, aiNewChat,
      handleCreateNote, handleCreateTodo, handleCreateEvent, handleQuickInput,
      onTodoViewModeChange, onTodoShowCompletedChange, onCalendarShowCompletedChange, onCalendarViewModeChange, t]);

  const hasLeftActions = Boolean(widgetPageId || viewConfig.createButtonText || viewConfig.showDeletedButton ||
    viewConfig.customButtons?.some((button) => button.type === 'checkbox') || multiSelectToolbar)

  const left = hasLeftActions ? multiSelectToolbar || (
    <>
      {widgetPageId && <WidgetToolbarLeft widgetId={widgetPageId} />}

      {/* 通用新建按钮 */}
      {viewConfig.createButtonText && (
        <Tooltip title={viewConfig.createTooltip || viewConfig.createButtonText}>
          <Button
            variant="contained"
            size="small"
            startIcon={<AddIcon />}
            onClick={viewConfig.createAction}
            aria-label={viewConfig.createTooltip || viewConfig.createButtonText}
            className="titlebar-create"
            sx={TOOLBAR_PILL_SX}
          >
            <span className="titlebar-label">{viewConfig.createButtonText}</span>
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
          >{tr('全部恢复')}</Button>
          <Button
            variant="outlined"
            size="small"
            startIcon={<DeleteSweepRounded />}
            disabled={!deletedNotesCount}
            onClick={() => emptyTrash(deletedNotesCount)}
            sx={TOOLBAR_PILL_SX}
          >{tr('清空回收站')}</Button>
        </>
      )}

      {/* 快速输入按钮（仅笔记视图） */}
      {viewConfig.quickInputButton && (
        <Tooltip title={t('toolbar.newNote')}>
          <Button
            variant="outlined"
            size="small"
            startIcon={<EditNoteIcon />}
            onClick={handleQuickInput}
            aria-label={t('toolbar.newNote')}
            className="titlebar-optional-label"
            sx={TOOLBAR_PILL_SX}
          >
            <span className="titlebar-label">{t('toolbar.newNote')}</span>
          </Button>
        </Tooltip>
      )}

      {/* 回收站按钮 - 仅在笔记视图显示 */}
      {viewConfig.showDeletedButton && (
        <PanelIconButton
          title={tr('回收站')}
          aria-pressed={Boolean(showDeleted)}
          onClick={onToggleDeleted}
          sx={(theme) => windowToolSx(theme, showDeleted)}
        >
          <Badge variant="dot" invisible={showDeleted || !deletedNotesCount} color="primary"
            sx={{ '& .MuiBadge-dot': { minWidth: 5, height: 5, right: 1, top: 2 } }}>
            <DeleteIcon sx={{ fontSize: '16px !important' }} />
          </Badge>
        </PanelIconButton>
      )}

      {/* 左侧区域的复选框（待办/日历视图） */}
      {viewConfig.customButtons && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {viewConfig.customButtons
            .filter(button => button.position === 'left' || (button.type === 'checkbox' && currentView === 'calendar'))
            .map((button, index) => {
              if (button.type === 'checkbox') {
                const isCalendarView = currentView === 'calendar';
                const checked = isCalendarView ? calendarShowCompleted : todoShowCompleted;
                const onChange = isCalendarView ? onCalendarShowCompletedChange : onTodoShowCompletedChange;
                const toggleTitle = checked ? tr('隐藏已完成的待办') : tr('显示已完成的待办');

                return (
                  <Tooltip
                    key={index}
                    title={toggleTitle}
                  >
                    <Button
                      variant="text"
                      disableRipple
                      aria-label={toggleTitle}
                      aria-pressed={Boolean(checked)}
                      className="titlebar-optional-label"
                      startIcon={checked
                        ? <CheckCircle sx={{ fontSize: '16px !important' }} />
                        : <CheckCircleOutlineRounded sx={{ fontSize: '16px !important' }} />}
                      onClick={() => onChange?.(!checked)}
                      sx={(theme) => {
                        const isDark = theme.palette.mode === 'dark';
                        return {
                          height: 30,
                          minHeight: 30,
                          minWidth: 0,
                          px: 1.125,
                          borderRadius: '10px',
                          border: 'none',
                          bgcolor: checked
                            ? alpha(theme.palette.primary.main, isDark ? 0.16 : 0.1)
                            : 'transparent',
                          color: checked ? 'primary.main' : 'text.secondary',
                          boxShadow: 'none',
                          textTransform: 'none',
                          fontSize: '0.8125rem',
                          fontWeight: checked ? 600 : 500,
                          whiteSpace: 'nowrap',
                          transition: 'none',
                          '& .MuiButton-startIcon': {
                            mr: 0.625,
                            ml: 0,
                            color: 'inherit',
                          },
                          '&:hover': {
                            bgcolor: checked
                              ? alpha(theme.palette.primary.main, isDark ? 0.22 : 0.15)
                              : theme.palette.action.hover,
                            color: checked ? 'primary.main' : 'text.primary',
                          },
                        };
                      }}
                    >
                      <span className="titlebar-label">{button.label}</span>
                    </Button>
                  </Tooltip>
                );
              }
              return null;
            })}
        </Box>
      )}
    </>
  ) : null

  const center = !multiSelectToolbar && (viewConfig.customButtons || currentView === 'timeline') ? (
    <>
      {currentView === 'timeline' && (
        <SegmentedControl
          ariaLabel={tr('时间范围')}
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
                ariaLabel={tr('日历视图')}
                options={button.options}
                value={calendarViewMode || 'todos'}
                onChange={(value) => onCalendarViewModeChange?.(value)}
              />
            );
          }
          if (button.type === 'viewToggle') {
            return (
              <SegmentedControl
                key={index}
                ariaLabel={tr('待办视图')}
                options={button.options}
                value={todoViewMode}
                onChange={(value) => onTodoViewModeChange?.(value)}
              />
            );
          }
          return null;
        })}
    </>
  ) : null

  const right = (
    <>
        {currentView === 'calendar' && viewConfig.customButtons
        .filter(button => button.type === 'calendarNavigation')
        .map((button) => <CalendarNavButtons key={button.type} button={button} />)}

      {widgetPageId && <WidgetToolbarRight widgetId={widgetPageId} />}

      {currentView === 'todo' && (
        <Tooltip title={tr('使用 FlotaAI 规划和拆解待办')} placement="bottom">
          <Button
            size="small"
            variant="outlined"
            startIcon={<EventRounded sx={{ fontSize: '16px !important' }} />}
            onClick={handleOpenTaskPlanning}
            aria-label={tr('AI 任务规划')}
            className="titlebar-optional-label"
            sx={TOOLBAR_PILL_SX}
          >
            <span className="titlebar-label">{tr('规划')}</span>
          </Button>
        </Tooltip>
      )}

      {currentView === 'timeline' && (
        <Button
          size="small"
          variant="outlined"
          onClick={handleTimelineScrollLatest}
          sx={TOOLBAR_PILL_SX}
        >{tr('最新')}</Button>
      )}
      {currentView === 'timeline' && (
        <>
          <PanelIconButton
            title={tr('Flota 的消息')}
            aria-haspopup="menu"
            aria-expanded={Boolean(assistantMenu)}
            sx={{ borderRadius: '7px' }}
            onClick={(event) => {
              setAssistantPrefs(readPrefs(localStorage))
              setAssistantMenu(event.currentTarget)
            }}
          >
            <Tune />
          </PanelIconButton>
          <Menu anchorEl={assistantMenu} open={Boolean(assistantMenu)} onClose={() => setAssistantMenu(null)}>
            {[[tr('主动式 AI · 用你配置的 AI'), PROACTIVE_OPTIONS], [tr('时间轴提醒 · 只在本机整理'), ASSISTANT_OPTIONS]].flatMap(([title, options], section) => [
              <ListSubheader key={title} disableSticky sx={{ px: 1.5, lineHeight: '28px', fontSize: 12, bgcolor: 'transparent', mt: section ? 0.5 : 0 }}>{title}</ListSubheader>,
              ...options.flatMap(([key, label]) => [
              <Box key={key} sx={{ px: 1.5, py: 0.75, display: 'flex', alignItems: 'center', gap: 2 }}>
                <ListItemText secondary={PACE_NOTES[key][effectivePace(assistantPrefs, readHintState(localStorage), key)]}>{label}</ListItemText>
                <SegmentedControl size="small" aria-label={label} options={PACE_OPTIONS}
                  value={effectivePace(assistantPrefs, readHintState(localStorage), key)}
                  onChange={(pace) => changeAssistantPref(key, pace)} />
              </Box>,
              key === 'reply' && (
                <Box key="history" sx={{ px: 1.5, py: 0.75, display: 'flex', alignItems: 'center', gap: 2 }}>
                  <ListItemText sx={{ maxWidth: 300 }} secondary={tr('把最多 4 条相关旧笔记的片段和近期待办一起发送，才看得出前后矛盾和时间冲突')}>{tr('结合以前的记录')}</ListItemText>
                  <Switch size="small" sx={{ ml: 'auto' }} checked={assistantPrefs.useHistory} slotProps={{ input: { 'aria-label': tr('结合以前的记录') } }}
                    onChange={(event) => {
                      setAssistantPrefs(writePrefs(localStorage, { useHistory: event.target.checked }))
                      window.dispatchEvent(new CustomEvent('timeline:assistant-prefs'))
                    }} />
                </Box>
              ),
            ])])}
          </Menu>
        </>
      )}

      {/* 插件命令按钮 */}
      {[
        { view: 'notes', commands: showDeleted ? [] : noteToolbarCommands },
        { view: 'todo', commands: todoToolbarCommands },
      ].map(({ view, commands }) =>
        currentView === view && commands.length > 0 && (
          <Box key={view} sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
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
                      sx={{ borderRadius: '7px', '&.Mui-disabled': { opacity: 0.35 } }}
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

      {currentView === 'notes' && showDeleted && (
        <Tooltip title={tr('回收站设置')}>
          <Button
            variant="text"
            size="small"
            onClick={openTrashSettings}
            sx={{ height: '30px', minHeight: '30px', px: 1.25, borderRadius: '10px', fontSize: '0.75rem', fontWeight: 400, color: 'text.secondary' }}
          >
            {deletedNotesCount ? tr('{0} 篇 · ', deletedNotesCount) : ''}{trashPolicyDays ? tr('删除 {0} 天后自动清除', trashPolicyDays) : tr('不自动清除')}
          </Button>
        </Tooltip>
      )}
    </>
  )

  return <TitleBar sidebarToggle={sidebarToggle} left={left} center={center} right={right}
    hidePageTitle={Boolean(multiSelectToolbar)} onWallpaper={onWallpaper} />
}

export default Toolbar
