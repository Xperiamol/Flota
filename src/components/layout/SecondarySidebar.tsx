import { tr, locale } from '../../utils/tr.ts'
import { releasePopoverFocus } from '../../utils/popoverFocus'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  useTheme,
  Typography,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Chip,
  ListItemIcon,
  IconButton,
  Checkbox,
  Menu,
  MenuItem,
  TextField,
  InputAdornment,
  Divider,
  alpha
} from '@mui/material';
import {
  Settings as SettingsIcon,
  Palette as PaletteIcon,
  GetApp as ImportIcon,
  Keyboard as KeyboardIcon,
  Cloud as CloudIcon,
  Memory as MemoryIcon,
  Wifi as WifiIcon,
  Info as InfoIcon,
  Mic as STTIcon,
  Code as CodeIcon,
  EditNote as EditNoteIcon,
  DeleteOutline as DeleteIcon,
  SelectAll as SelectAllIcon,
  Search as SearchIcon,
  Close as CloseIcon,
  Notes as NotesIcon,
  AddTask as AddTaskIcon,
  Brush as WhiteboardIcon,
  RestartAlt as ResetIcon,
  BookmarkBorder,
  FolderOpenRounded,
  TaskAltRounded,
  PhoneAndroidRounded,
  WidgetsRounded,
} from '../common/AppIcons';
import FlotaAIIcon from '../common/FlotaAIIcon';
import FilterChip from '../filters/FilterChip';
import { getTagColor } from '../../utils/tagUtils';
import { useStore } from '../../store/useStore';
import NoteList from '../notes/NoteList';
import PanelIconButton from '../common/PanelIconButton';
import SettingsSearch from '../settings/SettingsSearch';
import { SETTINGS_GROUPS } from '../settings/settingsCategories';
import { TrashList } from '../notes/TrashView';
import CalendarNotesPanel from '../notes/CalendarNotesPanel';
import TodoList from '../todos/TodoList';
import MyDayPanel from '../todos/MyDayPanel';
import { t } from '../../utils/i18n';
import { messageText } from '../../utils/aiCore/messageModel';
import { confirmAction } from '../../utils/notify';
import { LIST_SEARCH_TOP, listSearchFieldSx } from '../../styles/listSearch';
import { compactGlassPanelSx, thinScrollbarSx } from '../../styles/commonStyles';
import SegmentedControl from '../common/SegmentedControl';
import { PANE_GAP, liquidGlassSx, usePaneOpacity } from '../../styles/paneStyles';

const DEFAULT_TIMELINE_TYPES = ['note', 'whiteboard', 'todo'];

const normalizeTimelineTypes = (types) => {
  if (!Array.isArray(types) || types.length === 0) return DEFAULT_TIMELINE_TYPES;
  const raw = new Set(types);
  if (raw.has('note') && raw.has('todo') && raw.has('voice')) return DEFAULT_TIMELINE_TYPES;

  const next = [];
  if (raw.has('note') || raw.has('voice')) next.push('note');
  if (raw.has('whiteboard')) next.push('whiteboard');
  if (raw.has('todo')) next.push('todo');
  return next.length ? next : DEFAULT_TIMELINE_TYPES;
};

const isDefaultTimelineTypes = (types) => {
  const normalized = normalizeTimelineTypes(types);
  return DEFAULT_TIMELINE_TYPES.every((type) => normalized.includes(type)) && normalized.length === DEFAULT_TIMELINE_TYPES.length;
};

const sidebarScrollableListSx = {
  ...thinScrollbarSx,
  flex: 1,
  pr: '4px',
  mr: '-10px',
};

const compactPanelSx = compactGlassPanelSx;

const compactSectionLabelSx = {
  mb: 0.75,
  color: 'text.secondary',
  fontSize: 12,
  fontWeight: 700,
  lineHeight: 1.2
};

const SIDEBAR_WIDTH_KEY = 'flota.secondarySidebar.width';
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 560;

const clampSidebarWidth = (value, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(n)));
};

interface SecondarySidebarProps {
  open: boolean
  overlay?: boolean
  width?: number
  onClose?: () => void
  onTodoSelect?: (todo: any) => void
  onViewModeChange?: (mode: any) => void
  onShowCompletedChange?: (value: any) => void
  viewMode?: string
  showCompleted?: boolean
  onMultiSelectChange?: (value: any) => void
  onMultiSelectRefChange?: (ref: any) => void
  todoRefreshTrigger?: any
  todoSortBy?: string
  onTodoSortByChange?: (sortBy: any) => void
  showDeleted?: boolean
  selectedDate?: Date | null
  calendarRefreshTrigger?: any
  onTodoUpdated?: (todo?: any) => void
  calendarViewMode?: string
}

