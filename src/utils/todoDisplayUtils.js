import { tr } from './tr.mjs'
/**
 * Schedule Model 前端显示工具
 *
 * 统一处理重复待办（recurring）和普通待办的完成状态判断，
 * 避免各组件各自实现造成不一致。
 */

/**
 * 获取今天日期字符串 (YYYY-MM-DD，本地时区)
 * @returns {string}
 */
export function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 将 Date 转为 YYYY-MM-DD（本地时区）
 * @param {Date} date
 * @returns {string}
 */
export function toDateKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * 把后端 IPC 返回的列表统一成数组。
 * 后端有时返回 [...]，有时返回 { data: [...] }；统一兜底到一处。
 * @param {unknown} result
 * @returns {Array}
 */
export function toListResult(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.data)) return result.data;
  return [];
}

/**
 * 判断一个 todo 是否为重复待办
 * @param {object} todo
 * @returns {boolean}
 */
export function isRecurringTodo(todo) {
  return !!(todo.repeat_type && todo.repeat_type !== 'none');
}

/**
 * 判断 todo 在当天是否已完成。
 *
 * - 重复待办（Schedule Model）：
 *   1. due_date > 今天 → 下一周期未到，当前状态为 ACTIVE（未完成）
 *      即使 completions 包含今天也是如此——因为完成今天后 due_date 已推进，
 *      代表的是"下一周期"而非"今天的周期"。
 *   2. 否则检查 completions 是否包含今天
 * - 普通待办：读取 completed / is_completed 字段
 *
 * 此逻辑与手机端 MainViewModel.toFlashItem() 保持一致。
 *
 * @param {object} todo
 * @returns {boolean}
 */
export function isTodoCompleted(todo) {
  if (isRecurringTodo(todo)) {
    // due_date > today → 下一周期尚未到来，始终视为未完成
    if (todo.due_date) {
      const dueDateStr = String(todo.due_date).substring(0, 10);
      if (dueDateStr > getTodayStr()) return false;
    }
    const todayStr = getTodayStr();
    const completions = parseCompletions(todo.completions);
    return completions.includes(todayStr);
  }
  return Boolean(todo.completed || todo.is_completed);
}

/**
 * 解析 completions 字段为数组
 * @param {string|Array} completions
 * @returns {string[]}
 */
export function parseCompletions(completions) {
  if (Array.isArray(completions)) return completions;
  if (!completions || completions === '[]') return [];
  try {
    const parsed = JSON.parse(completions);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 待办会出现在哪些日子（YYYY-MM-DD）：到期日；重复待办再加上每次完成的日子 */
function todoDateKeys(todo) {
  const keys = new Set(isRecurringTodo(todo) ? parseCompletions(todo.completions) : []);
  if (todo.due_date) keys.add(toDateKey(new Date(todo.due_date)));
  return keys;
}

/** 日期 → 当天的待办，顺序与传入的一致。月历有 42 格，逐格过滤全部待办会卡 */
export function groupTodosByDate(todos) {
  const days = new Map();
  for (const todo of todos) {
    for (const key of todoDateKeys(todo)) {
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(todo);
    }
  }
  return days;
}

/**
 * todo 是否命中某个“日期实例”。
 * - 普通待办：due_date 命中目标日期
 * - 重复待办：due_date 或 completions 任一命中目标日期
 * @param {object} todo
 * @param {Date} date
 * @returns {boolean}
 */
export function isTodoInDateInstance(todo, date) {
  if (!todo || !date) return false;

  return todoDateKeys(todo).has(toDateKey(date));
}

/**
 * 按目标日期判断 todo 是否完成。
 * - 重复待办：看 completions 是否包含目标日期
 * - 普通待办：看 completed / is_completed
 * @param {object} todo
 * @param {Date} date
 * @returns {boolean}
 */
export function isTodoCompletedOnDate(todo, date) {
  if (!todo) return false;

  if (isRecurringTodo(todo)) {
    const dateKey = toDateKey(date);
    return parseCompletions(todo.completions).includes(dateKey);
  }

  return Boolean(todo.completed || todo.is_completed);
}

/**
 * 判断 todo 是否逾期（due_date 的日期部分 < 今天，且未完成）
 * @param {object} todo
 * @returns {boolean}
 */
export function isTodoOverdue(todo) {
  if (!todo.due_date) return false;
  if (isTodoCompleted(todo)) return false;
  const dueDateStr = String(todo.due_date).substring(0, 10);
  return dueDateStr < getTodayStr();
}

/**
 * 判断 todo 是否今天到期
 * @param {object} todo
 * @returns {boolean}
 */
export function isTodoDueToday(todo) {
  if (!todo.due_date) return false;
  const dueDateStr = String(todo.due_date).substring(0, 10);
  return dueDateStr === getTodayStr();
}

/**
 * 判断重复待办的 due_date 是否在今天之后（未来周期，不可提前完成）。
 * due_date > today 表示上一周期已完成并推进到下一个周期，该周期尚未到来。
 * @param {object} todo
 * @returns {boolean}
 */
export function isFutureRecurringTodo(todo) {
  if (!isRecurringTodo(todo)) return false;
  if (!todo.due_date) return false;
  const dueDateStr = String(todo.due_date).substring(0, 10);
  return dueDateStr > getTodayStr();
}

const pad2 = (value) => String(value).padStart(2, '0');
const localDayKey = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/**
 * 截止时间的简短写法：今天 / 明天 / 11/7，带时间的加上 15:00
 * @param {object} todo
 * @returns {string}
 */
export function shortDueLabel(todo) {
  if (!todo?.due_date) return '';
  const raw = String(todo.due_date);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const date = dateOnly ? new Date(`${raw}T00:00:00`) : new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const key = localDayKey(date);
  const day = key === localDayKey(today) ? tr('今天') : key === localDayKey(tomorrow) ? tr('明天') : `${date.getMonth() + 1}/${date.getDate()}`;
  return dateOnly ? day : `${day} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}
