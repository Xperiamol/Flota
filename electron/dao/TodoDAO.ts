import databaseManagerModule = require('./DatabaseManager')
const { getInstance } = databaseManagerModule;
import TimeZoneUtils = require('../utils/timeZoneUtils');
import ChangeLogDAO = require('./ChangeLogDAO');
import crypto = require('crypto');

// due_date 有两种存法：纯日期 "YYYY-MM-DD"（全天待办，has_time=0）与 UTC ISO 时间戳（定时待办）。
// 两者混在一起做字符串比较会出错：例如今天的全天待办 '2026-09-25' < '2026-09-25T02:00Z'，
// 会被当成"已逾期"。这里按格式分别比较：纯日期对本地日期，时间戳对 UTC 时刻。
const localDateKey = (date = new Date()) => (
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
);
const localDayRangeUTC = (dateKey) => {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return [new Date(y, m - 1, d, 0, 0, 0, 0).toISOString(), new Date(y, m - 1, d, 23, 59, 59, 999).toISOString()];
};
// 逾期：全天待办要过完当天才算；参数 [todayKey, nowUTC]
const OVERDUE_SQL = '((length(due_date) = 10 AND due_date < ?) OR (length(due_date) > 10 AND due_date < ?))';
// 某天到期；参数 [dayKey, dayStartUTC, dayEndUTC]
const DUE_ON_DAY_SQL = '((length(due_date) = 10 AND due_date = ?) OR (length(due_date) > 10 AND due_date >= ? AND due_date <= ?))';

const MAIN_TODO_WHERE = "is_deleted = 0 AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')";

import type { Todo } from '../../src/types/models'

/** todos 表的一行：tags 在库里是字符串 */
type TodoRow = Todo & { tags?: string }

class TodoDAO {
  dbManager: ReturnType<typeof getInstance>
  changeLog: ChangeLogDAO

  constructor() {
    this.dbManager = getInstance();
    this.changeLog = new ChangeLogDAO();
  }

  /**
   * 获取数据库实例
   */
  getDB() {
    return this.dbManager.getDatabase();
  }

  /**
   * 判断日期字符串是否包含时间信息
   * @param {string} dateStr - 日期字符串
   * @returns {number} 1=有时间, 0=无时间/全天
   * @private
   */
  _hasTimeInfo(dateStr: string) {
    if (!dateStr) return 0;
    
    // 格式示例：
    // "2025-11-12" → 0 (全天)
    // "2025-11-12T10:00:00.000Z" → 1 (有时间)
    // "2025-11-12 18:00:00" → 1 (有时间)
    
    // 检查是否包含时间部分（T 或空格后跟时分秒）
    const hasTimePattern = /T\d{2}:\d{2}|\s\d{2}:\d{2}/;
    return hasTimePattern.test(dateStr) ? 1 : 0;
  }

  /**
   * 创建新待办事项
   * @param {object} todoData - 待办数据
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  create(todoData: Record<string, any>, options: Record<string, any> = {}) {
    const { skipChangeLog = false } = options;
    const db = this.getDB();
    const { 
      id, // 支持指定 ID（UUID 同步时需要）
      sync_id, // 同步 ID（跨设备唯一标识）
      content, 
      description = '',
      tags = '',
      is_completed = 0,
      is_important = 0, 
      is_urgent = 0, 
      due_date = null,
      end_date = null,
      item_type = 'todo',
      focus_time_seconds = 0,
      repeat_type = 'none',
      repeat_days = '',
      repeat_interval = 1,
      next_due_date = null,
      is_recurring = 0,
      parent_todo_id = null,
      completions = '[]',
      is_deleted = 0,
      completed_at = null,
      deleted_at = null,
      created_at,
      updated_at
    } = todoData;
    
    // 自动生成 sync_id（如果未提供）
    const finalSyncId = sync_id || crypto.randomUUID();
    
    // 自动判断 has_time
    const has_time = todoData.has_time !== undefined 
      ? todoData.has_time 
      : this._hasTimeInfo(due_date);
    
    let result;
    if (id) {
      // 如果指定了 ID（从远程同步），使用 INSERT OR REPLACE
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO todos (
          id, sync_id, content, description, tags, is_completed, is_important, is_urgent, due_date, end_date, 
          item_type, has_time,
          focus_time_seconds,
          repeat_type, repeat_days, repeat_interval, next_due_date, is_recurring, parent_todo_id,
          completions,
          is_deleted, completed_at, deleted_at,
          created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?,
          COALESCE((SELECT created_at FROM todos WHERE id = ?), COALESCE(?, CURRENT_TIMESTAMP)),
          COALESCE(?, CURRENT_TIMESTAMP))
      `);
      result = stmt.run(
        id, finalSyncId, content, description, tags, is_completed, is_important, is_urgent, due_date, end_date,
        item_type, has_time,
        focus_time_seconds,
        repeat_type, repeat_days, repeat_interval, next_due_date, is_recurring, parent_todo_id,
        completions,
        is_deleted, completed_at, deleted_at,
        id,
        created_at,
        updated_at
      );
      result.lastInsertRowid = id;
    } else {
      const stmt = db.prepare(`
        INSERT INTO todos (
          sync_id, content, description, tags, is_completed, is_important, is_urgent, due_date, end_date, 
          item_type, has_time,
          focus_time_seconds,
          repeat_type, repeat_days, repeat_interval, next_due_date, is_recurring, parent_todo_id,
          completions,
          is_deleted, completed_at, deleted_at,
          created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?,
          COALESCE(?, CURRENT_TIMESTAMP), COALESCE(?, CURRENT_TIMESTAMP))
      `);
      result = stmt.run(
        finalSyncId, content, description, tags, is_completed, is_important, is_urgent, due_date, end_date,
        item_type, has_time,
        focus_time_seconds,
        repeat_type, repeat_days, repeat_interval, next_due_date, is_recurring, parent_todo_id,
        completions,
        is_deleted, completed_at, deleted_at,
        created_at, updated_at
      );
    }
    
    const todo = this.findById(result.lastInsertRowid) || this.findByIdIncludeDeleted(result.lastInsertRowid);
    
    // 记录变更日志（同步来源的操作不记录，防止无限循环）
    if (!skipChangeLog) {
      this.changeLog.logChange('todo', todo, 'create');
    }
    
    return todo;
  }

  /**
   * 根据ID查找待办事项
   */
  findById(id: number | string) {
    const db = this.getDB();
    const stmt = db.prepare('SELECT * FROM todos WHERE id = ? AND is_deleted = 0');
    return stmt.get(id) as TodoRow | undefined;
  }

