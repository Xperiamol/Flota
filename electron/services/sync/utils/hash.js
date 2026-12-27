/**
 * Flota v3.0 原子化同步系统 - Hash 工具
 *
 * 提供内容指纹计算功能，用于检测文件变更
 */

const crypto = require('crypto');

const defaultCollator = new Intl.Collator();
const STANDARD_TODO_KEYS = new Set([
  'completed_at', 'completions', 'content', 'created_at', 'deleted_at', 'description',
  'done', 'due_date', 'end_date', 'focus_time_seconds', 'has_time', 'id', 'is_deleted',
  'is_important', 'is_recurring', 'is_urgent', 'item_type', 'next_due_date',
  'parent_todo_id', 'repeat_days', 'repeat_interval', 'repeat_type', 'tags',
]);

function isStandardFlatTodo(todo) {
  if (!todo || typeof todo !== 'object' || Array.isArray(todo)) return false;
  let count = 0;
  for (const key in todo) {
    if (!Object.prototype.hasOwnProperty.call(todo, key)) continue;
    if (key === 'updated_at' || key === 'db_id') continue;
    if (!STANDARD_TODO_KEYS.has(key)) return false;
    const value = todo[key];
    if (value === undefined || (value !== null && typeof value === 'object')) return false;
    count++;
  }
  return count === STANDARD_TODO_KEYS.size;
}

function sortObjectKeysWithout(obj, excludeKeys) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(item => sortObjectKeysWithout(item, excludeKeys));
  }
  const keys = Object.keys(obj).sort();
  const sorted = {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (excludeKeys.length && excludeKeys.includes(key)) continue;
    sorted[key] = sortObjectKeysWithout(obj[key], excludeKeys);
  }
  return sorted;
}

/**
 * 计算字符串的 MD5 hash
 * @param {string} content - 内容字符串
 * @returns {string} MD5 hash (32位小写十六进制)
 */
function calculateHash(content) {
  if (typeof content !== 'string') {
    content = JSON.stringify(content);
  }
  return crypto.createHash('md5').update(content, 'utf8').digest('hex');
}

/**
 * 计算 JSON 对象的 hash
 *
 * 规则：按 key 排序后序列化，确保相同内容生成相同 hash
 *
 * @param {Object} obj - JSON 对象
 * @param {Array<string>} [excludeKeys=[]] - 需要排除的键（如 updated_at）
 * @returns {string} MD5 hash
 */
function calculateJsonHash(obj, excludeKeys = []) {
  if (!obj || typeof obj !== 'object') {
    return calculateHash('');
  }

  // 单次遍历同时过滤排除键并按 key 排序，避免双倍深拷贝
  const sorted = sortObjectKeysWithout(obj, excludeKeys);
  return calculateHash(JSON.stringify(sorted));
}

/**
 * 计算待办列表的 hash
 *
 * 规则：按 id 排序，排除 updated_at 字段
 *
 * @param {Array<import('../types').TodoItem>} todos - 待办列表
 * @returns {string} MD5 hash
 */
function calculateTodosHash(todos) {
  if (!Array.isArray(todos) || todos.length === 0) {
    return calculateHash('[]');
  }

  // 复用 Intl.Collator 与单态已排序对象字面量，保持与 localeCompare + sortObjectKeys 逐字节一致
  const sorted = todos.slice().sort((a, b) => defaultCollator.compare(a.id, b.id));
  const cleaned = new Array(sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    if (isStandardFlatTodo(t)) {
      cleaned[i] = {
        completed_at: t.completed_at,
        completions: t.completions,
        content: t.content,
        created_at: t.created_at,
        deleted_at: t.deleted_at,
        description: t.description,
        done: t.done,
        due_date: t.due_date,
        end_date: t.end_date,
        focus_time_seconds: t.focus_time_seconds,
        has_time: t.has_time,
        id: t.id,
        is_deleted: t.is_deleted,
        is_important: t.is_important,
        is_recurring: t.is_recurring,
        is_urgent: t.is_urgent,
        item_type: t.item_type,
        next_due_date: t.next_due_date,
        parent_todo_id: t.parent_todo_id,
        repeat_days: t.repeat_days,
        repeat_interval: t.repeat_interval,
        repeat_type: t.repeat_type,
        tags: t.tags,
      };
    } else {
      const { updated_at, db_id, ...rest } = t;
      void updated_at;
      void db_id;
      cleaned[i] = sortObjectKeys(rest);
    }
  }

  return calculateHash(JSON.stringify(cleaned));
}

/**
 * 计算设置的 hash
 *
 * 规则：按 key 排序
 *
 * @param {import('../types').SettingsData} settings - 设置对象
 * @returns {string} MD5 hash
 */
function calculateSettingsHash(settings) {
  return calculateJsonHash(settings);
}

/**
 * 深度克隆对象，同时移除指定的键
 * @param {any} obj - 原对象
 * @param {Array<string>} excludeKeys - 需要排除的键
 * @returns {any} 清理后的对象
 */
function deepCloneWithoutKeys(obj, excludeKeys = []) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => deepCloneWithoutKeys(item, excludeKeys));
  }

  const cloned = {};
  for (const key in obj) {
    if (obj.hasOwnProperty(key) && !excludeKeys.includes(key)) {
      cloned[key] = deepCloneWithoutKeys(obj[key], excludeKeys);
    }
  }
  return cloned;
}

/**
 * 递归排序对象的键
 * @param {any} obj - 原对象
 * @returns {any} 排序后的对象
 */
function sortObjectKeys(obj) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys);
  }

  const sorted = {};
  const keys = Object.keys(obj).sort();

  for (const key of keys) {
    sorted[key] = sortObjectKeys(obj[key]);
  }

  return sorted;
}

module.exports = {
  calculateHash,
  calculateJsonHash,
  calculateTodosHash,
  calculateSettingsHash,
  deepCloneWithoutKeys,
  sortObjectKeys,
};
