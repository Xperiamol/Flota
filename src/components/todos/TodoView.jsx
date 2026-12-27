import { tr } from '../../utils/tr.mjs'
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from '../../utils/i18n';
import {
  Box,
  ButtonBase,
  Typography,
  Divider,
  useTheme,
  Card,
  CardContent,
  Menu,
  ListItemIcon,
  ListItemText,
  MenuItem
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import MultiSelectToolbar from '../layout/MultiSelectToolbar';
import PanelIconButton from '../common/PanelIconButton';
import {
  Add as AddIcon,
  CheckCircle as CheckCircleIcon,
  SelectAll as SelectAllIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Schedule as ScheduleIcon
} from '../common/AppIcons';
import { isToday, parseISO } from 'date-fns';
import ProgressiveItems from '../common/ProgressiveItems';
import TodoItem from './TodoItem';
import FocusModeView from './FocusModeView';
import {
  fetchTodosByQuadrant,
  fetchSubtasksForParents,
  toggleTodoComplete,
  addTodoFocusTime,
  updateTodo
} from '../../api/todoAPI';
import useTodoDrag, { buildDateMovePatch } from '../../hooks/useTodoDrag';
import { useScrollFade } from '../../hooks/useScrollFade';
import dragManager from '../../utils/DragManager';
import { rescheduleOptions } from '../../utils/todoReschedule';
import { useError } from '../common/ErrorProvider';
import { isTodoCompleted, isTodoOverdue, isFutureRecurringTodo, quadrantRowWeights } from '../../utils/todoDisplayUtils';
import { useStore } from '../../store/useStore';
import { deleteTodosWithUndo } from '../../utils/undoableDelete';

const QuadrantCard = ({
  quadrant,
  dark,
  theme,
  dragOver,
  onDragOver,
  onDragLeave,
  onDrop,
  onCreateInQuadrant,
  renderTodoItem,
}) => {
  const scrollFade = useScrollFade();

  return (
    <Box
      data-todo-quadrant={quadrant.key}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      sx={{
        minHeight: 0,
        containerType: 'inline-size',
        '&[data-global-drag-over="true"] > .MuiCard-root': {
          border: `2px dashed ${quadrant.color}`,
          boxShadow: `0 0 0 3px ${alpha(quadrant.color, 0.08)}`,
          backgroundColor: alpha(quadrant.color, dark ? 0.08 : 0.05),
        },
      }}
    >
      <Card
        elevation={0}
        sx={{
          height: '100%',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 1.5,
          backgroundColor: theme.custom?.surface?.inset,
          border: '1px solid transparent',
          overflow: 'hidden',
          ...(dragOver && {
            border: `2px dashed ${quadrant.color}`,
            boxShadow: `0 0 0 3px ${alpha(quadrant.color, 0.08)}`,
            backgroundColor: alpha(quadrant.color, dark ? 0.08 : 0.05),
          })
        }}
      >
        <Box
          data-quadrant-header
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.875,
            px: 3,
            pt: 1.5,
            pb: 1.25,
            '&:hover .quadrant-add-btn, &:has(.quadrant-add-btn:focus-visible) .quadrant-add-btn': {
              opacity: 1,
              pointerEvents: 'auto',
            },
            '@media (hover: none)': {
              '& .quadrant-add-btn': {
                opacity: 1,
                pointerEvents: 'auto',
              },
            },
          }}
        >
          <Box
            component="span"
            data-quadrant-dot
            sx={{ width: 7, height: 7, borderRadius: 99, flexShrink: 0, bgcolor: quadrant.color }}
          />
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.875, flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap sx={{ fontWeight: 600, lineHeight: 1.25, flexShrink: 0 }}>
              {quadrant.title}
            </Typography>
            <Typography variant="caption" noWrap sx={{ flex: 1, minWidth: 0, color: 'text.secondary', lineHeight: 1.2, fontSize: '0.72rem' }}>
              {quadrant.subtitle}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
            <PanelIconButton
              className="quadrant-add-btn"
              size="sm"
              title={tr('添加一件')}
              onClick={() => onCreateInQuadrant?.(quadrant)}
              sx={{
                opacity: 0,
                pointerEvents: 'none',
                my: '-2px',
                transition: 'opacity 160ms cubic-bezier(0.2, 0, 0, 1)',
                '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
              }}
            >
              <AddIcon />
            </PanelIconButton>
            <Box
              data-quadrant-count
              aria-label={tr('{0} 项待办', quadrant.todos.length)}
              sx={{
                flexShrink: 0,
                fontSize: '0.8rem',
                lineHeight: 1.25,
                color: 'text.secondary',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {quadrant.todos.length}
            </Box>
          </Box>
        </Box>

        <CardContent sx={{ flex: 1, minHeight: 0, pt: 0, pb: '14px !important', px: 1.5, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {quadrant.todos.length === 0 ? (
            <Box
              sx={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ButtonBase
                onClick={() => onCreateInQuadrant?.(quadrant)}
                disableRipple
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 0.5,
                  px: 1.25,
                  py: 0.625,
                  borderRadius: 1,
                  color: 'text.secondary',
                  opacity: 0.56,
                  fontSize: '0.78rem',
                  fontWeight: 500,
                  letterSpacing: '0.01em',
                  transition: 'opacity 160ms cubic-bezier(0.2, 0, 0, 1)',
                  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
                  '&:hover': {
                    opacity: 1,
                    color: 'text.primary',
                    bgcolor: theme.palette.action.hover,
                  },
                  '&:focus-visible': {
                    opacity: 1,
                    outline: `2px solid ${theme.palette.primary.main}`,
                    outlineOffset: 2,
                  },
                }}
              >
                <AddIcon sx={{ fontSize: 15 }} />
                <span>{tr('添加一件')}</span>
              </ButtonBase>
            </Box>
          ) : (
            <Box
              ref={scrollFade.ref}
              sx={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                overflowX: 'hidden',
                // 滚动条放在卡片右边的留白里，左右边距相等（12 - 10 + 6 + 4 = 12px）
                scrollbarGutter: 'stable',
                mr: '-10px',
                pr: '4px',
                ...scrollFade.fadeSx,
              }}
            >
              <Box sx={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr)',
                alignContent: 'start',
                alignItems: 'start',
                gap: 0.625,
                '@container (min-width: 640px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
                '& > [aria-hidden="true"]': { gridColumn: '1 / -1' },
              }}>
                <ProgressiveItems items={quadrant.todos} renderItem={renderTodoItem} />
              </Box>
            </Box>
          )}
        </CardContent>
      </Card>
    </Box>
  );
};

