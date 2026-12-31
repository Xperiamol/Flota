import dateFnsModule = require('date-fns')
const { format, parseISO, isValid } = dateFnsModule;
import nativeCoreModule = require('../services/nativeCore')
const { nextRepeatDueDate } = nativeCoreModule;

const DATE_TIME = "yyyy-MM-dd'T'HH:mm:ss";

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
  static calculateNextDueDate(currentDate: string, repeatType: string, repeatInterval = 1, repeatDays = '') {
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
      if (!isValid(date)) {
        return null;
      }

      // 规则在 Rust 里按本地钟点推进；经 Date 转一次，落在夏令时空档里的时间才会顺延
      const next = nextRepeatDueDate(format(date, DATE_TIME), repeatType, Number(repeatInterval) || 1, repeatDays || '');
      return next && format(new Date(next), DATE_TIME);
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
  static toLocalNaive(dateStr: string) {
    if (!dateStr) return dateStr;
    // 已是朴素本地格式，直接返回
    if (!/Z$|[+-]\d{2}:\d{2}$/.test(dateStr)) return dateStr;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${y}-${m}-${day}T${hh}:${mm}:${ss}`;
  }

  /**
   * 今天的日期字符串 (YYYY-MM-DD，本地时区)
   * @returns {string}
   */
  static todayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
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
  static isCompletedForToday(completions, repeatType: string) {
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
  static adjustOverdueDueDate(dueDate: string) {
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
  static gcCompletions(completions: string[], keepDays = 90) {
    if (!completions || completions.length === 0) return [];
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - keepDays);
    const cutoffStr = format(cutoff, 'yyyy-MM-dd');
    return completions.filter(d => d >= cutoffStr);
  }

  /**
   * 合并两端的 completions 数组（取并集，去重排序）
   * @param {string[]} a
   * @param {string[]} b
   * @returns {string[]}
   */
  static mergeCompletions(a: string[], b: string[]) {
    return [...new Set([...a, ...b])].sort();
  }
}

export = RepeatUtils;