  /**
   * 根据 sync_id 查找待办事项
   * @param {string} syncId - 同步 ID
   */
  findBySyncId(syncId: string) {
    const db = this.getDB();
    const stmt = db.prepare('SELECT * FROM todos WHERE sync_id = ? AND is_deleted = 0');
    return stmt.get(syncId) as TodoRow | undefined;
  }

  /**
   * 根据 sync_id 查找待办事项（包括已删除）
   * @param {string} syncId - 同步 ID
   */
  findBySyncIdIncludeDeleted(syncId: string) {
    const db = this.getDB();
    const stmt = db.prepare('SELECT * FROM todos WHERE sync_id = ?');
    return stmt.get(syncId) as TodoRow | undefined;
  }

  /**
   * 获取子任务列表
   * @param {string} parentSyncId - 父待办的 sync_id
   */
  getSubtasks(parentSyncId: string) {
    const db = this.getDB();
    const stmt = db.prepare('SELECT * FROM todos WHERE parent_todo_id = ? AND is_deleted = 0 ORDER BY created_at ASC');
    return stmt.all(parentSyncId) as TodoRow[];
  }

  /**
   * 批量获取多个父待办的子任务，供列表视图一次查询后分组展示。
   * 分批执行以避开 SQLite 绑定参数数量上限。
   */
  getSubtasksForParents(parentSyncIds = []) {
    const ids = [...new Set(parentSyncIds.filter((id) => typeof id === 'string' && id.trim()))];
    if (ids.length === 0) return [];

    const db = this.getDB();
    const rows = [];
    const chunkSize = 400;
    for (let index = 0; index < ids.length; index += chunkSize) {
      const chunk = ids.slice(index, index + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const stmt = db.prepare(`
        SELECT * FROM todos
        WHERE parent_todo_id IN (${placeholders}) AND is_deleted = 0
        ORDER BY parent_todo_id ASC, created_at ASC
      `);
      rows.push(...stmt.all(...chunk));
    }
    return rows;
  }

  /**
   * 根据ID查找待办事项(包括已删除)
   */
  findByIdIncludeDeleted(id: number | string) {
    const db = this.getDB();
    const stmt = db.prepare('SELECT * FROM todos WHERE id = ?');
    return stmt.get(id) as TodoRow | undefined;
  }

  /**
   * 更新待办事项
   * @param {number|string} id - 待办 ID
   * @param {object} todoData - 待办数据
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  update(id: number | string, todoData: Record<string, any>, options: Record<string, any> = {}) {
    const { skipChangeLog = false } = options;
    const db = this.getDB();
    const {
      content,
      description,
      tags,
      is_completed,
      is_important,
      is_urgent,
      due_date,
      repeat_type,
      repeat_days,
      repeat_interval,
      next_due_date,
      is_recurring,
      parent_todo_id,
      focus_time_seconds,
      completions,
      is_deleted,
      updated_at,
      completed_at
    } = todoData;

    let updateFields = [];
    let params = [];

    if (content !== undefined) {
      updateFields.push('content = ?');
      params.push(content);
    }

    if (description !== undefined) {
      updateFields.push('description = ?');
      params.push(description);
    }

    if (tags !== undefined) {
      updateFields.push('tags = ?');
      params.push(tags);
    }

    if (is_completed !== undefined) {
      updateFields.push('is_completed = ?');
      params.push(is_completed);

      if (completed_at !== undefined) {
        // 显式传入了 completed_at（同步场景），直接使用
        updateFields.push('completed_at = ?');
        params.push(completed_at);
      } else if (is_completed) {
        // 用户手动完成，自动设置当前时间
        updateFields.push('completed_at = CURRENT_TIMESTAMP');
      } else {
        // 标记为未完成，清空完成时间
        updateFields.push('completed_at = NULL');
      }
    } else if (completed_at !== undefined) {
      // 仅更新 completed_at（不常见但保持完整性）
      updateFields.push('completed_at = ?');
      params.push(completed_at);
    }

    if (is_important !== undefined) {
      updateFields.push('is_important = ?');
      params.push(is_important);
    }

    if (is_urgent !== undefined) {
      updateFields.push('is_urgent = ?');
      params.push(is_urgent);
    }

    if (due_date !== undefined) {
      updateFields.push('due_date = ?');
      params.push(due_date);

      // 自动更新 has_time（如果 todoData 没有明确指定）
      if (todoData.has_time === undefined) {
        updateFields.push('has_time = ?');
        params.push(this._hasTimeInfo(due_date));
      }
    }

    // 明确指定的 has_time 和其他字段
    if (todoData.has_time !== undefined) {
      updateFields.push('has_time = ?');
      params.push(todoData.has_time);
    }

    if (todoData.end_date !== undefined) {
      updateFields.push('end_date = ?');
      params.push(todoData.end_date);
    }

    if (todoData.item_type !== undefined) {
      updateFields.push('item_type = ?');
      params.push(todoData.item_type);
    }

    if (repeat_type !== undefined) {
      updateFields.push('repeat_type = ?');
      params.push(repeat_type);
    }

    if (repeat_days !== undefined) {
      updateFields.push('repeat_days = ?');
      params.push(repeat_days);
    }

    if (repeat_interval !== undefined) {
      updateFields.push('repeat_interval = ?');
      params.push(repeat_interval);
    }

    if (next_due_date !== undefined) {
      updateFields.push('next_due_date = ?');
      params.push(next_due_date);
    }

    if (is_recurring !== undefined) {
      updateFields.push('is_recurring = ?');
      params.push(is_recurring);
    }

    if (parent_todo_id !== undefined) {
      updateFields.push('parent_todo_id = ?');
      params.push(parent_todo_id);
    }

    if (focus_time_seconds !== undefined) {
      updateFields.push('focus_time_seconds = ?');
      params.push(focus_time_seconds);
    }

    if (completions !== undefined) {
      updateFields.push('completions = ?');
      params.push(completions);
    }

    // 处理删除状态
    if (is_deleted !== undefined) {
      updateFields.push('is_deleted = ?');
      params.push(is_deleted);

      // 如果恢复（is_deleted从1变为0），清除deleted_at
      if (is_deleted === 0) {
        updateFields.push('deleted_at = NULL');
      }
      // 如果删除（is_deleted从0变为1），设置deleted_at
      else if (is_deleted === 1) {
        updateFields.push('deleted_at = CURRENT_TIMESTAMP');
      }
    }

    // updated_at 处理策略：
    // - 显式传入有效值 → 使用该值
    // - 同步场景 (skipChangeLog=true) 但未传 → 不修改 updated_at，保持原值
    //   （避免同步路径下因字段缺失而把 updated_at 误覆盖为 CURRENT_TIMESTAMP）
    // - 普通场景未传 → 使用 CURRENT_TIMESTAMP（用户编辑自动刷新时间）
    if (updated_at !== undefined && updated_at !== null) {
      updateFields.push('updated_at = ?');
      params.push(updated_at);
    } else if (!skipChangeLog) {
      updateFields.push('updated_at = CURRENT_TIMESTAMP');
    }
    params.push(id);

    const stmt = db.prepare(`
      UPDATE todos
      SET ${updateFields.join(', ')}
      WHERE id = ?
    `);

    const result = stmt.run(...params);

    if (result.changes > 0) {
      const updatedTodo = this.findById(id);
      // 记录变更日志（同步来源的操作不记录，防止无限循环）
      if (!skipChangeLog && updatedTodo) {
          this.changeLog.logChange('todo', updatedTodo, 'update');
      }
      return updatedTodo;
    }

    return null;
  }

  /**
   * 为待办事项累加专注时长（秒）
   */
  addFocusTime(id, durationSeconds) {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      return this.findById(id);
    }

    const db = this.getDB();
    const stmt = db.prepare(`
      UPDATE todos
      SET focus_time_seconds = COALESCE(focus_time_seconds, 0) + ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    stmt.run(Math.round(durationSeconds), id);
    return this.findById(id);
  }

  /**
   * 软删除待办事项
   */
  delete(id) {
    return this.softDelete(id);
  }

  /**
   * 软删除待办事项
   * @param {number|string} id - 待办 ID
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  softDelete(id: number | string, options: Record<string, any> = {}) {
    const { skipChangeLog = false } = options;
    const db = this.getDB();
    
    // 先获取完整实体数据（包含 sync_id），用于记录变更日志
    const todoBeforeDelete = this.findByIdIncludeDeleted(id);
    
    const stmt = db.prepare(`
      UPDATE todos 
      SET is_deleted = 1, deleted_at = CURRENT_TIMESTAMP,
          updated_at = MAX(CURRENT_TIMESTAMP, COALESCE(datetime(updated_at, '+1 second'), CURRENT_TIMESTAMP))
      WHERE id = ?
    `);
    const result = stmt.run(id).changes > 0;
    
    if (result && !skipChangeLog && todoBeforeDelete) {
      // 记录变更日志（同步来源的操作不记录，防止无限循环）
      this.changeLog.logChange('todo', todoBeforeDelete, 'delete');
    }
    
    return result;
  }

  /**
   * 恢复已删除的待办事项
   * @param {number|string} id - 待办 ID
   * @param {object} options - 选项
   * @param {boolean} options.skipChangeLog - 是否跳过变更日志（同步时使用，防止无限循环）
   */
  restore(id: number | string, options: Record<string, any> = {}) {
    const { skipChangeLog = false } = options;
    const db = this.getDB();
    const stmt = db.prepare(`
      UPDATE todos 
      SET is_deleted = 0, deleted_at = NULL,
          updated_at = MAX(CURRENT_TIMESTAMP, COALESCE(datetime(updated_at, '+1 second'), CURRENT_TIMESTAMP))
      WHERE id = ?
    `);
    const result = stmt.run(id).changes > 0;
    
    if (result && !skipChangeLog) {
      // 获取恢复后的完整实体数据（包含 sync_id）
      const restoredTodo = this.findById(id);
      // 记录变更日志（同步来源的操作不记录，防止无限循环）
      this.changeLog.logChange('todo', restoredTodo, 'restore');
    }
    
    return result;
  }

  /**
   * 永久删除待办事项
   */
  hardDelete(id) {
    const db = this.getDB();
    const stmt = db.prepare('DELETE FROM todos WHERE id = ?');
    return stmt.run(id).changes > 0;
  }

  /**
   * 清理软删除超过 keepDays 天的待办事项（物理删除）
   * @param {number} keepDays - 保留天数，默认30天
   * @returns {number} 删除的条数
   */
  purgeOldDeleted(keepDays = 30) {
    const db = this.getDB();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - keepDays);
    const cutoffStr = cutoff.toISOString();
    const stmt = db.prepare('DELETE FROM todos WHERE is_deleted = 1 AND deleted_at < ?');
    return stmt.run(cutoffStr).changes;
  }

  /**
   * 获取所有待办事项
   */
  findAll(options: Record<string, any> = {}) {
    const db = this.getDB();
    const VALID_SORT_COLUMNS = ['quadrant', 'due_date', 'created_at', 'updated_at'];
    const VALID_SORT_ORDERS = ['ASC', 'DESC'];
    let {
      includeCompleted = true,
      includeDeleted = false,
      sortBy = 'quadrant', // 'quadrant', 'due_date', 'created_at'
      sortOrder = 'ASC'
    } = options;
    
    // 防止 SQL 注入：白名单校验
    if (!VALID_SORT_COLUMNS.includes(sortBy)) sortBy = 'quadrant';
    if (!VALID_SORT_ORDERS.includes(sortOrder.toUpperCase())) sortOrder = 'ASC';
    
    let whereConditions = [];
    let params = [];
    
    if (!includeDeleted) {
      whereConditions.push('is_deleted = 0');
    }
    
    if (!includeCompleted) {
      whereConditions.push('is_completed = 0');
    }

    // Exclude subtasks (subtask parent_todo_id is a sync_id UUID with dashes)
    whereConditions.push("(parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')");
    
    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';
    
    let orderClause = '';
    if (sortBy === 'quadrant') {
      // 四象限排序：重要且紧急 > 重要不紧急 > 不重要紧急 > 不重要不紧急
      orderClause = `ORDER BY 
        (is_important * 2 + is_urgent) DESC,
        CASE 
          WHEN due_date IS NOT NULL THEN due_date 
          ELSE '9999-12-31 23:59:59'
        END ASC,
        created_at ASC`;
    } else if (sortBy === 'due_date') {
      orderClause = `ORDER BY 
        CASE 
          WHEN due_date IS NOT NULL THEN due_date 
          ELSE '9999-12-31 23:59:59'
        END ${sortOrder},
        created_at ASC`;
    } else {
      orderClause = `ORDER BY ${sortBy} ${sortOrder}`;
    }
    
    const stmt = db.prepare(`
      SELECT * FROM todos 
      ${whereClause}
      ${orderClause}
    `);
    
    return stmt.all(...params);
  }

  /**
   * 按四象限分组获取待办事项
   */
  findByQuadrant(includeCompleted = false) {
    const todos = this.findAll({ includeCompleted, sortBy: 'quadrant' });
    
    const quadrants = {
      urgent_important: [], // 重要且紧急
      not_urgent_important: [], // 重要不紧急
      urgent_not_important: [], // 紧急不重要
      not_urgent_not_important: [] // 不重要不紧急
    };
    
    todos.forEach(todo => {
      if (todo.is_important && todo.is_urgent) {
        quadrants.urgent_important.push(todo);
      } else if (todo.is_important && !todo.is_urgent) {
        quadrants.not_urgent_important.push(todo);
      } else if (!todo.is_important && todo.is_urgent) {
        quadrants.urgent_not_important.push(todo);
      } else {
        quadrants.not_urgent_not_important.push(todo);
      }
    });
    
    return quadrants;
  }

  /**
   * 获取指定日期的待办事项
   */
  findByDate(dateString) {
    const db = this.getDB();
    const [dateStart, dateEnd] = localDayRangeUTC(dateString);
    
    const stmt = db.prepare(`
      SELECT * FROM todos 
      WHERE is_deleted = 0 
        AND is_completed = 0 
        AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')
        AND ${DUE_ON_DAY_SQL}
      ORDER BY due_date ASC
    `);
    
    return stmt.all(dateString, dateStart, dateEnd);
  }

  /**
   * 获取今日到期的待办事项
   */
  findDueToday() {
    const db = this.getDB();
    const todayStart = TimeZoneUtils.todayStartUTC();
    const todayEnd = TimeZoneUtils.todayEndUTC();
    
    const stmt = db.prepare(`
      SELECT * FROM todos 
      WHERE is_deleted = 0 
        AND is_completed = 0 
        AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')
        AND ${DUE_ON_DAY_SQL}
      ORDER BY due_date ASC
    `);
    
    return stmt.all(localDateKey(), todayStart, todayEnd) as TodoRow[];
  }

  /**
   * 获取逾期的待办事项
   */
  findOverdue() {
    const db = this.getDB();
    const nowUTC = TimeZoneUtils.nowUTC();
    
    const stmt = db.prepare(`
      SELECT * FROM todos 
      WHERE is_deleted = 0 
        AND is_completed = 0 
        AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')
        AND ${OVERDUE_SQL}
      ORDER BY due_date ASC
    `);
    
    return stmt.all(localDateKey(), nowUTC) as TodoRow[];
  }

  /**
   * 获取统计信息
   */
  getStats() {
    const db = this.getDB();
    const nowUTC = TimeZoneUtils.nowUTC();
    const todayStart = TimeZoneUtils.todayStartUTC();
    const todayEnd = TimeZoneUtils.todayEndUTC();
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    
    const totalStmt = db.prepare(`SELECT COUNT(*) as count FROM todos WHERE ${MAIN_TODO_WHERE}`);
    const completedStmt = db.prepare(`SELECT COUNT(*) as count FROM todos WHERE ${MAIN_TODO_WHERE} AND is_completed = 1`);
    const pendingStmt = db.prepare(`SELECT COUNT(*) as count FROM todos WHERE ${MAIN_TODO_WHERE} AND is_completed = 0`);
    const overdueStmt = db.prepare(`
      SELECT COUNT(*) as count FROM todos 
      WHERE ${MAIN_TODO_WHERE} AND is_completed = 0 AND ${OVERDUE_SQL}
    `);
    const dueTodayStmt = db.prepare(`
      SELECT COUNT(*) as count FROM todos 
      WHERE ${MAIN_TODO_WHERE} AND is_completed = 0 AND ${DUE_ON_DAY_SQL} AND NOT ${OVERDUE_SQL}
    `);
    const todayCompletedStmt = db.prepare(`
      SELECT COUNT(*) as count FROM todos
      WHERE ${MAIN_TODO_WHERE}
        AND is_completed = 1
        AND completed_at IS NOT NULL
        AND datetime(completed_at) >= datetime(?)
        AND datetime(completed_at) <= datetime(?)
    `);
    const todayRecurringCompletedStmt = db.prepare(`
      SELECT COUNT(*) as count FROM todos
      WHERE ${MAIN_TODO_WHERE}
        AND repeat_type IS NOT NULL
        AND repeat_type != 'none'
        AND completions LIKE ?
    `);
    const deletedStmt = db.prepare('SELECT COUNT(*) as count FROM todos WHERE is_deleted = 1');
    
    // 获取专注时长统计
    const totalFocusTimeStmt = db.prepare(`SELECT COALESCE(SUM(focus_time_seconds), 0) as total FROM todos WHERE ${MAIN_TODO_WHERE}`);
    const todayFocusTimeStmt = db.prepare(`
      SELECT COALESCE(SUM(focus_time_seconds), 0) as total FROM todos 
      WHERE ${MAIN_TODO_WHERE} AND DATE(updated_at) = DATE(?)
    `);
    const weekFocusTimeStmt = db.prepare(`
      SELECT COALESCE(SUM(focus_time_seconds), 0) as total FROM todos 
      WHERE ${MAIN_TODO_WHERE} AND updated_at >= datetime(?, '-6 days')
    `);
    const monthFocusTimeStmt = db.prepare(`
      SELECT COALESCE(SUM(focus_time_seconds), 0) as total FROM todos 
      WHERE ${MAIN_TODO_WHERE} AND updated_at >= datetime(?, '-29 days')
    `);
    
    // 获取按时完成率统计：completed_at <= due_date
    // 比较完整的时间戳，如果due_date只有日期则会是当天00:00:00
    const completedOnTimeStmt = db.prepare(`
      SELECT COUNT(*) as count FROM todos 
      WHERE ${MAIN_TODO_WHERE} AND is_completed = 1
      AND due_date IS NOT NULL 
      AND completed_at IS NOT NULL 
      -- completed_at 是 CURRENT_TIMESTAMP（'YYYY-MM-DD HH:MM:SS'，UTC），due_date 是纯日期或 ISO 时间戳，
      -- 直接做字符串比较会把"同一天晚于截止时刻"算成按时，把全天待办当天完成算成逾期
      AND (
        (length(due_date) = 10 AND date(completed_at, 'localtime') <= due_date)
        OR (length(due_date) > 10 AND datetime(completed_at) <= datetime(due_date))
      )
    `);
    
    // 调试：获取有截止日期的已完成待办总数
    const completedWithDueDateStmt = db.prepare(`
      SELECT COUNT(*) as count FROM todos 
      WHERE ${MAIN_TODO_WHERE} AND is_completed = 1 AND due_date IS NOT NULL
    `);
    
    const completed = completedStmt.get().count;
    const completedOnTime = completedOnTimeStmt.get().count;
    const completedWithDueDate = completedWithDueDateStmt.get().count;
    const overdue = overdueStmt.get(todayKey, nowUTC).count;
    // 今天到期但时间已过的算逾期，不再同时算进「今天到期」（否则首页会说「还有 1 项待办，1 项已逾期」却只有一条）
    const dueToday = dueTodayStmt.get(todayKey, todayStart, todayEnd, todayKey, nowUTC).count;
    const todayCompleted = todayCompletedStmt.get(todayStart, todayEnd).count
      + todayRecurringCompletedStmt.get(`%${todayKey}%`).count;
    const todayWorkload = todayCompleted + dueToday + overdue;
    
    return {
      total: totalStmt.get().count,
      completed: completed,
      pending: pendingStmt.get().count,
      overdue,
      dueToday,
      deleted: deletedStmt.get().count,
      // 今日完成率 = 今日已完成 / (今日已完成 + 今日到期待处理 + 已逾期待处理)
      todayCompleted,
      todayWorkload,
      todayCompletionRate: todayWorkload > 0 ? Math.round((todayCompleted / todayWorkload) * 100) : null,
      // 按时完成统计
      completedOnTime: completedOnTime,
      completedWithDueDate: completedWithDueDate,
      onTimeRate: completedWithDueDate > 0 ? Math.round((completedOnTime / completedWithDueDate) * 100) : 0,
      // 专注时长统计（秒）
      totalFocusTime: totalFocusTimeStmt.get().total,
      todayFocusTime: todayFocusTimeStmt.get(nowUTC).total,
      weekFocusTime: weekFocusTimeStmt.get(nowUTC).total,
      monthFocusTime: monthFocusTimeStmt.get(nowUTC).total
    };
  }

  /**
   * 获取优先级统计
   */
  getPriorityStats() {
    const db = this.getDB();
    
    const urgentStmt = db.prepare(`SELECT COUNT(*) as count FROM todos WHERE ${MAIN_TODO_WHERE} AND is_important = 1 AND is_urgent = 1 AND is_completed = 0`);
    const importantStmt = db.prepare(`SELECT COUNT(*) as count FROM todos WHERE ${MAIN_TODO_WHERE} AND is_important = 1 AND is_urgent = 0 AND is_completed = 0`);
    const normalStmt = db.prepare(`SELECT COUNT(*) as count FROM todos WHERE ${MAIN_TODO_WHERE} AND is_important = 0 AND is_urgent = 1 AND is_completed = 0`);
    const lowStmt = db.prepare(`SELECT COUNT(*) as count FROM todos WHERE ${MAIN_TODO_WHERE} AND is_important = 0 AND is_urgent = 0 AND is_completed = 0`);
    
    return {
      urgent: urgentStmt.get().count,
      important: importantStmt.get().count,
      normal: normalStmt.get().count,
      low: lowStmt.get().count
    };
  }

  /**
   * 批量更新待办事项
   */
  batchUpdate(updates) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      updates.forEach(({ id, ...data }) => {
        this.update(id, data);
      });
    });
    
    return transaction();
  }

  /**
   * 批量软删除待办事项
   */
  batchDelete(ids) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      ids.forEach(id => {
        const todo = this.findById(id);
        if (todo) {
          const stmt = db.prepare(`
            UPDATE todos 
            SET is_deleted = 1, deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP 
            WHERE id = ?
          `);
          if (stmt.run(id).changes > 0) {
            this.changeLog.logChange('todo', todo, 'delete');
          }
        }
      });
    });
    return transaction();
  }

  /**
   * 批量恢复待办事项
   */
  batchRestore(ids) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      ids.forEach(id => {
        const stmt = db.prepare(`
          UPDATE todos 
          SET is_deleted = 0, deleted_at = NULL, updated_at = CURRENT_TIMESTAMP 
          WHERE id = ?
        `);
        if (stmt.run(id).changes > 0) {
          const restored = this.findById(id);
          if (restored) {
            this.changeLog.logChange('todo', restored, 'restore');
          }
        }
      });
    });
    return transaction();
  }

  /**
   * 批量永久删除待办事项
   */
  batchHardDelete(ids) {
    const db = this.getDB();
    const placeholders = ids.map(() => '?').join(',');
    const stmt = db.prepare(`DELETE FROM todos WHERE id IN (${placeholders})`);
    return stmt.run(...ids).changes;
  }

  /**
   * 批量完成待办事项
   */
  batchComplete(ids) {
    const db = this.getDB();
    const transaction = db.transaction(() => {
      ids.forEach(id => {
        const stmt = db.prepare(`
          UPDATE todos 
          SET is_completed = 1, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP 
          WHERE is_deleted = 0 AND id = ?
        `);
        if (stmt.run(id).changes > 0) {
          const completed = this.findById(id);
          if (completed) {
            this.changeLog.logChange('todo', completed, 'update');
          }
        }
      });
    });
    return transaction();
  }

  /**
   * 搜索待办事项
   */
  search(query) {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT *, 
        CASE 
          WHEN is_important = 1 AND is_urgent = 1 THEN 'urgent'
          WHEN is_important = 1 AND is_urgent = 0 THEN 'important'
          WHEN is_important = 0 AND is_urgent = 1 THEN 'normal'
          ELSE 'low'
        END as priority,
        content as title
      FROM todos 
      WHERE is_deleted = 0 AND (content LIKE ? OR description LIKE ?)
        AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')
      ORDER BY created_at DESC
    `);
    return stmt.all(`%${query}%`, `%${query}%`) as TodoRow[];
  }

