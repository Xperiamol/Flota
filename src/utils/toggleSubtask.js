import { fetchSubtasks, setTodoCompleted, toggleTodoComplete } from '../api/todoAPI';
import { isFutureRecurringTodo, isTodoCompleted } from './todoDisplayUtils';

export async function toggleSubtask({
  parentSyncId, subtask, subtaskBusyIds, getParentTodo,
  setSubtaskBusyIds, setSubtasksByParent, setCelebratingTodos,
  loadTodos, onUpdated, onParentError, onChildError,
}) {
  if (!parentSyncId || subtaskBusyIds.has(subtask.id)) return;

  const setChild = (fields) => setSubtasksByParent((current) => ({
    ...current,
    [parentSyncId]: (current[parentSyncId] || []).map((item) => (
      item.id === subtask.id ? { ...item, ...fields } : item
    )),
  }));
  setSubtaskBusyIds((current) => new Set(current).add(subtask.id));
  setChild({ is_completed: subtask.is_completed ? 0 : 1 });

  try {
    let updated;
    try {
      updated = await toggleTodoComplete(subtask.id);
    } catch (error) {
      setChild({ is_completed: subtask.is_completed });
      onChildError(error);
      return;
    }
    if (updated) setChild(updated);

    const parent = getParentTodo(parentSyncId);
    if (parent && !isFutureRecurringTodo(parent)) {
      let celebrating = false;
      try {
        const children = await fetchSubtasks(parentSyncId);
        const allCompleted = children.length > 0 && children.every((child) => Boolean(child.is_completed));
        if (isTodoCompleted(parent) !== allCompleted) {
          if (allCompleted) {
            celebrating = true;
            setCelebratingTodos((current) => new Set([...current, parent.id]));
            await new Promise((resolve) => setTimeout(resolve, 360));
          }
          await setTodoCompleted(parent.id, allCompleted);
          await loadTodos();
        }
      } catch (error) {
        onParentError(error);
      } finally {
        if (celebrating) {
          setTimeout(() => {
            setCelebratingTodos((current) => {
              const next = new Set(current);
              next.delete(parent.id);
              return next;
            });
          }, 1000);
        }
      }
    }
    onUpdated?.();
  } finally {
    setSubtaskBusyIds((current) => {
      const next = new Set(current);
      next.delete(subtask.id);
      return next;
    });
  }
}
