import React, { useState, useEffect, useCallback, useRef } from 'react';
import ProgressiveItems from '../common/ProgressiveItems';
import {
  Box,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Typography,
  Chip,
  IconButton,
  Menu,
  MenuItem,
  Divider,
  TextField,
  InputAdornment,
  Fade,
  CircularProgress,
  Checkbox,
  Collapse,
  alpha
} from '@mui/material';
import {
  CheckCircle as CheckCircleIcon,
  RadioButtonUnchecked as RadioButtonUncheckedIcon,
  Delete as DeleteIcon,
  Edit as EditIcon,
  SelectAll as SelectAllIcon,
  MoreVert as MoreVertIcon,
  Search as SearchIcon,
  Clear as ClearIcon,
  Schedule as ScheduleIcon,
  Flag as FlagIcon,
  Sort as SortIcon,
  AccessTime as AccessTimeIcon
} from '../common/AppIcons';
import { FlotaNoteIcon as NoteIcon } from '../common/FlotaIcons';
import { format, isToday, isPast, parseISO } from 'date-fns';
import { zhCN as dateFnsZhCN } from 'date-fns/locale';
import { useSearch } from '../../hooks/useSearch';
import { useSearchManager } from '../../hooks/useSearchManager';
import { useMultiSelectManager } from '../../hooks/useMultiSelectManager';
import { useFiltersVisibility } from '../../hooks/useFiltersVisibility';
import { searchTodosAPI } from '../../api/searchAPI';
import { createNote } from '../../api/noteAPI';
import FilterContainer from '../filters/FilterContainer';
import FilterPopover from '../filters/FilterPopover';
import FilterToggleButton from '../filters/FilterToggleButton';
import ChoiceFilter from '../filters/ChoiceFilter';
import DropdownMenu from '../common/DropdownMenu';
import InlineSubtaskList, { SubtaskExpandButton } from './InlineSubtaskList';
import { rowActionRevealSx } from '../../styles/commonStyles';
import zhCN from '../../locales/zh-CN';
import { t } from '../../utils/i18n';
import { useError } from '../common/ErrorProvider';

const {
  filters: { placeholder }
} = zhCN;

const TODO_LIST_GUTTER = '10px';
const TODO_ITEM_RADIUS = '12px';
const COMPLETION_BUTTON_SIZE = 28;
const COMPLETION_ICON_SIZE = 20;
const completionSlotSx = {
  minWidth: 34,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center'
};
const completionButtonSx = {
  width: COMPLETION_BUTTON_SIZE,
  height: COMPLETION_BUTTON_SIZE,
  p: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0
};
const completionIconSx = {
  fontSize: COMPLETION_ICON_SIZE,
  display: 'block'
};
import {
  getPriorityFromQuadrant,
  getPriorityColor,
  getPriorityText,
  comparePriority
} from '../../utils/priorityUtils';
import { useDragAnimation } from '../../hooks/useDragAnimation';
import { buildDateMovePatch } from '../../hooks/useTodoDrag';
import { rescheduleOptions } from '../../utils/todoReschedule';
import {
  fetchTodosByPriority,
  fetchTodosByDueDate,
  fetchTodosByCreatedAt,
  fetchSubtasksForParents,
  toggleTodoComplete,
  updateTodo,
} from '../../api/todoAPI';
import { ANIMATIONS, createAnimationString, createTransitionString, GREEN_SWEEP_KEYFRAMES } from '../../utils/animationConfig';
import { useStore } from '../../store/useStore';
import { deleteTodosWithUndo } from '../../utils/undoableDelete';
import { isTodoCompleted, isFutureRecurringTodo } from '../../utils/todoDisplayUtils';
import logger from '../../utils/logger';

// 简单的 Web Audio API 铃铛声
const playChristmasBell = () => {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;

  const ctx = new AudioContext();
  const now = ctx.currentTime;

  const createOsc = (freq, delay) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + delay);

    gain.gain.setValueAtTime(0, now + delay);
    gain.gain.linearRampToValueAtTime(0.3, now + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 1.5);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now + delay);
    osc.stop(now + delay + 1.5);
  };

  // G5, B5, D6, G6 (G大调和弦)
  createOsc(783.99, 0);
  createOsc(987.77, 0.05);
  createOsc(1174.66, 0.1);
  createOsc(1567.98, 0.15);
  setTimeout(() => { void ctx.close(); }, 1800);
};