const SecondarySidebar = ({ open, overlay = false, width = 304, onTodoSelect, onViewModeChange, onShowCompletedChange, viewMode, showCompleted, onMultiSelectChange, onMultiSelectRefChange, todoRefreshTrigger, todoSortBy, onTodoSortByChange, showDeleted, selectedDate, calendarRefreshTrigger, onTodoUpdated, calendarViewMode = 'todos' }: SecondarySidebarProps) => {
  const theme = useTheme();
  const [timelineTagSearch, setTimelineTagSearch] = useState('');
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
      return saved != null ? clampSidebarWidth(saved, width) : width;
    } catch (_) {
      return width;
    }
  });
  const containerRef = useRef(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  useEffect(() => {
    const parent = containerRef.current?.parentElement;
    if (!parent) return;
    const update = () => setAvailableWidth(parent.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  // 只限制显示宽度，不改写用户拖动保存的宽度，拉宽窗口后可恢复。
  const widthLimit = availableWidth > 0
    ? Math.max(SIDEBAR_MIN_WIDTH, availableWidth - (overlay ? 48 : 480) - PANE_GAP)
    : SIDEBAR_MAX_WIDTH;
  const displayedWidth = Math.min(sidebarWidth, widthLimit);
  const [resizing, setResizing] = useState(false);
  const resizeStateRef = useRef(null);

  const handleResizeStart = useCallback((event) => {
    event.preventDefault();
    resizeStateRef.current = { startX: event.clientX, startWidth: displayedWidth };
    setResizing(true);
  }, [displayedWidth]);

  useEffect(() => {
    if (!resizing) return undefined;
    const handleMove = (event) => {
      const state = resizeStateRef.current;
      if (!state) return;
      const next = clampSidebarWidth(state.startWidth + (event.clientX - state.startX), sidebarWidth);
      setSidebarWidth(next);
    };
    const handleUp = () => {
      setResizing(false);
      resizeStateRef.current = null;
      setSidebarWidth((current) => {
        try { window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(current)); } catch (_) { /* ignore */ }
        return current;
      });
    };
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
    };
  }, [resizing, sidebarWidth]);
  const currentView = useStore((state) => state.currentView);
  const pluginStoreFilters = useStore((state) => state.pluginStoreFilters);
  const pluginStoreCategories = useStore((state) => state.pluginStoreCategories);
  const setPluginStoreCategory = useStore((state) => state.setPluginStoreCategory);
  const setPluginStoreTab = useStore((state) => state.setPluginStoreTab);
  const setPluginStoreType = useStore((state) => state.setPluginStoreType);
  const settingsTabValue = useStore((state) => state.settingsTabValue);
  const setSettingsTabValue = useStore((state) => state.setSettingsTabValue);
  const aiConversations = useStore((state) => state.aiConversations);
  const aiActiveConvId = useStore((state) => state.aiActiveConvId);
  const aiSwitchConv = useStore((state) => state.aiSwitchConv);
  const aiDeleteConv = useStore((state) => state.aiDeleteConv);
  // 对话删掉就是删文件，撤销不了，先问一句
  const confirmDeleteConv = async (conv) => {
    const accepted = await confirmAction({
      title: tr('删除对话'),
      message: tr('「{0}」删除后无法找回。', conv.title || tr('新对话')),
      confirmText: tr('删除'),
      danger: true,
    });
    if (accepted) aiDeleteConv(conv.id);
  };
  const aiNewChat = useStore((state) => state.aiNewChat);
  const selectedNoteId = useStore((state) => state.selectedNoteId);
  const aiNoteConversationMap = useStore((state) => state.aiNoteConversationMap);
  // 列表高亮必须与对话正文（AIChatView）用同一个"当前对话"公式，否则会出现
  // "高亮的是 A、正文显示的是 B"的错位——这正是 AI 功能页列表切换的 bug 根源。
  // 浮窗没有列表所以从不暴露此错位。
  const aiCurrentConvId = selectedNoteId != null
    ? (aiNoteConversationMap?.[String(selectedNoteId)] || null)
    : (aiActiveConvId || null);
  const notesAll = useStore((state) => state.notes);
  const timelineFilter = useStore((state) => state.timelineFilter);
  const setTimelineFilter = useStore((state) => state.setTimelineFilter);
  const toggleTimelineType = useStore((state) => state.toggleTimelineType);
  const toggleTimelineTag = useStore((state) => state.toggleTimelineTag);
  const resetTimelineFilter = useStore((state) => state.resetTimelineFilter);
  const [aiQuery, setAiQuery] = useState('');
  const visibleConversations = useMemo(() => {
    const query = aiQuery.trim().toLowerCase();
    if (!query) return aiConversations;
    return aiConversations.filter((conv) => (conv.title || '').toLowerCase().includes(query)
      || (conv.messages || []).some((message) => messageText(message.content).toLowerCase().includes(query)));
  }, [aiConversations, aiQuery]);
  const [aiContextMenu, setAiContextMenu] = useState(null);
  const [aiMultiSelectMode, setAiMultiSelectMode] = useState(false);
  const [aiSelectedConvIds, setAiSelectedConvIds] = useState([]);

  // 侧栏条目：选中只用浅底色 + 主色文字，不加描边
  const sidebarItemSx = (active = false) => ({
    borderRadius: 1,
    // 选中底色与分组标题、搜索框左边对齐
    mx: 0,
    my: 0.25,
    px: 1,
    py: 0.25,
    minHeight: 34,
    color: active ? 'primary.main' : 'text.primary',
    bgcolor: active
      ? (theme) => alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.16 : 0.1)
      : 'transparent',
    transition: 'background-color 150ms ease, color 150ms ease',
    '&:hover': {
      bgcolor: active
        ? (theme) => alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.2 : 0.13)
        : 'action.hover',
    },
    '&.Mui-selected, &.Mui-selected:hover': {
      bgcolor: (theme) => alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.16 : 0.1),
    },
    '& .MuiListItemText-root': {
      my: 0
    },
    '& .MuiSvgIcon-root': {
      fontSize: 18
    }
  });

  const handleAiContextMenu = (event, conv) => {
    event.preventDefault();
    setAiContextMenu({
      mouseX: event.clientX + 2,
      mouseY: event.clientY - 6,
      conv
    });
  };

  const closeAiContextMenu = () => {
    releasePopoverFocus();
    setAiContextMenu(null);
  };

  const toggleAiSelected = (id) => {
    setAiSelectedConvIds((prev) => (
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    ));
  };

  const enterAiMultiSelectMode = (id) => {
    setAiMultiSelectMode(true);
    setAiSelectedConvIds(id ? [id] : []);
  };

  const exitAiMultiSelectMode = () => {
    setAiMultiSelectMode(false);
    setAiSelectedConvIds([]);
  };

  const clearSharedMultiSelectBridge = useCallback(() => {
    onMultiSelectChange?.({
      isActive: false,
      selectedIds: [],
      selectedCount: 0,
      totalCount: 0,
      itemType: ''
    });
    onMultiSelectRefChange?.(null);
  }, [onMultiSelectChange, onMultiSelectRefChange]);

  // 将 AI 多选状态桥接给 App 顶层 MultiSelectToolbar
  useEffect(() => {
    if (currentView !== 'ai') {
      if (aiMultiSelectMode || aiSelectedConvIds.length > 0) {
        setAiMultiSelectMode(false);
        setAiSelectedConvIds([]);
      }
      clearSharedMultiSelectBridge();
      return;
    }

    onMultiSelectChange?.({
      isActive: aiMultiSelectMode,
      selectedIds: aiSelectedConvIds,
      selectedCount: aiSelectedConvIds.length,
      totalCount: visibleConversations.length,
      itemType: 'AI对话'
    });

    if (!aiMultiSelectMode) {
      onMultiSelectRefChange?.(null);
      return;
    }

    onMultiSelectRefChange?.({
      selectAll: () => setAiSelectedConvIds(visibleConversations.map((conv) => conv.id)),
      selectNone: () => setAiSelectedConvIds([]),
      exitMultiSelectMode: exitAiMultiSelectMode
    });
  }, [
    currentView,
    aiMultiSelectMode,
    aiSelectedConvIds,
    visibleConversations,
    onMultiSelectChange,
    onMultiSelectRefChange,
    clearSharedMultiSelectBridge
  ]);

  const paneOpacityValue = usePaneOpacity();

  // 根据当前视图渲染不同的侧边栏内容
  const renderSidebarContent = () => {
    switch (currentView) {
      case 'notes':
        return (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden' }}>
            <Box sx={{ flex: 1, minHeight: 0, height: '100%', display: 'flex', overflow: 'hidden' }}>
              {showDeleted
                ? <TrashList />
                : <NoteList onMultiSelectChange={onMultiSelectChange} onMultiSelectRefChange={onMultiSelectRefChange} />}
            </Box>
          </Box>
        );
      case 'todo':
        return (
          <TodoList 
            key="todo-list-stable"
            onTodoSelect={onTodoSelect}
            onViewModeChange={onViewModeChange}
            onShowCompletedChange={onShowCompletedChange}
            viewMode={viewMode}
            showCompleted={showCompleted}
            onMultiSelectChange={onMultiSelectChange}
            onMultiSelectRefChange={onMultiSelectRefChange}
            refreshTrigger={todoRefreshTrigger}
            sortBy={todoSortBy}
            onSortByChange={onTodoSortByChange}
            onTodoUpdated={onTodoUpdated}
          />
        );
      case 'calendar':
        // 笔记视图：左侧栏显示选中那天的笔记；待办 / 专注视图显示那天的待办
        if (calendarViewMode === 'notes') return <CalendarNotesPanel selectedDate={selectedDate} />;
        return (
          <MyDayPanel
            selectedDate={selectedDate}
            onTodoSelect={onTodoSelect}
            refreshToken={calendarRefreshTrigger}
            onTodoUpdated={onTodoUpdated}
            showCompleted={showCompleted}
            onMultiSelectChange={onMultiSelectChange}
            onMultiSelectRefChange={onMultiSelectRefChange}
          />
        );
      case 'timeline': {
        const tagCounts = new Map()
        for (const note of notesAll || []) {
          if (note.is_deleted) continue
          for (const tag of new Set(Array.isArray(note.tags) ? note.tags.filter(Boolean) : [])) {
            tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
          }
        }
        const allTags = [...tagCounts.keys()]
          .sort((a, b) => tagCounts.get(b) - tagCounts.get(a) || a.localeCompare(b))
          .filter(tag => tag.toLowerCase().includes(timelineTagSearch.trim().toLowerCase()))

        const typeOptions = [
          { id: 'note', label: tr('笔记'), icon: <NotesIcon fontSize="small" /> },
          { id: 'whiteboard', label: tr('画布'), icon: <WhiteboardIcon fontSize="small" /> },
          { id: 'todo', label: tr('待办'), icon: <AddTaskIcon fontSize="small" /> }
        ]
        const normalizedTypes = normalizeTimelineTypes(timelineFilter.types)
        const quickOptions = [
          { id: 'all', label: tr('全部') },
          { id: 'open', label: tr('未处理') },
          { id: 'media', label: tr('有媒体') },
          { id: 'inbox', label: tr('待整理') }
        ]

        const filterActive =
          timelineFilter.search.trim() ||
          timelineFilter.tags.length > 0 ||
          timelineFilter.dateRange !== 'all' ||
          !isDefaultTimelineTypes(timelineFilter.types) ||
          !timelineFilter.showCompleted ||
          timelineFilter.showFuture ||
          (timelineFilter.quickMode || 'all') !== 'all'

        const filterSectionSx = { flexShrink: 0 }

        const sectionTitleSx = {
          fontSize: 12,
          fontWeight: 700,
          color: 'text.secondary',
          mb: 1
        }

        return (
          <Box
            sx={(themeObj) => ({
              ...compactPanelSx(themeObj),
              ...thinScrollbarSx,
              pt: LIST_SEARCH_TOP,
              gap: 2,
              scrollbarGutter: 'auto',
              '& > *': { flexShrink: 0 }
            })}
          >
            <TextField
              fullWidth
              size="small"
              value={timelineFilter.search}
              onChange={(event) => setTimelineFilter({ search: event.target.value })}
              placeholder={tr('搜索笔记 / 画布 / 待办 / 标签')}
              sx={listSearchFieldSx}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon color="action" fontSize="small" />
                    </InputAdornment>
                  ),
                  endAdornment: filterActive && (
                    <PanelIconButton title={tr('清除全部筛选')} onClick={resetTimelineFilter}>
                      <ResetIcon />
                    </PanelIconButton>
                  )
                }
              }}
            />

            <Box sx={filterSectionSx}>
              <Typography sx={sectionTitleSx}>{tr('快捷视图')}</Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {quickOptions.map((opt) => {
                  const active = (timelineFilter.quickMode || 'all') === opt.id
                  return (
                    <FilterChip
                      key={opt.id}
                      label={opt.label}
                      value={opt.id}
                      isSelected={active}
                      onClick={value => setTimelineFilter({ quickMode: value })}
                    />
                  )
                })}
              </Stack>
            </Box>

            <Box sx={filterSectionSx}>
              <Typography sx={sectionTitleSx}>{tr('只看')}</Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {typeOptions.map((opt) => {
                  const active = normalizedTypes.includes(opt.id)
                  return (
                    <FilterChip
                      key={opt.id}
                      label={opt.label}
                      value={opt.id}
                      isSelected={active}
                      icon={opt.icon}
                      onClick={toggleTimelineType}
                    />
                  )
                })}
              </Stack>
            </Box>

            <Box sx={filterSectionSx}>
              {/* 时间范围只在顶部工具栏选，这里不再放第二套 */}
              <Typography sx={sectionTitleSx}>{tr('显示')}</Typography>
              <Stack direction="row" alignItems="center" spacing={0.75}>
                <Checkbox
                  size="small"
                  checked={timelineFilter.showCompleted}
                  onChange={(event) => setTimelineFilter({ showCompleted: event.target.checked })}
                  sx={{ p: 0.25 }}
                />
                <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{tr('显示已完成待办')}</Typography>
              </Stack>
              <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: 0.5 }}>
                <Checkbox
                  size="small"
                  checked={timelineFilter.showFuture === true}
                  onChange={(event) => setTimelineFilter({ showFuture: event.target.checked })}
                  sx={{ p: 0.25 }}
                />
                <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{tr('显示未来内容')}</Typography>
              </Stack>
            </Box>

            <Box sx={filterSectionSx}>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
                <Typography sx={{ ...sectionTitleSx, mb: 0, flex: 1 }}>{tr('标签')}</Typography>
                {timelineFilter.tags.length > 0 && (
                  <Chip
                    label={tr('已选 {0}', timelineFilter.tags.length)}
                    size="small"
                    sx={{ height: 20, fontSize: 11, borderRadius: '7px' }}
                  />
                )}
              </Stack>
              <TextField
                fullWidth
                size="small"
                placeholder={tr('搜索标签')}
                value={timelineTagSearch}
                onChange={event => setTimelineTagSearch(event.target.value)}
                slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 16 }} /></InputAdornment> } }}
                sx={{ ...listSearchFieldSx, mb: 1 }}
              />
              <Box>
                {allTags.length === 0 ? (
                  <Box
                    sx={(themeObj) => ({
                      py: 3,
                      borderRadius: 1.5,
                      textAlign: 'center',
                      color: 'text.secondary',
                      bgcolor: themeObj.palette.mode === 'dark' ? 'rgba(157,157,165,0.06)' : 'rgba(22,22,24,0.035)'
                    })}
                  >
                    <Typography sx={{ fontSize: 12 }}>{timelineTagSearch ? tr('没有匹配的标签') : tr('暂无可用标签')}</Typography>
                  </Box>
                ) : (
                  <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                    {allTags.map((tag) => {
                      const active = timelineFilter.tags.includes(tag)
                      return (
                        <FilterChip
                          key={tag}
                          label={tag}
                          value={tag}
                          isSelected={active}
                          color={getTagColor(tag)}
                          count={tagCounts.get(tag)}
                          onClick={toggleTimelineTag}
                        />
                      )
                    })}
                  </Stack>
                )}
              </Box>
            </Box>
          </Box>
        )
      }
      case 'plugins': {
        const isWidgetType = pluginStoreFilters.type === 'widget';
        const categories = pluginStoreCategories && pluginStoreCategories.length > 0
          ? [{ id: 'all', name: isWidgetType ? tr('全部组件') : t('plugins.allPlugins') }, ...pluginStoreCategories]
          : isWidgetType
          ? [{ id: 'all', name: tr('全部组件') }]
          : [
              { id: 'all', name: t('plugins.allPlugins') },
              { id: 'featured', name: t('plugins.featured') },
              { id: 'productivity', name: t('plugins.productivity') },
              { id: 'integration', name: t('plugins.integration') },
              { id: 'insights', name: t('plugins.insights') }
            ]

        const tabs = [
          { id: 'market', label: t('plugins.market') },
          { id: 'installed', label: t('plugins.installed') },
          { id: 'local', label: t('plugins.local') }
        ].filter((tab) => !(isWidgetType && tab.id === 'local'))

        return (
          <Box sx={(theme) => ({ 
            ...compactPanelSx(theme)
          })}>
            {/* 插件扩展 Flota 本身；组件是可以放进笔记、侧边栏和首页的小应用 */}
            <SegmentedControl
              fullWidth
              ariaLabel={tr('插件类型')}
              value={pluginStoreFilters.type || 'plugin'}
              onChange={setPluginStoreType}
              options={[{ value: 'plugin', label: tr('插件') }, { value: 'widget', label: tr('组件') }]}
              sx={{ mb: 1 }}
            />

            <Stack direction="row" spacing={0.75} sx={{ mb: 1.25 }}>
              {tabs.map((tab) => (
                <Chip
                  key={tab.id}
                  label={tab.label}
                  color={pluginStoreFilters.tab === tab.id ? 'primary' : 'default'}
                  variant={pluginStoreFilters.tab === tab.id ? 'filled' : 'outlined'}
                  onClick={() => setPluginStoreTab(tab.id)}
                  size="small"
                  sx={{ cursor: 'pointer', borderRadius: 1, fontWeight: 650 }}
                />
              ))}
            </Stack>

            <Typography sx={compactSectionLabelSx}>
              {t('plugins.categories')}
            </Typography>

            <List dense disablePadding sx={sidebarScrollableListSx}>
              {categories.map((category) => (
                <ListItemButton
                  key={category.id || category}
                  selected={pluginStoreFilters.category === (category.id || category)}
                  onClick={() => setPluginStoreCategory(category.id || category)}
                  sx={sidebarItemSx(pluginStoreFilters.category === (category.id || category))}
                >
                  <ListItemText
                    primary={(
                      <Typography sx={{
                        fontSize: 13,
                        fontWeight: pluginStoreFilters.category === (category.id || category) ? 600 : 400
                      }}>
                        {category.name || category}
                      </Typography>
                    )}
                  />
                </ListItemButton>
              ))}
            </List>
          </Box>
        )
      }
      case 'settings': {
        const settingsIcons = {
          general: <SettingsIcon />, appearance: <PaletteIcon />, shortcuts: <KeyboardIcon />,
          desktopCards: <WidgetsRounded />, editor: <EditNoteIcon />, files: <FolderOpenRounded />, todo: <TaskAltRounded />, clipper: <BookmarkBorder />,
          ai: <FlotaAIIcon sx={{ fontSize: 22 }} />, stt: <STTIcon />, memory: <MemoryIcon />,
          phone: <PhoneAndroidRounded />, cloud: <CloudIcon />, data: <ImportIcon />, proxy: <WifiIcon />, mcp: <CodeIcon />, about: <InfoIcon />,
        }

        return (
          <Box sx={(theme) => ({
            ...compactPanelSx(theme)
          })}>
            <SettingsSearch onNavigate={(item) => useStore.getState().openSetting(item)} />
            {/* 页面名称已经显示在标题栏（设置 · 分类），侧栏不再重复标题；按用途分组：通用 / 记录 / 智能 / 数据 / 高级 */}
            <List dense disablePadding sx={sidebarScrollableListSx}>
              {SETTINGS_GROUPS.map((group, groupIndex) => (
                <Box key={group.label || `group-${groupIndex}`} sx={{ mb: 0.75 }}>
                  {group.label ? (
                    <Typography sx={{ ...compactSectionLabelSx, mt: groupIndex === 0 ? 0.5 : 2, mb: 0.5 }}>{group.label}</Typography>
                  ) : <Divider sx={{ my: 1, mx: 1 }} />}
                  {group.items.map((category) => (
                    <ListItemButton
                      key={category.id}
                      selected={settingsTabValue === category.id}
                      onClick={() => setSettingsTabValue(category.id)}
                      sx={sidebarItemSx(settingsTabValue === category.id)}
                    >
                      <ListItemIcon sx={{ minWidth: 32, color: settingsTabValue === category.id ? 'primary.main' : 'text.secondary' }}>
                        {settingsIcons[category.icon]}
                      </ListItemIcon>
                      <ListItemText
                        primary={(
                          <Typography sx={{
                            fontSize: 13,
                            fontWeight: settingsTabValue === category.id ? 600 : 400
                          }}>
                            {category.name}
                          </Typography>
                        )}
                      />
                    </ListItemButton>
                  ))}
                </Box>
              ))}
            </List>
          </Box>
        )
      }
      case 'ai': {
        const formatTime = (ts) => {
          const d = new Date(ts)
          const now = new Date()
          const diffDays = Math.floor(((now as unknown as number) - (d as unknown as number)) / 86400000)
          if (diffDays === 0) return d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
          if (diffDays === 1) return tr('昨天')
          if (diffDays < 7) return tr('{0}天前', diffDays)
          return d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
        }

        return (
          <Box sx={(theme) => ({
            ...compactPanelSx(theme),
            pt: LIST_SEARCH_TOP,
          })}>
            <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <TextField
                fullWidth
                size="small"
                value={aiQuery}
                placeholder={tr('搜索对话')}
                onChange={(event) => setAiQuery(event.target.value)}
                sx={{ ...listSearchFieldSx, flexShrink: 0, mb: 1 }}
                slotProps={{
                  input: {
                    startAdornment: <InputAdornment position="start"><SearchIcon color="action" /></InputAdornment>,
                    endAdornment: aiQuery ? (
                      <InputAdornment position="end">
                        <IconButton size="small" aria-label={tr('清除搜索')} onClick={() => setAiQuery('')}><CloseIcon /></IconButton>
                      </InputAdornment>
                    ) : null,
                  },
                  htmlInput: { 'aria-label': tr('搜索对话') },
                }}
              />

              <List dense disablePadding sx={sidebarScrollableListSx}>
                {visibleConversations.map((conv) => (
                  <ListItemButton
                    key={conv.id}
                    selected={aiMultiSelectMode ? aiSelectedConvIds.includes(conv.id) : conv.id === aiCurrentConvId}
                    onClick={() => {
                      if (aiMultiSelectMode) {
                        toggleAiSelected(conv.id);
                      } else {
                        aiSwitchConv(conv.id);
                      }
                    }}
                    onContextMenu={(e) => handleAiContextMenu(e, conv)}
                    sx={{
                      ...sidebarItemSx(aiMultiSelectMode ? aiSelectedConvIds.includes(conv.id) : conv.id === aiCurrentConvId),
                      '&:hover .del-btn': { opacity: 1 },
                    }}
                  >
                    {aiMultiSelectMode && (
                      <ListItemIcon sx={{ minWidth: 30 }}>
                        <Checkbox
                          checked={aiSelectedConvIds.includes(conv.id)}
                          size="small"
                          sx={{ p: 0.5 }}
                        />
                      </ListItemIcon>
                    )}
                    <ListItemText
                      primary={(
                        <Typography noWrap sx={{
                          fontSize: 13,
                          fontWeight: conv.id === aiCurrentConvId ? 600 : 400
                        }}>
                          {conv.title || tr('新对话')}
                        </Typography>
                      )}
                      secondary={(
                        <Typography component="span" color="text.secondary" sx={{ display: 'block', fontSize: '0.72rem' }}>
                          {formatTime(conv.updatedAt)}
                        </Typography>
                      )}
                    />
                    {!aiMultiSelectMode && (
                      <IconButton
                        className="del-btn"
                        size="small"
                        aria-label={tr('删除对话：{0}', conv.title || tr('新对话'))}
                        onClick={(e) => { e.stopPropagation(); confirmDeleteConv(conv) }}
                        sx={{ opacity: 0, transition: 'opacity 0.15s', ml: 0.25, width: 26, height: 26, '&.Mui-focusVisible': { opacity: 1 } }}
                      >
                        <DeleteIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    )}
                  </ListItemButton>
                ))}
                {visibleConversations.length === 0 && (
                  <Typography variant="caption" color="text.secondary"
                    sx={{ px: 2, py: 3, display: 'block', textAlign: 'center' }}>{aiQuery.trim() ? tr('没有匹配的对话') : tr('暂无历史对话')}</Typography>
                )}
              </List>
            </Box>

            <Menu
              open={Boolean(aiContextMenu)}
              onClose={closeAiContextMenu}
              anchorReference="anchorPosition"
              anchorPosition={aiContextMenu ? { top: aiContextMenu.mouseY, left: aiContextMenu.mouseX } : undefined}
            >
              <MenuItem
                onClick={() => {
                  if (aiContextMenu?.conv?.id) {
                    enterAiMultiSelectMode(aiContextMenu.conv.id);
                  }
                  closeAiContextMenu();
                }}
                disabled={aiMultiSelectMode || !aiContextMenu?.conv?.id}
              >
                <ListItemIcon>
                  <SelectAllIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('common.enterMultiSelect')}</ListItemText>
              </MenuItem>
              <MenuItem
                onClick={() => {
                  if (aiContextMenu?.conv?.id) {
                    aiSwitchConv(aiContextMenu.conv.id);
                  }
                  closeAiContextMenu();
                }}
                disabled={aiMultiSelectMode || !aiContextMenu?.conv?.id || aiContextMenu?.conv?.id === aiCurrentConvId}
              >{tr('切换到此对话')}</MenuItem>
              <MenuItem
                onClick={() => {
                  const conv = aiContextMenu?.conv;
                  closeAiContextMenu();
                  if (conv?.id) confirmDeleteConv(conv);
                }}
                disabled={aiMultiSelectMode || !aiContextMenu?.conv?.id}
              >{tr('删除对话')}</MenuItem>
              <MenuItem
                onClick={() => {
                  aiNewChat();
                  closeAiContextMenu();
                }}
                disabled={aiMultiSelectMode}
              >{tr('新建对话')}</MenuItem>
            </Menu>
          </Box>
        )
      }
      default:
        return null;
    }
  };


  const sidebarContent = renderSidebarContent();
  
  // 如果当前视图不需要侧边栏内容，但仍需要渲染容器以支持动画
  const shouldShow = open && sidebarContent;

  return (
    <Box
      ref={containerRef}
      data-secondary-sidebar
      sx={{
        width: shouldShow ? displayedWidth : 0,
        minWidth: shouldShow ? displayedWidth : 0,
        maxWidth: shouldShow ? displayedWidth : 0,
        // 与主内容区之间的间隙，收起时一起收掉
        mr: shouldShow ? `${PANE_GAP}px` : 0,
        height: '100%',
        // 关闭时必须裁剪并禁用命中；否则内部固定宽度面板虽然透明，
        // 仍会伸出 0 宽容器并拦截主内容区的点击。
        overflow: shouldShow ? 'visible' : 'hidden',
        pointerEvents: shouldShow ? 'auto' : 'none',
        flexShrink: 0,
        zIndex: 50,
        position: overlay ? 'absolute' : 'relative',
        ...(overlay ? { top: 0, bottom: 0, left: 0 } : {}),
        opacity: shouldShow ? 1 : 0,
        transition: resizing
          ? 'none'
          : theme.transitions.create(['width', 'minWidth', 'maxWidth', 'margin', 'opacity'], {
              easing: theme.transitions.easing.easeInOut,
              duration: theme.transitions.duration.standard,
            }),
      }}
    >
      <Box
        sx={(themeObj) => ({
          ...liquidGlassSx(themeObj, { opacity: paneOpacityValue, overlay }),
          width: displayedWidth,
          height: '100%',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        })}
      >
        {sidebarContent}
      </Box>
      {shouldShow && (
        <Box
          role="separator"
          aria-orientation="vertical"
          aria-label={tr('调整侧边栏宽度')}
          onMouseDown={handleResizeStart}
          onDoubleClick={() => {
            setSidebarWidth(width);
            try { window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width)); } catch (_) { /* ignore */ }
          }}
          sx={(themeObj) => ({
            position: 'absolute',
            top: 0,
            right: -(PANE_GAP / 2 + 3),
            width: 6,
            height: '100%',
            cursor: 'col-resize',
            zIndex: 60,
            '&::after': {
              content: '""',
              position: 'absolute',
              top: 0,
              left: 2,
              width: 2,
              height: '100%',
              backgroundColor: resizing ? themeObj.palette.primary.main : 'transparent',
              transition: 'background-color 120ms',
            },
            '&:hover::after': {
              backgroundColor: themeObj.palette.primary.main,
              opacity: 0.6,
            },
          })}
        />
      )}
    </Box>
  );
};

export default SecondarySidebar;
