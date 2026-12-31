/**
 * Flota v3.0 原子化同步系统 - Hash 工具
 *
 * 提供内容指纹计算功能，用于检测文件变更
 */

import crypto = require('crypto');

const collator = new Intl.Collator();

/** 递归按键名排序，顺带去掉 [excludeKeys]，一次遍历完成 */
function sortKeys(value, excludeKeys = []) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => sortKeys(item, excludeKeys));
  const sorted = {};
  for (const key of Object.keys(value).sort()) {
    if (!excludeKeys.includes(key)) sorted[key] = sortKeys(value[key], excludeKeys);
  }
  return sorted;
}

/**
 * 计算字符串的 MD5 hash
 * @param {string} content - 内容字符串
 * @returns {string} MD5 hash (32位小写十六进制)
 */
function calculateHash(content: string) {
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
function calculateJsonHash(obj: Record<string, any>, excludeKeys = []) {
  if (!obj || typeof obj !== 'object') {
    return calculateHash('');
  }

  return calculateHash(JSON.stringify(sortKeys(obj, excludeKeys)));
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

  // 排序并去掉不参与比较的字段
  const cleaned = todos.slice()
    .sort((a, b) => collator.compare(a.id, b.id))
    .map(({ updated_at, db_id, ...rest }) => rest);

  return calculateJsonHash(cleaned);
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

export = {
  calculateHash,
  calculateJsonHash,
  calculateTodosHash,
  calculateSettingsHash,
};