  /**
   * 按优先级排序获取待办事项
   */
  findByPriority() {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT *, 
        CASE 
          WHEN is_important = 1 AND is_urgent = 1 THEN 'urgent'
          WHEN is_important = 1 AND is_urgent = 0 THEN 'important'
          WHEN is_important = 0 AND is_urgent = 1 THEN 'normal'
          ELSE 'low'
        END as priority,
        content as title
      FROM todos 
      WHERE is_deleted = 0
        AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')
      ORDER BY 
        CASE 
          WHEN is_important = 1 AND is_urgent = 1 THEN 1
          WHEN is_important = 1 AND is_urgent = 0 THEN 2
          WHEN is_important = 0 AND is_urgent = 1 THEN 3
          ELSE 4
        END,
        created_at DESC
    `);
    return stmt.all();
  }

  /**
   * 按截止时间排序获取待办事项
   */
  findByDueDate() {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT *, 
        CASE 
          WHEN is_important = 1 AND is_urgent = 1 THEN 'urgent'
          WHEN is_important = 1 AND is_urgent = 0 THEN 'important'
          WHEN is_important = 0 AND is_urgent = 1 THEN 'normal'
          ELSE 'low'
        END as priority,
        content as title
      FROM todos 
      WHERE is_deleted = 0
        AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')
      ORDER BY 
        CASE WHEN due_date IS NULL THEN 1 ELSE 0 END,
        due_date ASC,
        created_at DESC
    `);
    return stmt.all();
  }

  /**
   * 按创建时间排序获取待办事项
   */
  findByCreatedAt() {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT *, 
        CASE 
          WHEN is_important = 1 AND is_urgent = 1 THEN 'urgent'
          WHEN is_important = 1 AND is_urgent = 0 THEN 'important'
          WHEN is_important = 0 AND is_urgent = 1 THEN 'normal'
          ELSE 'low'
        END as priority,
        content as title
      FROM todos 
      WHERE is_deleted = 0
        AND (parent_todo_id IS NULL OR parent_todo_id NOT LIKE '%-%-%-%-%')
      ORDER BY created_at DESC
    `);
    return stmt.all();
  }

  /**
   * 获取待办事项标签统计
   */
  getTodoTagStats() {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT tags FROM todos 
      WHERE is_deleted = 0 AND tags IS NOT NULL AND tags != ''
    `);
    
    const todos = stmt.all();
    const tagCounts: Record<string, number> = {};
    
    todos.forEach(todo => {
      if (todo.tags) {
        // 解析标签字符串，支持逗号分隔和空格分隔
        const tags = todo.tags.split(/[,\s]+/).filter(tag => tag.trim());
        tags.forEach(tag => {
          const cleanTag = tag.trim();
          if (cleanTag) {
            tagCounts[cleanTag] = (tagCounts[cleanTag] || 0) + 1;
          }
        });
      }
    });
    
    // 转换为数组格式，按使用次数排序
    return Object.entries(tagCounts)
      .map(([name, usage_count]) => ({ name, usage_count }))
      .sort((a, b) => b.usage_count - a.usage_count);
  }

  /**
   * 查找所有重复事项
   */
  findRecurringTodos() {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM todos 
      WHERE is_deleted = 0 AND is_recurring = 1 AND is_completed = 0
      ORDER BY next_due_date ASC
    `);
    return stmt.all() as TodoRow[];
  }

  /**
   * 查找需要生成下次重复的待办事项
   */
  findTodosNeedingNextRecurrence() {
    const db = this.getDB();
    const nowUTC = TimeZoneUtils.nowUTC();
    const stmt = db.prepare(`
      SELECT * FROM todos 
      WHERE recurrence_pattern IS NOT NULL 
        AND is_completed = 1 
        AND next_due_date IS NOT NULL 
        AND next_due_date <= ?
    `);
    return stmt.all(nowUTC);
  }

  /**
   * 创建重复事项的下一个实例
   */
  createNextRecurrence(originalTodo, nextDueDate) {
    const db = this.getDB();
    const stmt = db.prepare(`
      INSERT INTO todos (
        content, tags, is_important, is_urgent, due_date,
        repeat_type, repeat_days, repeat_interval, next_due_date, is_recurring, parent_todo_id,
        created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);
    
    const result = stmt.run(
      originalTodo.content,
      originalTodo.tags,
      originalTodo.is_important,
      originalTodo.is_urgent,
      nextDueDate,
      originalTodo.repeat_type,
      originalTodo.repeat_days,
      originalTodo.repeat_interval,
      null, // next_due_date will be calculated later
      originalTodo.is_recurring,
      originalTodo.parent_todo_id || originalTodo.id
    );
    
    return this.findById(result.lastInsertRowid);
  }

  /**
   * 查找某个重复事项的所有实例
   */
  findRecurrenceInstances(parentTodoId) {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM todos 
      WHERE (parent_todo_id = ? OR id = ?) AND is_deleted = 0
      ORDER BY due_date ASC
    `);
    return stmt.all(parentTodoId, parentTodoId) as TodoRow[];
  }

  /**
   * 获取已删除的待办事项
   */
  findDeleted(options: Record<string, any> = {}) {
    const { page = 1, limit = 50 } = options;
    const offset = (page - 1) * limit;
    
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT * FROM todos 
      WHERE is_deleted = 1
      ORDER BY deleted_at DESC
      LIMIT ? OFFSET ?
    `);
    
    const todos = stmt.all(limit, offset);
    
    // 获取总数
    const countStmt = db.prepare('SELECT COUNT(*) as total FROM todos WHERE is_deleted = 1');
    const { total } = countStmt.get();
    
    return {
      todos,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }
}

export = TodoDAO;
