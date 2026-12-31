const { parseISO, isValid } = require('date-fns');
const { nextRepeatDueDate } = require('../services/nativeCore');

const pad = (value, length = 2) => String(value).padStart(length, '0');

function localDateKey(date, year) {
  return `${year}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localTime(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 规则在 Rust 里按本地钟点推进；这里只负责和 Date 互转（夏令时由 Date 处理） */
function advance(date, type, interval, days) {
  const year = date.getFullYear();
  const isoYear = year >= 0 && year <= 9999
    ? pad(year, 4)
    : `${year < 0 ? '-' : '+'}${pad(Math.abs(year), 6)}`;

  let amount = Number(interval);
  // date-fns 用 + 计算，字符串间隔会先拼接再转数字，旧数据要得到同样的日期
  if (typeof interval === 'string' && interval && Number.isFinite(amount)) {
    if (type === 'daily' || type === 'custom') {
      amount = Number(date.getDate() + interval) - date.getDate();
    } else if (type === 'monthly') {
      amount = Number(date.getMonth() + interval + 1) - date.getMonth() - 1;
    }
  }
  const next = nextRepeatDueDate(`${localDateKey(date, isoYear)}T${localTime(date)}`, type, amount, days);
  if (next?.monthEnd) {
    // 31 号推进到小月时收到月底
    const end = new Date(next.monthEnd);
    if (Number.isNaN(end.getTime())) throw new RangeError('Invalid time value');
    if (date.getDate() >= end.getDate()) return end;
  }
  const resolved = next && new Date(next.date);
  if (!resolved || Number.isNaN(resolved.getTime())) throw new RangeError('Invalid time value');
  return resolved;
}

function formatDueDate(date) {
  const year = date.getFullYear();
  return `${localDateKey(date, pad(year > 0 ? year : 1 - year, 4))}T${localTime(date)}`;
}

/**
 * 重复事项工具类
 */
class RepeatUtils {
  /**
   * 计算下次重复日期
   * @param {string} currentDate - 当前日期 (ISO格式)
   * @param {string} repeatType - 重复类型: 'daily', 'weekly', 'monthly', 'yearly', 'custom'
   * @param {number} repeatInterval - 重复间隔
   * @param {string} repeatDays - 重复天数 (用于weekly类型，格式: '1,2,3' 表示周一、周二、周三)
   * @returns {string|null} 下次重复日期 (ISO格式) 或 null
   */
  static calculateNextDueDate(currentDate, repeatType, repeatInterval = 1, repeatDays = '') {
    if (!currentDate || repeatType === 'none') {
      return null;
    }

    try {
      // 关键：先把 UTC/带时区字符串归一化为"本地朴素时间"字符串。
      // 否则 parseISO(UTC) + addDays + format(本地) 会因为时区差跳过一天
      // （例如 2026-05-08T18:00:00Z 在 +8 时区其实是 5.9 02:00，
      //  错误推进会得到 2026-05-11T02:00:00，直接跳过 5.10）。
      const naive = typeof currentDate === 'string' ? this.toLocalNaive(currentDate) : currentDate;
      const date = typeof naive === 'string' ? parseISO(naive) : naive;
      if (!isValid(date)) return null;
      if (!['daily', 'weekly', 'monthly', 'yearly', 'custom'].includes(repeatType)) return null;
      // custom 目前按天重复；repeatDays 只用于 weekly
      return formatDueDate(advance(date, repeatType, repeatInterval, repeatType === 'weekly' && repeatDays || ''));
    } catch (error) {
      console.error('计算下次重复日期失败:', error);
      return null;
    }
  }

  // ── Schedule model helpers ──────────────────────────────

  /**
   * 把任意 ISO 字符串归一化为"本地朴素时间"字符串（无 Z / 无时区后缀）。
   * 例如：'2026-05-08T18:00:00.000Z' 在 UTC+8 → '2026-05-09T02:00:00'。
   * 这样后续的日期算术（按本地天数推进）和输出（按本地 wall clock 格式化）才会一致，
   * 不会因为时区差额外跳过 1 天。
   * @param {string} dateStr
   * @returns {string}
   */
  static toLocalNaive(dateStr) {
    if (!dateStr) return dateStr;
    // 已是朴素本地格式，直接返回
    if (!/Z$|[+-]\d{2}:\d{2}$/.test(dateStr)) return dateStr;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return `${localDateKey(d, d.getFullYear())}T${localTime(d)}`;
  }

  /**
   * 今天的日期字符串 (YYYY-MM-DD，本地时区)
   * @returns {string}
   */
  static todayKey() {
    const now = new Date();
    return localDateKey(now, now.getFullYear());
  }

  /**
   * 解析 completions JSON 字符串为数组
   * @param {string|Array} completions
   * @returns {string[]}
   */
  static parseCompletions(completions) {
    if (Array.isArray(completions)) return [...completions];
    if (!completions || completions === '[]') return [];
    try {
      const parsed = JSON.parse(completions);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /**
   * 判断重复待办在当天是否已完成。
   * 逻辑：直接检查 completions 数组中是否包含今天的日期 key。
   * 比之前基于 due_date 位置的方案更可靠，不会混淆"due_date 本身就在未来"
   * 和"因完成而推进到未来"两种情况。
   * @param {string|Array} completions - completions JSON 字符串或数组
   * @param {string} repeatType
   * @returns {boolean}
   */
  static isCompletedForToday(completions, repeatType) {
    if (!repeatType || repeatType === 'none') return false;
    const list = this.parseCompletions(completions);
    return list.includes(this.todayKey());
  }

  /**
   * 对逾期的 due_date 进行修正：如果 due_date 的日期部分早于今天，
   * 将其日期替换为今天（保留时间部分），使 calculateNextDueDate 从今天开始推进。
   * @param {string} dueDate
   * @returns {string}
   */
  static adjustOverdueDueDate(dueDate) {
    if (!dueDate) return dueDate;
    // 先归一化为本地朴素时间，substring(0,10) 才能正确反映"用户视角的日期"
    const naive = this.toLocalNaive(dueDate);
    const todayStr = this.todayKey();
    const dueKey = naive.substring(0, 10);
    if (dueKey < todayStr) {
      const timePart = naive.length > 10 ? naive.substring(10) : '';
      return todayStr + timePart;
    }
    return naive;
  }

  /**
   * 清理超过 keepDays 天的旧 completion 记录
   * @param {string[]} completions - 日期字符串数组
   * @param {number} keepDays
   * @returns {string[]}
   */
  static gcCompletions(completions, keepDays = 90) {
    if (!completions || completions.length === 0) return [];
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - keepDays);
    const cutoffStr = formatDueDate(cutoff).slice(0, -9);
    return completions.filter(d => d >= cutoffStr);
  }

  /**
   * 合并两端的 completions 数组（取并集，去重排序）
   * @param {string[]} a
   * @param {string[]} b
   * @returns {string[]}
   */
  static mergeCompletions(a, b) {
    return [...new Set([...a, ...b])].sort();
  }
}

module.exports = RepeatUtils;