const TodoList = ({ onTodoSelect, showCompleted, onMultiSelectChange, onMultiSelectRefChange, refreshTrigger, sortBy, onSortByChange, externalTodos, isExternalData = false, onTodoUpdated, dragSourceDate = null }) => {
  const { showError, showSuccess } = useError();
  const christmasMode = useStore((state) => state.christmasMode);
  const setCurrentView = useStore((state) => state.setCurrentView);
  const setTodoNavigationRequest = useStore((state) => state.setTodoNavigationRequest);
  const [todos, setTodos] = useState([]);
  const [subtasksByParent, setSubtasksByParent] = useState({});
  const [subtaskBusyIds, setSubtaskBusyIds] = useState(new Set());
  const [expandedSubtaskParents, setExpandedSubtaskParents] = useState(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [anchorEl, setAnchorEl] = useState(null);
  const [selectedTodo, setSelectedTodo] = useState(null);
  
  // 添加ref防止重复加载
  const isLoadingRef = useRef(false);
  const todosRef = useRef([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // 新增筛选状态
  const [selectedTags, setSelectedTags] = useState([]);
  const [selectedPriorities, setSelectedPriorities] = useState([]);
  const [selectedStatusFilters, setSelectedStatusFilters] = useState([]);
  const [selectedDueFilters, setSelectedDueFilters] = useState([]);
  const filterAnchorRef = useRef(null);

  // 保持 todos 的最新引用，供 loadTodos 判断是否已有数据
  useEffect(() => {
    todosRef.current = todos;
  }, [todos]);

  useEffect(() => {
    const parentSyncIds = [...new Set((todos || []).map((todo) => todo.sync_id).filter(Boolean))];
    if (parentSyncIds.length === 0) {
      setSubtasksByParent({});
      return undefined;
    }

    let active = true;
    fetchSubtasksForParents(parentSyncIds)
      .then((rows = []) => {
        if (!active) return;
        const grouped = {};
        rows.forEach((subtask) => {
          if (!grouped[subtask.parent_todo_id]) grouped[subtask.parent_todo_id] = [];
          grouped[subtask.parent_todo_id].push(subtask);
        });
        setSubtasksByParent(grouped);
      })
      .catch((error) => {
        if (active) console.error('批量获取子任务失败:', error);
      });

    return () => { active = false; };
  }, [todos]);

  // 双击完成相关状态
  const [pendingComplete, setPendingComplete] = useState(new Set());
  const [celebratingTodos, setCelebratingTodos] = useState(new Set());

  // 筛选器可见性状态
  const { filtersVisible, toggleFiltersVisibility } = useFiltersVisibility('todo_filters_visible');

  // 使用通用搜索hook
  const { immediateSearch: searchTodos } = useSearch({
    searchAPI: searchTodosAPI,
    onSearchResult: (results) => {
      // 直接设置搜索结果，不再应用过滤
      let filteredTodos = results;

      if (!showCompleted) {
        filteredTodos = filteredTodos.filter(todo => !todo.completed);
      }

      setTodos(filteredTodos);
    },
    onError: (error) => {
      console.error('Todo search error:', error);
    }
  });

  // 使用多选管理hook
  const multiSelect = useMultiSelectManager({
    items: todos,
    itemType: '待办事项',
    onMultiSelectChange,
    onMultiSelectRefChange
  })

  // 使用动画拖拽处理器 - 拖拽整个Todo列表
  const { createAnimatedDragHandler } = useDragAnimation()
  const dragHandler = createAnimatedDragHandler('todo', async (todo) => {
    if (!todo?.id) return
    setCurrentView('todo')
    setTodoNavigationRequest({ viewMode: 'focus', filterBy: 'all', showCompleted: false, todoId: todo.id, autoStart: true })
  }, {
    onDragEnd: async ({ item, quadrant, calendarDay }) => {
      if (!item?.id) return
      // 拖到日历日期格：只改期（沿用日历视图内部拖拽同一套平移逻辑），不识别为象限拖拽
      if (calendarDay) {
        const patch = buildDateMovePatch(item, calendarDay, dragSourceDate || item.due_date)
        if (!patch) return
        try {
          await updateTodo(item.id, patch)
          await loadTodos()
          onTodoUpdated?.()
          const [y, m, d] = calendarDay.split('-')
          showSuccess?.(`已移到 ${Number(m)} 月 ${Number(d)} 日`)
        } catch (error) {
          showError(error, '移动待办失败')
        }
        return
      }
      if (!quadrant) return
      const target = {
        urgent_important: { is_important: true, is_urgent: true, priority: 'urgent' },
        not_urgent_important: { is_important: true, is_urgent: false, priority: 'important' },
        urgent_not_important: { is_important: false, is_urgent: true, priority: 'normal' },
        not_urgent_not_important: { is_important: false, is_urgent: false, priority: 'low' },
      }[quadrant]
      if (!target) return
      try {
        await updateTodo(item.id, target)
        await loadTodos()
        onTodoUpdated?.()
      } catch (error) {
        showError(error, '移动待办失败')
      }
    }
  })

  // 定义loadTodos函数 - 将过滤排序逻辑内联，避免依赖循环
  const loadTodos = useCallback(async () => {
    // 防止重复加载
    if (isLoadingRef.current) {
      return;
    }
    
    isLoadingRef.current = true;
    // 如果已经有数据，避免切换到完整 loading UI，使用 isRefreshing 做背景刷新提示
    const shouldShowLoading = !(todosRef.current && todosRef.current.length > 0);
    if (shouldShowLoading) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }
    
    try {
      let rawTodos = [];
      
      // 如果使用外部数据，直接处理外部数据
      if (isExternalData && externalTodos) {
        rawTodos = [...externalTodos].map(todo => ({
          ...todo,
          completed: isTodoCompleted(todo),
          title: todo.content || todo.title,
          priority: todo.priority || getPriorityFromQuadrant(todo.is_important, todo.is_urgent),
          focus_time_seconds: (() => {
            const focusSeconds = Number(todo.focus_time_seconds ?? todo.focusSeconds ?? 0);
            return Number.isFinite(focusSeconds) ? focusSeconds : 0;
          })()
        }));
      } else {
        // 原有的数据加载逻辑
        let result;
        if (sortBy === 'priority') {
          result = await fetchTodosByPriority();
        } else if (sortBy === 'dueDate') {
          result = await fetchTodosByDueDate();
        } else {
          result = await fetchTodosByCreatedAt();
        }

        rawTodos = (result || []).map(todo => ({
          ...todo,
          completed: isTodoCompleted(todo),
          title: todo.content,
          priority: getPriorityFromQuadrant(todo.is_important, todo.is_urgent),
          focus_time_seconds: (() => {
            const focusSeconds = Number(todo.focus_time_seconds ?? todo.focusSeconds ?? 0);
            return Number.isFinite(focusSeconds) ? focusSeconds : 0;
          })()
        }));
      }

      // 应用过滤和排序 - 内联逻辑
      let filtered = rawTodos;

      // 根据完成状态筛选
      if (!showCompleted) {
        filtered = filtered.filter(todo => !todo.completed);
      }

      // 按新的优先级筛选过滤
      if (selectedPriorities.length > 0) {
        filtered = filtered.filter(todo => selectedPriorities.includes(todo.priority));
      }

      // 按标签过滤
      if (selectedTags.length > 0) {
        filtered = filtered.filter(todo => {
          if (!todo.tags) return false;
          const todoTags = Array.isArray(todo.tags) ? todo.tags : todo.tags.split(',').map(tag => tag.trim());
          return selectedTags.some(selectedTag => todoTags.includes(selectedTag));
        });
      }

      // 按完成状态筛选
      if (selectedStatusFilters.length > 0) {
        filtered = filtered.filter(todo => {
          const isDone = !!todo.completed;
          return (
            (selectedStatusFilters.includes('completed') && isDone) ||
            (selectedStatusFilters.includes('pending') && !isDone)
          );
        });
      }

      // 按截止日周期筛选
      if (selectedDueFilters.length > 0) {
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const endOfToday = startOfToday + 24 * 60 * 60 * 1000;
        const endOf7d = startOfToday + 7 * 24 * 60 * 60 * 1000;
        filtered = filtered.filter(todo => {
          const due = todo.due_date ? new Date(todo.due_date).getTime() : null;
          if (selectedDueFilters.includes('none') && !due) return true;
          if (!due) return false;
          if (selectedDueFilters.includes('overdue') && due < startOfToday) return true;
          if (selectedDueFilters.includes('today') && due >= startOfToday && due < endOfToday) return true;
          if (selectedDueFilters.includes('7d') && due >= startOfToday && due < endOf7d) return true;
          return false;
        });
      }

      // 排序
      filtered.sort((a, b) => {
        switch (sortBy) {
          case 'priority':
            return comparePriority(a, b);
          case 'dueDate':
            if (!a.due_date && !b.due_date) return 0;
            if (!a.due_date) return 1;
            if (!b.due_date) return -1;
            return new Date(a.due_date) - new Date(b.due_date);
          case 'createdAt':
            return new Date(b.created_at) - new Date(a.created_at);
          default:
            return 0;
        }
      });

      setTodos(filtered);
    } catch (error) {
      console.error('加载待办事项失败:', error);
      setTodos([]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
      isLoadingRef.current = false;
    }
  }, [isExternalData, externalTodos, showCompleted, sortBy, selectedPriorities, selectedTags, selectedStatusFilters, selectedDueFilters, refreshTrigger]);

  // 统一的数据加载effect
  useEffect(() => {
    loadTodos();
  }, [loadTodos]);

  // 创建稳定的回调函数，避免无限循环
  const stableSearchFunction = useCallback((query) => {
    searchTodos(query);
  }, [searchTodos]);

  const stableLoadFunction = useCallback(() => {
    loadTodos();
  }, [loadTodos]);

  // 使用搜索管理hook解决无限循环问题
  const { localSearchQuery, setLocalSearchQuery } = useSearchManager({
    searchFunction: stableSearchFunction,
    loadFunction: stableLoadFunction,
    searchCondition: {},
    debounceDelay: 180
  });

  // 监听刷新触发器
  useEffect(() => {
    if (refreshTrigger > 0) {
      loadTodos();
    }
  }, [refreshTrigger, loadTodos]);

  const handleTodoClick = (todo) => {
    if (!multiSelect.isMultiSelectMode) {
      if (onTodoSelect) {
        onTodoSelect(todo);
      }
    }
  };

  const handleMenuClick = (event, todo) => {
    event.stopPropagation();
    setAnchorEl(event.currentTarget);
    setSelectedTodo(todo);
  };

  const handleMenuClose = () => {
    setAnchorEl(null);
    setSelectedTodo(null);
  };

  const handleToggleComplete = async (todo) => {
    // 未来重复待办不可完成
    if (isFutureRecurringTodo(todo)) return;

    // 如果已经完成，直接切换状态
    if (todo.completed) {
      try {
        await toggleTodoComplete(todo.id);
        loadTodos();
        // 如果有更新回调，触发它
        if (onTodoUpdated) {
          onTodoUpdated();
        }
      } catch (error) {
        console.error('更新待办事项失败:', error);
      }
      return;
    }

    // 未完成的任务需要双击
    if (pendingComplete.has(todo.id)) {
      // 第二次点击，执行完成操作
      try {
        // 先显示庆祝动画
        setCelebratingTodos(prev => new Set([...prev, todo.id]));

        if (christmasMode) {
          playChristmasBell();
        }

        // 延迟执行完成操作，让动画播放
        setTimeout(async () => {
          try {
            await toggleTodoComplete(todo.id);
            loadTodos();
            // 如果有更新回调，触发它
            if (onTodoUpdated) {
              onTodoUpdated();
            }
          } catch (err) {
            console.error('更新待办事项失败:', err);
          }

          // 清除庆祝状态
          setTimeout(() => {
            setCelebratingTodos(prev => {
              const newSet = new Set(prev);
              newSet.delete(todo.id);
              return newSet;
            });
          }, 1000);
        }, 150);

        // 清除待完成状态
        setPendingComplete(prev => {
          const newSet = new Set(prev);
          newSet.delete(todo.id);
          return newSet;
        });
      } catch (error) {
        console.error('更新待办事项失败:', error);
      }
    } else {
      // 第一次点击，标记为待完成
      setPendingComplete(prev => new Set([...prev, todo.id]));

      // 3秒后自动清除待完成状态
      setTimeout(() => {
        setPendingComplete(prev => {
          const newSet = new Set(prev);
          newSet.delete(todo.id);
          return newSet;
        });
      }, 3000);
    }
  };

  const handleToggleSubtask = async (parentSyncId, subtask) => {
    if (!parentSyncId || subtaskBusyIds.has(subtask.id)) return;
    const previousCompleted = subtask.is_completed;
    const nextCompleted = !Boolean(previousCompleted);
    const currentSubtasks = subtasksByParent[parentSyncId] || [];
    const nextSubtasks = currentSubtasks.map((item) => (
      item.id === subtask.id ? { ...item, is_completed: nextCompleted ? 1 : 0 } : item
    ));
    const parentTodo = todosRef.current.find((todo) => todo.sync_id === parentSyncId);
    const allSubtasksCompleted = nextSubtasks.length > 0
      && nextSubtasks.every((item) => Boolean(item.is_completed));

    setSubtaskBusyIds((current) => new Set(current).add(subtask.id));
    setSubtasksByParent((current) => ({
      ...current,
      [parentSyncId]: nextSubtasks
    }));

    try {
      const updated = await toggleTodoComplete(subtask.id);
      if (updated) {
        setSubtasksByParent((current) => ({
          ...current,
          [parentSyncId]: (current[parentSyncId] || []).map((item) => (
            item.id === subtask.id ? { ...item, ...updated } : item
          ))
        }));
      }

      const parentCompleted = parentTodo ? isTodoCompleted(parentTodo) : false;
      const shouldSyncParent = parentTodo
        && !isFutureRecurringTodo(parentTodo)
        && parentCompleted !== allSubtasksCompleted;

      if (shouldSyncParent) {
        if (allSubtasksCompleted) {
          setCelebratingTodos((current) => new Set([...current, parentTodo.id]));
          await new Promise((resolve) => setTimeout(resolve, 360));
        }

        try {
          await toggleTodoComplete(parentTodo.id);
          await loadTodos();
        } catch (parentError) {
          console.error('同步主任务完成状态失败:', parentError);
        } finally {
          if (allSubtasksCompleted) {
            setTimeout(() => {
              setCelebratingTodos((current) => {
                const next = new Set(current);
                next.delete(parentTodo.id);
                return next;
              });
            }, 1000);
          }
        }
      }

      onTodoUpdated?.();
    } catch (error) {
      setSubtasksByParent((current) => ({
        ...current,
        [parentSyncId]: (current[parentSyncId] || []).map((item) => (
          item.id === subtask.id ? { ...item, is_completed: previousCompleted } : item
        ))
      }));
      console.error('更新子任务失败:', error);
    } finally {
      setSubtaskBusyIds((current) => {
        const next = new Set(current);
        next.delete(subtask.id);
        return next;
      });
    }
  };

  const toggleSubtasksExpanded = (parentSyncId) => {
    setExpandedSubtaskParents((current) => {
      const next = new Set(current);
      if (next.has(parentSyncId)) next.delete(parentSyncId);
      else next.add(parentSyncId);
      return next;
    });
  };

  const handleDelete = async () => {
    if (selectedTodo) {
      try {
        handleMenuClose();
        await deleteTodosWithUndo([selectedTodo.id], selectedTodo.content);
        loadTodos();
        // 如果有更新回调，触发它
        if (onTodoUpdated) {
          onTodoUpdated();
        }
      } catch (error) {
        console.error('删除待办事项失败:', error);
        showError(error, '删除待办失败');
      }
    }
  };

  const handleReschedule = async (day) => {
    const todo = selectedTodo;
    handleMenuClose();
    const patch = todo && buildDateMovePatch(todo, day);
    if (!patch) return;
    try {
      await updateTodo(todo.id, patch);
      await loadTodos();
      onTodoUpdated?.();
      const [, month, date] = day.split('-');
      showSuccess?.(`已改到 ${Number(month)} 月 ${Number(date)} 日`);
    } catch (error) {
      showError(error, '改期失败');
    }
  };

  const handleEdit = () => {
    if (selectedTodo && onTodoSelect) {
      onTodoSelect(selectedTodo);
      handleMenuClose();
    }
  };

  // 转换待办为笔记
  const handleConvertToNote = async () => {
    if (!selectedTodo) return;

    try {
      // 构建笔记内容 - 使用 content 字段而不是 title
      let noteContent = `# ${selectedTodo.content}\n\n`;

      if (selectedTodo.description) {
        noteContent += `${selectedTodo.description}\n\n`;
      }

      // 添加元数据
      noteContent += `---\n`;
      noteContent += `原待办事项信息：\n`;

      // 根据重要紧急程度显示优先级
      if (selectedTodo.is_important && selectedTodo.is_urgent) {
        noteContent += `- ${t('todos.urgentAndImportant')}\n`;
      } else if (selectedTodo.is_important) {
        noteContent += `- ${t('todos.importantNotUrgent')}\n`;
      } else if (selectedTodo.is_urgent) {
        noteContent += `- ${t('todos.urgentNotImportant')}\n`;
      } else {
        noteContent += `- ${t('todos.neitherUrgentNorImportant')}\n`;
      }

      if (selectedTodo.due_date) {
        noteContent += `- 截止日期：${formatDate(selectedTodo.due_date)}\n`;
      }
      if (selectedTodo.tags) {
        noteContent += `- 标签：${selectedTodo.tags}\n`;
      }

      // 创建笔记
      const noteData = {
        title: selectedTodo.content, // 使用待办内容作为笔记标题
        content: noteContent,
        note_type: 'markdown'
      };

      const result = await createNote(noteData);

      if (result) {
        // 删除原待办（提示里可以撤销，把它找回来）
        await deleteTodosWithUndo([selectedTodo.id], selectedTodo.content, '已转为笔记，原待办已删除');

        // 刷新待办列表
        loadTodos();

        logger.log('已转换为笔记:', result);
      }

      handleMenuClose();
    } catch (error) {
      console.error('转换为笔记失败:', error);
      showError(error, '转换失败');
    }
  };

  const handleClearSearch = () => {
    setLocalSearchQuery('');
  };

  // 优先级相关函数已移至 priorityUtils.js，这里直接使用导入的函数

  const formatDate = (dateString) => {
    if (!dateString) return '';
    try {
      const date = parseISO(dateString);
      if (isToday(date)) {
        return t('common.today');
      }
      return format(date, 'MM月dd日', { locale: dateFnsZhCN });
    } catch (error) {
      return '';
    }
  };

  const isOverdue = (dateString) => {
    if (!dateString) return false;
    try {
      const date = parseISO(dateString);
      return isPast(date) && !isToday(date);
    } catch (error) {
      return false;
    }
  };



  const renderLoadingState = () => (
    <Box sx={{
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      height: 200
    }}>
      <CircularProgress size={24} />
    </Box>
  );

  const renderEmptyState = () => (
    <Box sx={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      height: 200,
      color: 'text.secondary'
    }}>
      <ScheduleIcon sx={{ fontSize: 48, mb: 2, opacity: 0.5 }} />
      <Typography variant="body2">
        {localSearchQuery ? t('common.noResults') : isExternalData ? t('todos.noTodosOnDay') : t('todos.noTodos')}
      </Typography>
      {/* 日历里显示的是某一天的待办，空了不代表一条待办都没有，不再提示「创建第一个」 */}
      {!localSearchQuery && !isExternalData && (
        <Typography variant="body2" sx={{ mt: 1, opacity: 0.7 }}>
          {t('todos.noTodosDesc')}
        </Typography>
      )}
    </Box>
  );

  return (
    <Box sx={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      // 列表放在二级侧栏的玻璃面板里，不再单独铺底色，与笔记、日历视图保持同一透明度
    }}>
      {/* 搜索框和筛选区域 */}
      <Box
        sx={{
          px: TODO_LIST_GUTTER,
          pt: 1.25,
          pb: 1,
          flexShrink: 0
        }}
      >
        <TextField
          fullWidth
          size="small"
          placeholder={placeholder.searchTodos}
          value={localSearchQuery}
          onChange={(e) => setLocalSearchQuery(e.target.value)}
          sx={(theme) => ({
            '& .MuiOutlinedInput-root': {
              height: 36,
              borderRadius: 1,
              fontSize: '0.8125rem',
              paddingLeft: '8px',
              paddingRight: '4px',
            },
            '& .MuiOutlinedInput-input': {
              padding: '6px 4px',
            },
            '& .MuiInputAdornment-root': {
              marginRight: '4px',
            },
            '& .MuiSvgIcon-root': {
              fontSize: 18,
            },
          })}
          slotProps={{
            htmlInput: { 'aria-label': placeholder.searchTodos },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ color: 'text.secondary' }} />
                </InputAdornment>
              ),
              endAdornment: (
                <>
                  {localSearchQuery && (
                    <InputAdornment position="end">
                      <IconButton
                        size="small"
                        onClick={handleClearSearch}
                        aria-label="清除搜索"
                        sx={{ color: 'text.secondary' }}
                      >
                        <ClearIcon />
                      </IconButton>
                    </InputAdornment>
                  )}
                {/* 排序按钮 */}
                <DropdownMenu
                  icon={<SortIcon />}
                  tooltip={t('common.sort')}
                  options={[
                    { value: 'priority', label: t('todos.sortByPriority'), icon: FlagIcon },
                    { value: 'dueDate', label: t('todos.sortByDueDate'), icon: ScheduleIcon },
                    { value: 'createdAt', label: t('todos.sortByCreated'), icon: AccessTimeIcon }
                  ]}
                  selectedValue={sortBy}
                  onSelect={onSortByChange}
                  size="small"
                  sx={{
                    ml: 0.25,
                    mr: 0.25,
                    fontSize: '0.8rem',
                    minWidth: 'auto',
                    width: 'auto'
                  }}
                />
                <FilterToggleButton
                  ref={filterAnchorRef}
                  filtersVisible={filtersVisible}
                  onToggle={toggleFiltersVisibility}
                  selectedCount={selectedTags.length + selectedPriorities.length}
                />
                {/* 后台刷新时在搜索框内显示小型指示器，避免遮挡列表 */}
                {isRefreshing && (
                  <CircularProgress size={16} sx={{ ml: 0.5, color: 'text.secondary' }} />
                )}
                </>
              )
            }
          }}
        />

        <FilterPopover
          open={filtersVisible}
          anchorRef={filterAnchorRef}
          onClose={() => { if (filtersVisible) toggleFiltersVisibility(); }}
          title="筛选待办"
          totalSelected={selectedTags.length + selectedPriorities.length + selectedStatusFilters.length + selectedDueFilters.length}
          onClearAll={() => { setSelectedTags([]); setSelectedPriorities([]); setSelectedStatusFilters([]); setSelectedDueFilters([]); }}
          resultText={`${(selectedTags.length + selectedPriorities.length + selectedStatusFilters.length + selectedDueFilters.length) > 0 ? '找到' : '共'} ${todos.length} 项`}
        >
          <FilterContainer
            showTagFilter={true}
            showPriorityFilter={true}
            isTodoFilter={true}
            selectedTags={selectedTags}
            onTagsChange={setSelectedTags}
            selectedPriorities={selectedPriorities}
            onPrioritiesChange={setSelectedPriorities}
            extraGroups={[
              <ChoiceFilter
                key="status"
                title="完成状态"
                options={[
                  { key: 'completed', label: '已完成' },
                  { key: 'pending', label: '未完成' }
                ]}
                selectedKeys={selectedStatusFilters}
                onChange={setSelectedStatusFilters}
              />,
              <ChoiceFilter
                key="due"
                title="截止日"
                options={[
                  { key: 'overdue', label: '已逾期' },
                  { key: 'today', label: '今天' },
                  { key: '7d', label: '7 天内' },
                  { key: 'none', label: '无截止日' }
                ]}
                selectedKeys={selectedDueFilters}
                onChange={setSelectedDueFilters}
              />
            ]}
          />
        </FilterPopover>
      </Box>

      {/* 待办事项列表 */}
      <Box
        sx={{
          flex: 1,
          overflow: 'auto',
          minHeight: 0,
          scrollbarGutter: 'stable'
        }}
        onMouseDown={(e) => {
          // 只在非多选模式下且有待办事项时启用拖拽
          if (!multiSelect.isMultiSelectMode && todos.length > 0 && e.button === 0) {
            // 检查是否点击在列表项上，而不是在具体的按钮或输入框上
            const target = e.target;
            const isClickOnListArea = target.closest('.MuiList-root') &&
              !target.closest('.MuiIconButton-root') &&
              !target.closest('.MuiCheckbox-root') &&
              !target.closest('.MuiTextField-root');

            if (isClickOnListArea) {
              const row = target.closest('[data-todo-id]')
              const todo = row && todos.find((item) => String(item.id) === row.dataset.todoId)
              if (todo) dragHandler.handleDragStart(e, todo)
            }
          }
        }}
      >
        {isLoading ? (
          renderLoadingState()
        ) : todos.length === 0 ? (
          renderEmptyState()
        ) : (
          <List sx={{ py: 0, px: TODO_LIST_GUTTER, overflow: 'visible' }}>
            <ProgressiveItems component="li" items={todos} renderItem={(todo) => (
              <Fade key={todo.id} in timeout={200}>
                <ListItem
                  data-todo-id={todo.id}
                  disablePadding
                  sx={{
                    mb: 0.5,
                    position: 'relative',
                    overflow: 'visible',
                    width: '100%',
                    display: 'block',
                    borderRadius: TODO_ITEM_RADIUS,
                    ...rowActionRevealSx
                  }}
                >
                  <ListItemButton
                    onClick={(e) => multiSelect.handleClick(e, todo.id, () => handleTodoClick(todo))}
                    onContextMenu={(e) => multiSelect.handleContextMenu(
                      e,
                      todo.id,
                      multiSelect.isMultiSelectMode,
                      () => handleMenuClick(e, todo)
                    )}
                    selected={multiSelect.isMultiSelectMode && multiSelect.isSelected(todo.id)}
                    sx={{
                      width: '100%',
                      maxWidth: 'none',
                      boxSizing: 'border-box',
                      m: '0 !important',
                      minHeight: 58,
                      py: 0.875,
                      px: 1.25,
                      pr: 0.75,
                      borderRadius: TODO_ITEM_RADIUS,
                      border: '1px solid transparent',
                      backgroundColor: 'transparent',
                      transition: 'background-color 160ms ease, border-color 160ms ease',
                      position: 'relative',
                      overflow: 'hidden',
                      backgroundClip: 'padding-box',
                      '& .MuiTouchRipple-root': {
                        borderRadius: 'inherit'
                      },
                      // 完成动画作用于按钮本身
                      ...(celebratingTodos.has(todo.id) && {
                        '&::before': {
                          content: '""',
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          bottom: 0,
                          background: 'rgba(76, 175, 80, 0.4)',
                          transform: 'translateX(-100%)',
                          animation: createAnimationString(ANIMATIONS.completion),
                          zIndex: 0,
                          pointerEvents: 'none',
                          borderRadius: TODO_ITEM_RADIUS
                        },
                        ...GREEN_SWEEP_KEYFRAMES
                      }),
                      '&:hover': {
                        backgroundColor: (theme) => theme.palette.action.hover,
                      },
                      '&.Mui-selected': {
                        backgroundColor: (theme) => theme.palette.mode === 'dark'
                          ? theme.palette.primary.main + '1F'
                          : theme.palette.primary.main + '12',
                        borderColor: (theme) => theme.palette.primary.main + '24',
                        '&:hover': {
                          backgroundColor: (theme) => theme.palette.mode === 'dark'
                            ? theme.palette.primary.main + '29'
                            : theme.palette.primary.main + '1A'
                        }
                      }
                    }}
                  >
                    {multiSelect.isMultiSelectMode && (
                      <ListItemIcon sx={{ minWidth: 30 }}>
                        <Checkbox
                          checked={multiSelect.isSelected(todo.id)}
                          size="small"
                          sx={{ p: 0.5 }}
                        />
                      </ListItemIcon>
                    )}
                    <ListItemIcon sx={{
                      ...completionSlotSx,
                      position: 'absolute',
                      left: multiSelect.isMultiSelectMode ? 36 : 4,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      minWidth: 0,
                      width: COMPLETION_BUTTON_SIZE,
                      zIndex: 3
                    }}>
                      {(subtasksByParent[todo.sync_id] || []).length > 0 ? (
                        <SubtaskExpandButton
                          subtasks={subtasksByParent[todo.sync_id] || []}
                          expanded={expandedSubtaskParents.has(todo.sync_id)}
                          onToggle={() => toggleSubtasksExpanded(todo.sync_id)}
                          size={COMPLETION_BUTTON_SIZE}
                        />
                      ) : isFutureRecurringTodo(todo) ? (
                        <IconButton className="row-inline-action" size="small" disabled sx={completionButtonSx}>
                          <ScheduleIcon sx={{ ...completionIconSx, color: 'text.disabled' }} />
                        </IconButton>
                      ) : (
                      <IconButton
                        className="row-inline-action"
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleComplete(todo);
                        }}
                        aria-label="切换完成状态"
                        sx={{
                          ...completionButtonSx,
                          position: 'relative',
                          transition: createTransitionString(ANIMATIONS.stateChange),
                          zIndex: 2,
                          ...(pendingComplete.has(todo.id) && {
                            backgroundColor: 'warning.light',
                            '&:hover': {
                              backgroundColor: 'warning.main'
                            }
                          })
                        }}
                      >
                        {todo.completed ? (
                          <CheckCircleIcon sx={{ ...completionIconSx, color: 'success.main' }} />
                        ) : pendingComplete.has(todo.id) ? (
                          <RadioButtonUncheckedIcon
                            sx={{
                              ...completionIconSx,
                              color: 'warning.main',
                              animation: createAnimationString(ANIMATIONS.pulse)
                            }}
                          />
                        ) : celebratingTodos.has(todo.id) ? (
                          <CheckCircleIcon
                            sx={{
                              ...completionIconSx,
                              color: 'success.main',
                              filter: 'drop-shadow(0 0 8px rgba(76, 175, 80, 0.6))'
                            }}
                          />
                        ) : (
                          <RadioButtonUncheckedIcon sx={{ ...completionIconSx, color: 'text.secondary' }} />
                        )}
                      </IconButton>
                      )}
                    </ListItemIcon>

                    <ListItemText
                      primary={
                        <Typography
                          variant="body2"
                          sx={{
                            textDecoration: todo.completed ? 'line-through' : 'none',
                            opacity: todo.completed ? 0.6 : 1,
                            fontSize: '0.875rem',
                            lineHeight: 1.5,
                            letterSpacing: 0,
                            fontWeight: 500
                          }}
                        >
                          {todo.title}
                        </Typography>
                      }
                      secondary={
                        <Box sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 0.5,
                          mt: 0.25,
                          flexWrap: 'wrap',
                          maxWidth: '100%'
                        }}>
                          <Chip
                            label={getPriorityText(todo.priority)}
                            size="small"
                            sx={{
                              backgroundColor: `${getPriorityColor(todo.priority)}20`,
                              color: getPriorityColor(todo.priority),
                              fontSize: '0.675rem',
                              height: 18,
                              borderRadius: 1
                            }}
                          />
                          {todo.due_date && (
                            <Chip
                              label={formatDate(todo.due_date)}
                              size="small"
                              sx={{
                                // 截止日期：逾期用错误色，其余跟随主题色（不写死 MUI 默认蓝）
                                backgroundColor: (theme) => alpha(isOverdue(todo.due_date) ? theme.palette.error.main : theme.palette.primary.main, 0.12),
                                color: isOverdue(todo.due_date) ? 'error.main' : 'primary.main',
                                fontSize: '0.675rem',
                                height: 18,
                                borderRadius: 1
                              }}
                            />
                          )}
                          {todo.tags && todo.tags.split(',').filter(tag => tag.trim()).map((tag, index) => (
                            <Chip
                              key={index}
                              label={tag.trim()}
                              size="small"
                              sx={{
                                backgroundColor: '#9c27b020',
                                color: '#9c27b0',
                                fontSize: '0.675rem',
                                height: 18,
                                borderRadius: 1
                              }}
                            />
                          ))}
                        </Box>
                      }
                      sx={{ my: 0, minWidth: 0, flex: 1 }}
                      slotProps={{ secondary: { component: 'div' } }}
                    />

                    <Box sx={{
                      position: 'absolute',
                      right: 4,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      display: 'flex',
                      alignItems: 'center',
                      zIndex: 3
                    }}>
                      <IconButton
                        className="row-inline-action"
                        size="small"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleMenuClick(e, todo);
                        }}
                        aria-label="更多操作"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        sx={{
                          width: 28,
                          height: 28,
                          p: 0,
                          color: 'text.primary'
                        }}
                      >
                        <MoreVertIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  </ListItemButton>
                  <Collapse
                    in={expandedSubtaskParents.has(todo.sync_id)}
                    timeout={180}
                    unmountOnExit
                  >
                    <InlineSubtaskList
                      subtasks={subtasksByParent[todo.sync_id] || []}
                      busyIds={subtaskBusyIds}
                      compact
                      onToggle={(subtask) => handleToggleSubtask(todo.sync_id, subtask)}
                      sx={{ ml: multiSelect.isMultiSelectMode ? 5 : 1.25, mr: 1.25 }}
                    />
                  </Collapse>
                </ListItem>
              </Fade>
            )} />
          </List>
        )}
      </Box>

      {/* 右键菜单 */}
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={handleMenuClose}
        anchorOrigin={{
          vertical: 'top',
          horizontal: 'right',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'right',
        }}
        slotProps={{
          paper: {
            sx: { minWidth: 180 }
          }
        }}
      >
        <MenuItem
          onClick={() => {
            if (selectedTodo?.id) {
              multiSelect.enterMultiSelectMode(selectedTodo.id)
            }
            handleMenuClose()
          }}
          disabled={multiSelect.isMultiSelectMode || !selectedTodo?.id}
        >
          <ListItemIcon>
            <SelectAllIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.enterMultiSelect')}</ListItemText>
        </MenuItem>
        <Divider />
        <MenuItem onClick={handleEdit}>
          <ListItemIcon>
            <EditIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.edit')}</ListItemText>
        </MenuItem>
        <MenuItem onClick={handleConvertToNote}>
          <ListItemIcon>
            <NoteIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('todos.convertToNote')}</ListItemText>
        </MenuItem>
        {rescheduleOptions(selectedTodo).map(({ label, day }) => (
          <MenuItem key={day} onClick={() => handleReschedule(day)}>
            <ListItemIcon>
              <ScheduleIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>{label}</ListItemText>
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={handleDelete}>
          <ListItemIcon>
            <DeleteIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.delete')}</ListItemText>
        </MenuItem>
      </Menu>
    </Box>
  );
};

export default React.memo(TodoList);