const TodoView = ({ viewMode, showCompleted, onViewModeChange, onShowCompletedChange, onRefresh, onTodoSelect, onCreateTodo, refreshTrigger = 0 }) => {
  const { t } = useTranslation();
  const { showError, showSuccess } = useError();
  const theme = useTheme();
  const todoNavigationRequest = useStore((state) => state.todoNavigationRequest);
  const consumeTodoNavigationRequest = useStore((state) => state.consumeTodoNavigationRequest);
  const effectiveViewMode = viewMode === 'list' ? 'focus' : viewMode;
  const [todos, setTodos] = useState([]);
  const [subtasksByParent, setSubtasksByParent] = useState({});
  const [subtaskBusyIds, setSubtaskBusyIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [filterBy, setFilterBy] = useState('all'); // 'all', 'pending', 'completed', 'overdue', 'today'

  // 双击完成相关状态
  const [pendingComplete, setPendingComplete] = useState(new Set());
  const [celebratingTodos, setCelebratingTodos] = useState(new Set());

  // 多选相关状态
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedTodos, setSelectedTodos] = useState([]);
  const [contextMenuState, setContextMenuState] = useState(null);
  const [focusDrop, setFocusDrop] = useState(null);

  // 使用拖放 hook
  const {
    draggedTodo,
    handleDragStart,
    handleDragEnd,
    handleDragOver,
    handleDragLeave,
    handleDropQuadrant,
    isDragOver
  } = useTodoDrag(() => {
    loadTodos();
    if (onRefresh) {
      onRefresh();
    }
  });

  const handleDropFocus = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!draggedTodo) return;
    setFilterBy('all');
    setFocusDrop({ id: draggedTodo.id, token: Date.now() });
    onViewModeChange?.('focus');
    handleDragEnd({ target: null });
  }, [draggedTodo, handleDragEnd, onViewModeChange]);

  const loadTodos = useCallback(async (options = {}) => {
    const { silent = true } = options;
    try {
      if (!silent) {
        setLoading(true);
      }
      const data = await fetchTodosByQuadrant(showCompleted);
      const nextTodos = data || {
        urgent_important: [],
        not_urgent_important: [],
        urgent_not_important: [],
        not_urgent_not_important: []
      };
      setTodos(nextTodos);

      const parentSyncIds = [...new Set(
        Object.values(nextTodos).flat().map((todo) => todo.sync_id).filter(Boolean)
      )];
      try {
        const rows = parentSyncIds.length > 0
          ? await fetchSubtasksForParents(parentSyncIds)
          : [];
        const grouped = {};
        (rows || []).forEach((subtask) => {
          if (!grouped[subtask.parent_todo_id]) grouped[subtask.parent_todo_id] = [];
          grouped[subtask.parent_todo_id].push(subtask);
        });
        setSubtasksByParent(grouped);
      } catch (subtaskError) {
        console.error('批量获取子任务失败:', subtaskError);
        setSubtasksByParent({});
      }
    } catch (error) {
      console.error('加载待办事项失败:', error);
      showError(error, tr('加载待办事项失败'));
      setTodos([]);
      setSubtasksByParent({});
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [showCompleted, showError]);

  useEffect(() => {
    loadTodos({ silent: false });
  }, [loadTodos]);

  // 外部刷新触发器：确保侧栏/日历等位置更新后，主视图（四象限/专注）同步刷新。
  useEffect(() => {
    if (refreshTrigger > 0) {
      loadTodos({ silent: true });
    }
  }, [refreshTrigger, loadTodos]);

  useEffect(() => {
    if (!todoNavigationRequest) return;

    const nextFilterBy = todoNavigationRequest.filterBy || 'all';
    setFilterBy(nextFilterBy);
    if (todoNavigationRequest.todoId) {
      setFocusDrop({
        id: todoNavigationRequest.todoId,
        token: todoNavigationRequest.autoStart ? todoNavigationRequest.requestedAt : null
      });
    }

    if (typeof todoNavigationRequest.showCompleted === 'boolean' && onShowCompletedChange) {
      onShowCompletedChange(todoNavigationRequest.showCompleted);
    }

    if (todoNavigationRequest.viewMode && onViewModeChange) {
      onViewModeChange(todoNavigationRequest.viewMode);
    }

    consumeTodoNavigationRequest();
  }, [todoNavigationRequest, onShowCompletedChange, onViewModeChange, consumeTodoNavigationRequest]);

  // 切换待办事项完成状态 - 支持双击完成
  const handleToggleTodo = async (todo) => {
    // 未来重复待办不可完成
    if (isFutureRecurringTodo(todo)) return;

    // 如果已经完成，直接切换状态
    if (isTodoCompleted(todo)) {
      try {
        await toggleTodoComplete(todo.id);
        loadTodos();
        if (onRefresh) {
          onRefresh();
        }
      } catch (error) {
        console.error('更新待办事项失败:', error);
        showError(error, tr('更新待办事项失败'));
      }
      return;
    }

    // 未完成的任务需要双击
    if (pendingComplete.has(todo.id)) {
      // 第二次点击，执行完成操作
      try {
        // 先显示庆祝动画
        setCelebratingTodos(prev => new Set([...prev, todo.id]));

        // 延迟执行完成操作，让动画播放
        setTimeout(async () => {
          try {
            await toggleTodoComplete(todo.id);
            loadTodos();
            if (onRefresh) {
              onRefresh();
            }
          } catch (err) {
            console.error('更新待办事项失败:', err);
            showError(err, tr('更新待办事项失败'));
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
        showError(error, tr('更新待办事项失败'));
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

  const completeTodoInstantly = async (todo) => {
    if (!todo) return;
    if (isFutureRecurringTodo(todo)) return;
    try {
      await toggleTodoComplete(todo.id);
      await loadTodos();
      if (onRefresh) {
        onRefresh();
      }
    } catch (error) {
      console.error('更新待办事项失败:', error);
      showError(error, tr('更新待办事项失败'));
      throw error;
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
    const visibleTodos = Array.isArray(todos) ? todos : Object.values(todos || {}).flat();
    const parentTodo = visibleTodos.find((todo) => todo.sync_id === parentSyncId);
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
          showError(parentError, tr('同步主任务完成状态失败'));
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

      onRefresh?.();
    } catch (error) {
      setSubtasksByParent((current) => ({
        ...current,
        [parentSyncId]: (current[parentSyncId] || []).map((item) => (
          item.id === subtask.id ? { ...item, is_completed: previousCompleted } : item
        ))
      }));
      showError(error, tr('更新子任务失败'));
    } finally {
      setSubtaskBusyIds((current) => {
        const next = new Set(current);
        next.delete(subtask.id);
        return next;
      });
    }
  };

  const handleFocusTimeLogged = useCallback((updatedTodo) => {
    if (!updatedTodo || !updatedTodo.id) return;

    setTodos((prev) => {
      if (!prev) return prev;

      if (Array.isArray(prev)) {
        return prev.map((todo) => (todo.id === updatedTodo.id ? { ...todo, ...updatedTodo } : todo));
      }

      if (prev && typeof prev === 'object') {
        const next = {};
        Object.keys(prev).forEach((key) => {
          next[key] = prev[key].map((todo) => (todo.id === updatedTodo.id ? { ...todo, ...updatedTodo } : todo));
        });
        return next;
      }

      return prev;
    });

    if (onRefresh) {
      onRefresh();
    }
  }, [onRefresh]);

  const handleReschedule = async (todo, day) => {
    const patch = buildDateMovePatch(todo, day);
    if (!patch) return;
    try {
      await updateTodo(todo.id, patch);
      loadTodos();
      onRefresh?.();
      const [, month, date] = day.split('-');
      showSuccess?.(tr('已改到 {0} 月 {1} 日', Number(month), Number(date)));
    } catch (error) {
      showError(error, tr('改期失败'));
    }
  };

  // 删除待办事项
  const handleDeleteTodo = async (id) => {
    try {
      const label = Object.values(todos || {}).flat().find((todo) => todo.id === id)?.content;
      await deleteTodosWithUndo([id], label);
      loadTodos();
      if (onRefresh) {
        onRefresh();
      }
    } catch (error) {
      console.error('删除待办事项失败:', error);
      showError(error, tr('删除待办事项失败'));
    }
  };
  // 渲染单个待办事项
  const renderTodoItem = (todo) => {
    return (
      <TodoItem
        key={todo.id}
        todo={{
          ...todo,
          completed: isTodoCompleted(todo),
          quadrant: todo.is_important && todo.is_urgent ? 1 :
            todo.is_important ? 2 :
              todo.is_urgent ? 3 : 4
        }}
        onToggleComplete={() => handleToggleTodo(todo)}
        variant="quadrant"
        showSecondaryInfo={true}
        compact={false}
        pendingComplete={pendingComplete}
        celebratingTodos={celebratingTodos}
        subtasks={subtasksByParent[todo.sync_id] || []}
        subtaskBusyIds={subtaskBusyIds}
        onToggleSubtask={(subtask) => handleToggleSubtask(todo.sync_id, subtask)}
        isMultiSelectMode={multiSelectMode}
        isSelected={selectedTodos.includes(todo.id)}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onClick={(_, todo) => {
          if (multiSelectMode) {
            // 多选模式下的点击处理
            if (selectedTodos.includes(todo.id)) {
              setSelectedTodos(selectedTodos.filter(id => id !== todo.id));
            } else {
              setSelectedTodos([...selectedTodos, todo.id]);
            }
          } else {
            // 正常模式下的点击处理：打开详情对话框
            if (onTodoSelect) {
              onTodoSelect(todo);
            }
          }
        }}
        onContextMenu={(e, targetTodo) => {
          e.preventDefault();
          setContextMenuState({
            mouseX: e.clientX + 2,
            mouseY: e.clientY - 6,
            todo: targetTodo
          });
        }}
      />
    );
  };

  const handleCloseContextMenu = () => {
    setContextMenuState(null);
  };

  // 四象限配置 - 缓存避免每次渲染重新创建
  const quadrants = useMemo(() => {
    if (!todos || typeof todos !== 'object') return [];
    return [
      {
        key: 'urgent_important',
        title: t('quadrant.urgentImportant'),
        subtitle: t('quadrant.urgentImportantDesc'),
        color: '#f44336',
        todos: todos.urgent_important || [],
        isImportant: true,
        isUrgent: true
      },
      {
        key: 'not_urgent_important',
        title: t('quadrant.importantNotUrgent'),
        subtitle: t('quadrant.importantNotUrgentDesc'),
        color: '#ff9800',
        todos: todos.not_urgent_important || [],
        isImportant: true,
        isUrgent: false
      },
      {
        key: 'urgent_not_important',
        title: t('quadrant.urgentNotImportant'),
        subtitle: t('quadrant.urgentNotImportantDesc'),
        color: '#2196f3',
        todos: todos.urgent_not_important || [],
        isImportant: false,
        isUrgent: true
      },
      {
        key: 'not_urgent_not_important',
        title: t('quadrant.neitherUrgentNorImportant'),
        subtitle: t('quadrant.neitherUrgentNorImportantDesc'),
        color: '#9e9e9e',
        todos: todos.not_urgent_not_important || [],
        isImportant: false,
        isUrgent: false
      }
    ];
  }, [todos, t]);

  // 专注视图过滤后的待办 - 缓存避免每次渲染重新过滤
  const focusFilteredTodos = useMemo(() => {
    const flattenTodos = Array.isArray(todos)
      ? todos
      : todos && typeof todos === 'object'
        ? Object.values(todos).flat()
        : [];

    return flattenTodos.filter((todo) => {
      const completed = isTodoCompleted(todo);
      if (filterBy === 'pending') return !completed;
      if (filterBy === 'completed') return completed;
      if (filterBy === 'overdue') return isTodoOverdue(todo);
      if (filterBy === 'today') return todo.due_date && isToday(parseISO(todo.due_date));
      return true;
    });
  }, [todos, filterBy]);

  const handleCreateInQuadrant = useCallback((quadrant) => {
    onCreateTodo?.({
      is_important: quadrant.isImportant,
      is_urgent: quadrant.isUrgent,
    });
  }, [onCreateTodo]);

  const targetRowWeights = useMemo(() => quadrantRowWeights(todos), [todos]);
  const [rowWeights, setRowWeights] = useState(() => quadrantRowWeights(todos));

  useEffect(() => {
    // 拖拽过程中保持四格行高不变，放手后再随条数过渡
    if (draggedTodo || dragManager.getDragState().isDragging) return;
    setRowWeights((prev) => (
      prev[0] === targetRowWeights[0] && prev[1] === targetRowWeights[1] ? prev : targetRowWeights
    ));
  }, [draggedTodo, targetRowWeights]);

  // 渲染四象限视图 - 精致 2×2 布局
  const renderQuadrantView = () => {
    if (quadrants.length === 0) return null;
    const dark = theme.palette.mode === 'dark';

    return (
      <Box sx={{ width: '100%', height: '100%' }}>
        <Box
          data-quadrant-grid
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gridTemplateRows: `minmax(180px, ${rowWeights[0]}fr) minmax(180px, ${rowWeights[1]}fr)`,
            gap: 1.25,
            height: '100%',
            minHeight: 370,
            transition: 'grid-template-rows 200ms cubic-bezier(0.2, 0, 0, 1)',
            '@media (prefers-reduced-motion: reduce)': {
              transition: 'none',
            },
          }}
        >
            {quadrants.map((quadrant) => (
              <QuadrantCard
                key={quadrant.key}
                quadrant={quadrant}
                dark={dark}
                theme={theme}
                dragOver={isDragOver(quadrant.key)}
                onDragOver={(e) => handleDragOver(e, quadrant.key)}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDropQuadrant(e, {
                  isImportant: quadrant.isImportant,
                  isUrgent: quadrant.isUrgent
                })}
                onCreateInQuadrant={handleCreateInQuadrant}
                renderTodoItem={renderTodoItem}
              />
            ))}
          </Box>
      </Box>
    );
  };

  // 渲染专注视图
  const renderFocusView = () => {
    return (
      <FocusModeView
        todos={focusFilteredTodos}
        loading={loading}
        focusTodoId={focusDrop?.id}
        autoStartToken={focusDrop?.token}
        onToggleComplete={completeTodoInstantly}
        onLogFocusTime={addTodoFocusTime}
        onTodoUpdated={handleFocusTimeLogged}
      />
    );
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '400px' }}>
        <Typography color="text.secondary">{tr('加载中...')}</Typography>
      </Box>
    );
  }

  // 处理多选操作
  const handleMultiSelectComplete = async () => {
    try {
      const allTodos = Array.isArray(todos) ? todos : Object.values(todos).flat();
      for (const todoId of selectedTodos) {
        const todo = allTodos.find(t => t.id === todoId);
        if (todo && isFutureRecurringTodo(todo)) continue;
        await toggleTodoComplete(todoId);
      }
      loadTodos();
      if (onRefresh) {
        onRefresh();
      }
      setMultiSelectMode(false);
      setSelectedTodos([]);
    } catch (error) {
      console.error('批量完成待办事项失败:', error);
      showError(error, tr('批量完成失败'));
    }
  };

  const handleMultiSelectDelete = async () => {
    try {
      await deleteTodosWithUndo(selectedTodos);
      loadTodos();
      if (onRefresh) {
        onRefresh();
      }
      setMultiSelectMode(false);
      setSelectedTodos([]);
    } catch (error) {
      console.error('批量删除待办事项失败:', error);
      showError(error, tr('批量删除失败'));
    }
  };

  // 计算todos总数
  const getTotalTodosCount = () => {
    if (Array.isArray(todos)) {
      return todos.length;
    }
    if (todos && typeof todos === 'object') {
      return Object.values(todos).flat().length;
    }
    return 0;
  };

  // 获取所有todoIds用于全选
  const getAllTodoIds = () => {
    if (Array.isArray(todos)) {
      return todos.map(todo => todo.id);
    }
    if (todos && typeof todos === 'object') {
      return Object.values(todos).flat().map(todo => todo.id);
    }
    return [];
  };

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* 多选工具栏 */}
      <MultiSelectToolbar
        visible={multiSelectMode}
        selectedCount={selectedTodos.length}
        totalCount={getTotalTodosCount()}
        itemType="待办事项"
        onSelectAll={() => setSelectedTodos(getAllTodoIds())}
        onSelectNone={() => setSelectedTodos([])}
        onDelete={handleMultiSelectDelete}
        customActions={[
          {
            key: 'complete',
            label: tr('设为完成'),
            onClick: handleMultiSelectComplete,
            icon: <CheckCircleIcon />,
          },
        ]}
        onClose={() => {
          setMultiSelectMode(false);
          setSelectedTodos([]);
        }}
      />

      {/* 主内容区域 */}
      <Box sx={{ flex: 1, minHeight: 0, p: 1.25, overflow: 'auto', position: 'relative' }}>
        {effectiveViewMode === 'quadrant' ? renderQuadrantView() : renderFocusView()}
        {draggedTodo && effectiveViewMode === 'quadrant' && ['top', 'right', 'bottom', 'left'].map((edge) => (
          <Box key={edge} onDragOver={(event) => handleDragOver(event, 'focus-edge')} onDrop={handleDropFocus}
            sx={{
              position: 'absolute', zIndex: 4,
              ...(edge === 'top' || edge === 'bottom'
                ? { left: 0, right: 0, height: 28, [edge]: 0 }
                : { top: 28, bottom: 28, width: 28, [edge]: 0 }),
              bgcolor: 'primary.main', opacity: isDragOver('focus-edge') ? 0.18 : 0.04,
              transition: 'opacity 160ms cubic-bezier(0.2, 0, 0, 1)',
              '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
            }} />
        ))}
      </Box>

      <Menu
        open={Boolean(contextMenuState)}
        onClose={handleCloseContextMenu}
        anchorReference="anchorPosition"
        anchorPosition={contextMenuState ? { top: contextMenuState.mouseY, left: contextMenuState.mouseX } : undefined}
      >
        <MenuItem
          onClick={() => {
            if (contextMenuState?.todo?.id) {
              setMultiSelectMode(true);
              setSelectedTodos([contextMenuState.todo.id]);
            }
            handleCloseContextMenu();
          }}
          disabled={multiSelectMode || !contextMenuState?.todo?.id}
        >
          <ListItemIcon>
            <SelectAllIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.enterMultiSelect')}</ListItemText>
        </MenuItem>
        <Divider />
        <MenuItem
          onClick={() => {
            if (contextMenuState?.todo && onTodoSelect) {
              onTodoSelect(contextMenuState.todo);
            }
            handleCloseContextMenu();
          }}
        >
          <ListItemIcon>
            <EditIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.edit')}</ListItemText>
        </MenuItem>
        {rescheduleOptions(contextMenuState?.todo).map(({ label, day }) => (
          <MenuItem
            key={day}
            onClick={() => {
              handleCloseContextMenu();
              handleReschedule(contextMenuState.todo, day);
            }}
          >
            <ListItemIcon>
              <ScheduleIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>{label}</ListItemText>
          </MenuItem>
        ))}
        <MenuItem
          onClick={async () => {
            if (contextMenuState?.todo?.id) {
              await handleDeleteTodo(contextMenuState.todo.id);
            }
            handleCloseContextMenu();
          }}
        >
          <ListItemIcon>
            <DeleteIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.delete')}</ListItemText>
        </MenuItem>
      </Menu>
    </Box>
  );
};

// 创建待办事项弹窗组件
export default TodoView;
