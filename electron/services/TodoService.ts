import TodoDAO = require('../dao/TodoDAO');
import TagService = require('./TagService');
import RepeatUtils = require('../utils/repeatUtils');
import TimeZoneUtils = require('../utils/timeZoneUtils');
import EventEmitter = require('events');
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule;

// 尝试加载 Electron IPC，如果失败则使用 mock（独立运行模式）
let ipcMain = null;
try {
  const electron = require('electron');
  ipcMain = electron.ipcMain;
} catch (e) {
  // 独立运行模式（如 MCP Server），使用 mock
  ipcMain = {
    handle: () => {},
    on: () => {},
    removeHandler: () => {}
  };
}

class TodoService extends EventEmitter {
  todoDAO: import('../dao/TodoDAO')
  tagService: import('./TagService')
  notificationService: any

  constructor() {
    super();
    this.todoDAO = new TodoDAO();
    this.tagService = new TagService();
    this.notificationService = null; // 将在主进程中设置
    this.setupIpcHandlers();
  }

  /**
   * 设置通知服务
   * @param {NotificationService} notificationService - 通知服务实例
   */
  setNotificationService(notificationService) {
    this.notificationService = notificationService;
    
    // 监听通知服务的检查事件
    if (this.notificationService) {
      this.notificationService.on('check-due-todos', () => {
        this.checkAndNotifyDueTodos();
      });
      
      this.notificationService.on('notification-clicked', (todo) => {
        // 通知被点击时的处理
        this.emit('notification-clicked', todo);
      });
    }
  }

  /** 注册一个标准 IPC handler（自动 try/catch + {success,data} 包装）*/
  _ipc(ch, fn) {
    ipcMain.handle(ch, async (_e, ...a) => {
      try { return { success: true, data: await fn(...a) } }
      catch (e) { console.error(`${ch} 失败:`, e); return { success: false, error: e.message } }
    })
  }

  /**
   * 设置IPC处理器
   */
  setupIpcHandlers() {
    this._ipc('todo:create', (d) => { const t = this.createTodo(d); this.emit('todo-created', t); return t })
    this._ipc('todo:getAll', (o) => this.getAllTodos(o))
    this._ipc('todo:getByQuadrant', (c) => this.getTodosByQuadrant(c))
    this._ipc('todo:update', (id, d) => { const t = this.updateTodo(id, d); this.emit('todo-updated', t); return t })

    // 删除 — 特殊返回值
    ipcMain.handle('todo:delete', async (event, id) => {
      try {
        const success = this.deleteTodo(id);
        if (success) this.emit('todo-deleted', id);
        return { success, data: success };
      } catch (error) {
        console.error('删除待办事项失败:', error);
        return { success: false, error: error.message };
      }
    });

    // 撤销删除：广播与批量更新相同，各视图照常刷新
    this._ipc('todo:restore', (ids) => { const c = this.restoreTodos(ids); this.emit('todos-batch-updated', ids); return c })
    this._ipc('todo:toggleComplete', (id) => { const t = this.toggleTodoComplete(id); this.emit('todo-updated', t); return t })
    this._ipc('todo:setCompleted', (id, completed) => { const t = this.setTodoCompleted(id, completed); this.emit('todo-updated', t); return t })
    this._ipc('todo:addFocusTime', (id, s) => { const t = this.addFocusTime(id, s); this.emit('todo-updated', t); return t })
    this._ipc('todo:getStats', () => this.getTodoStats())
    this._ipc('todo:getDueToday', () => this.getTodosDueToday())
    this._ipc('todo:getByDate', (d) => this.getTodosByDate(d))
    this._ipc('todo:getOverdue', () => this.getOverdueTodos())
    this._ipc('todo:search', (q) => this.searchTodos(q))
    this._ipc('todo:getByPriority', () => this.getTodosByPriority())
    this._ipc('todo:getByDueDate', () => this.getTodosByDueDate())
    this._ipc('todo:getByCreatedAt', () => this.getTodosByCreatedAt())
    this._ipc('todo:batchUpdate', (u) => { this.batchUpdateTodos(u); this.emit('todos-batch-updated', u) })
    this._ipc('todo:batchDelete', (ids) => { const c = this.batchDeleteTodos(ids); this.emit('todos-batch-deleted', ids); return c })
    this._ipc('todo:batchComplete', (ids) => { const c = this.batchCompleteTodos(ids); this.emit('todos-batch-completed', ids); return c })
    this._ipc('todo:getPriorityStats', () => this.getPriorityStats())
    this._ipc('todo:getTagSuggestions', async (q) => {
      const result = await this.tagService.getTagSuggestions(q)
      if (!result.success) throw new Error(result.error || tr('获取标签建议失败'))
      return result.data
    })
    this._ipc('todo:searchTags', (q) => this.tagService.searchTags(q))
    this._ipc('todo:getTodoTagStats', () => this.getTodoTagStats())
    this._ipc('todo:export', (o) => this.exportTodos(o))
    this._ipc('todo:getRecurring', () => this.getRecurringTodos())
    this._ipc('todo:processRecurring', () => this.processRecurringTodos())
    this._ipc('todo:getSubtasks', (parentSyncId) => this.getSubtasks(parentSyncId))
    this._ipc('todo:getSubtasksForParents', (parentSyncIds) => this.getSubtasksForParents(parentSyncIds))
  }

  /**
   * 创建待办事项
   */
  createTodo(todoData) {
    // 验证必填字段
    if (!todoData.content || todoData.content.trim() === '') {
      throw new Error(tr('待办事项内容不能为空'));
    }

    // 处理日期格式：仅包含时间的日期才转 ISO，date-only 保持原样以免误判 has_time
    if (todoData.due_date) {
      const hasTime = /T\d{2}:\d{2}|\s\d{2}:\d{2}/.test(todoData.due_date);
      if (hasTime) {
        todoData.due_date = new Date(todoData.due_date).toISOString();
      }
    }

    // 处理标签格式
    const formattedTags = TagService.formatTags(TagService.parseTags(todoData.tags || ''));

    const todo = this.todoDAO.create({
      content: todoData.content.trim(),
      description: todoData.description || '',
      tags: formattedTags,
      is_important: todoData.is_important ? 1 : 0,
      is_urgent: todoData.is_urgent ? 1 : 0,
      due_date: todoData.due_date || null,
      repeat_type: todoData.repeat_type || 'none',
      repeat_interval: todoData.repeat_interval || 1,
      repeat_days: todoData.repeat_days || '',
      parent_todo_id: todoData.parent_todo_id || null
    });

    // 更新标签使用次数
    if (formattedTags) {
      this.tagService.updateTagsUsage(formattedTags);
    }

    return todo;
  }

  /**
   * 获取所有待办事项
   */
  getAllTodos(options: Record<string, any> = {}) {
    const includeCompleted = options.includeCompleted !== false;
    const todos = this.todoDAO.findAll({ ...options, includeCompleted: true });

    if (includeCompleted) {
      return todos;
    }

    return todos.filter((todo) => {
      // 重复待办在 Schedule model 下以 completions 为准。
      if (todo.repeat_type && todo.repeat_type !== 'none') {
        return !RepeatUtils.isCompletedForToday(todo.completions, todo.repeat_type);
      }
      return !todo.is_completed;
    });
  }

  /**
   * 获取子任务列表
   */
  getSubtasks(parentSyncId) {
    return this.todoDAO.getSubtasks(parentSyncId);
  }

  getSubtasksForParents(parentSyncIds) {
    return this.todoDAO.getSubtasksForParents(parentSyncIds);
  }

  /**
   * 按四象限获取待办事项
   */
  getTodosByQuadrant(includeCompleted = false) {
    const quadrants = this.todoDAO.findByQuadrant(true);

    if (includeCompleted) {
      return quadrants;
    }

    const filterVisibleTodos = (list = []) => list.filter((todo) => {
      if (todo.repeat_type && todo.repeat_type !== 'none') {
        return !RepeatUtils.isCompletedForToday(todo.completions, todo.repeat_type);
      }
      return !todo.is_completed;
    });

    return {
      urgent_important: filterVisibleTodos(quadrants.urgent_important),
      not_urgent_important: filterVisibleTodos(quadrants.not_urgent_important),
      urgent_not_important: filterVisibleTodos(quadrants.urgent_not_important),
      not_urgent_not_important: filterVisibleTodos(quadrants.not_urgent_not_important)
    };
  }

  /**
   * 根据ID获取待办事项
   */
  getTodoById(id) {
    return this.todoDAO.findById(id);
  }

  /**
   * 更新待办事项
   */
  updateTodo(id, todoData) {
    const existingTodo = this.todoDAO.findById(id);
    if (!existingTodo) {
      throw new Error(tr('待办事项不存在'));
    }

    // 处理日期格式：仅包含时间的日期才转 ISO。date-only 保持原样以免误判 has_time
    if (todoData.due_date) {
      const hasTime = /T\d{2}:\d{2}|\s\d{2}:\d{2}/.test(todoData.due_date);
      if (hasTime) {
        todoData.due_date = new Date(todoData.due_date).toISOString();
      }
    }

    // 处理标签字段和使用次数
    if (todoData.tags !== undefined) {
      const oldTags = TagService.parseTags(existingTodo.tags || '');
      const newTags = TagService.parseTags(todoData.tags || '');
      const formattedTags = TagService.formatTags(newTags);
      
      todoData.tags = formattedTags;
      
      // 更新标签使用次数
      if (oldTags.length > 0) {
        this.tagService.decreaseTagsUsage(oldTags);
      }
      if (newTags.length > 0) {
        this.tagService.updateTagsUsage(newTags);
      }
    }
    
    // 转换布尔值为数字
    if (todoData.is_important !== undefined) {
      todoData.is_important = todoData.is_important ? 1 : 0;
    }
    if (todoData.is_urgent !== undefined) {
      todoData.is_urgent = todoData.is_urgent ? 1 : 0;
    }
    if (todoData.is_completed !== undefined) {
      todoData.is_completed = todoData.is_completed ? 1 : 0;
    }

    return this.todoDAO.update(id, todoData);
  }

  /**
   * 删除待办事项
   */
  deleteTodo(id) {
    const existingTodo = this.todoDAO.findById(id);
    if (!existingTodo) {
      throw new Error(tr('待办事项不存在'));
    }

    // 减少标签使用次数
    if (existingTodo.tags) {
      const tags = TagService.parseTags(existingTodo.tags);
      if (tags.length > 0) {
        this.tagService.decreaseTagsUsage(tags);
      }
    }

    return this.todoDAO.delete(id);
  }

  /**
   * 恢复刚删除的待办（软删除的反操作）
   */
  restoreTodos(ids) {
    let restored = 0;
    for (const id of ids) {
      const todo = this.todoDAO.findByIdIncludeDeleted(id);
      if (!todo || !todo.is_deleted) continue;
      if (!this.todoDAO.restore(id)) continue;
      restored += 1;
      // 删除时减过标签使用次数，这里加回来
      const tags = TagService.parseTags(todo.tags || '');
      if (tags.length > 0) this.tagService.updateTagsUsage(tags);
    }
    return restored;
  }

  setTodoCompleted(id, completed) {
    return this.todoDAO.getDB().transaction(() => {
      const todo = this.todoDAO.findById(id);
      if (!todo) throw new Error(tr('待办事项不存在'));

      // 与 toggleTodoComplete 同一条件：没有截止日的按普通待办算
      const isRecurring = todo.repeat_type && todo.repeat_type !== 'none' && todo.due_date;
      const isCompleted = isRecurring
        ? RepeatUtils.parseCompletions(todo.completions).includes(RepeatUtils.todayKey())
        : Boolean(todo.is_completed);
      if (isCompleted === completed) return todo;
      if (completed && this.getSubtasks(todo.sync_id).some(child => !child.is_completed)) {
        throw new Error(tr('这条待办还有没完成的子任务，先在待办里处理'));
      }
      return this.toggleTodoComplete(id);
    }).immediate();
  }

  /**
   * 切换待办事项完成状态 (Schedule model)
   */
  toggleTodoComplete(id) {
    const todo = this.todoDAO.findById(id);
    if (!todo) {
      throw new Error(tr('待办事项不存在'));
    }

    // Schedule model: recurring todos track completions instead of is_completed
    if (todo.repeat_type && todo.repeat_type !== 'none' && todo.due_date) {
      const todayKey = RepeatUtils.todayKey();

      // 归一化为本地朴素时间，避免 UTC 'Z' 字符串的日期被错误判读
      // （例如 2026-05-08T18:00:00Z 在 +8 时区其实是 5.9 02:00，
      //  按 UTC substring(0,10) 是 5.8，会被误判为已逾期/正常周期）
      const naiveDueDate = RepeatUtils.toLocalNaive(todo.due_date);
      const dueDateKey = String(naiveDueDate).substring(0, 10);
      let completions = RepeatUtils.parseCompletions(todo.completions);
      const isDoneToday = completions.includes(todayKey);

      if (isDoneToday) {
        // Uncheck: remove today from completions, reset due_date to today (preserve time part)
        completions = completions.filter(d => d !== todayKey);
        const timePart = naiveDueDate.length > 10 ? naiveDueDate.substring(10) : '';
        return this.todoDAO.update(id, {
          completions: JSON.stringify(completions),
          due_date: todayKey + timePart
        });
      }

      // 下一周期尚未到达时不可提前完成；但上面的“撤销今天完成”必须仍然可用。
      if (dueDateKey > todayKey) return todo;

      // Check: add today to completions, advance due_date
      completions.push(todayKey);
      // GC old completions (keep 90 days)
      completions = RepeatUtils.gcCompletions(completions, 90);
      // 逾期修正：如果 due_date < 今天，从今天开始推进，避免推进后仍落在过去
      const baseDueDate = RepeatUtils.adjustOverdueDueDate(naiveDueDate);
      const nextDueDate = RepeatUtils.calculateNextDueDate(
        baseDueDate, todo.repeat_type, todo.repeat_interval, todo.repeat_days
      );
      return this.todoDAO.update(id, {
        completions: JSON.stringify(completions),
        due_date: nextDueDate || todo.due_date
      });
    }

    // Non-recurring: standard toggle
    const newStatus = todo.is_completed ? 0 : 1;
    return this.todoDAO.update(id, { is_completed: newStatus });
  }

  /**
   * 为待办事项累加专注时长
   */
  addFocusTime(id, durationSeconds) {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new Error(tr('专注时长必须为正数'));
    }

    const existingTodo = this.todoDAO.findById(id);
    if (!existingTodo) {
      throw new Error(tr('待办事项不存在'));
    }

    return this.todoDAO.addFocusTime(id, durationSeconds);
  }

  /**
   * 获取统计信息
   */
  getTodoStats() {
    return this.todoDAO.getStats();
  }

  /**
   * 获取优先级统计
   */
  getPriorityStats() {
    return this.todoDAO.getPriorityStats();
  }

  /**
   * 获取待办事项标签统计
   */
  getTodoTagStats() {
    return this.todoDAO.getTodoTagStats();
  }

  /**
   * 获取指定日期的待办事项
   */
  getTodosByDate(dateString) {
    return this.todoDAO.findByDate(dateString);
  }

  /**
   * 获取今日到期的待办事项
   */
  getTodosDueToday() {
    return this.todoDAO.findDueToday();
  }

  /**
   * 获取逾期的待办事项
   */
  getOverdueTodos() {
    return this.todoDAO.findOverdue();
  }

  /**
   * 搜索待办事项
   */
  searchTodos(query) {
    return this.todoDAO.search(query);
  }

  /**
   * 按优先级排序获取待办事项
   */
  getTodosByPriority() {
    return this.todoDAO.findByPriority();
  }

  /**
   * 按截止时间排序获取待办事项
   */
  getTodosByDueDate() {
    return this.todoDAO.findByDueDate();
  }

  /**
   * 按创建时间排序获取待办事项
   */
  getTodosByCreatedAt() {
    return this.todoDAO.findByCreatedAt();
  }

  /**
   * 批量更新待办事项
   */
  batchUpdateTodos(updates) {
    return this.todoDAO.batchUpdate(updates);
  }

  /**
   * 批量删除待办事项
   */
  batchDeleteTodos(ids) {
    // 获取要删除的todos的标签信息
    const todos = ids.map(id => this.todoDAO.findById(id)).filter(todo => todo);
    
    // 减少标签使用次数
    todos.forEach(todo => {
      if (todo.tags) {
        const tags = TagService.parseTags(todo.tags);
        if (tags.length > 0) {
          this.tagService.decreaseTagsUsage(tags);
        }
      }
    });
    
    return this.todoDAO.batchDelete(ids);
  }

  /**
   * 批量完成待办事项 (Schedule model aware)
   */
  batchCompleteTodos(ids) {
    let count = 0;
    ids.forEach(id => {
      try {
        const todo = this.todoDAO.findById(id);
        if (!todo) return;
        // For recurring todos, check if already completed for today via completions array
        if (todo.repeat_type && todo.repeat_type !== 'none') {
          const isAlreadyDone = RepeatUtils.isCompletedForToday(todo.completions, todo.repeat_type);
          if (!isAlreadyDone) {
            this.toggleTodoComplete(id);
            count++;
          }
        } else if (!todo.is_completed) {
          this.toggleTodoComplete(id);
          count++;
        }
      } catch (_) { /* skip */ }
    });
    return count;
  }

  /**
   * 导入待办事项
   */
  importTodos(todos) {
    let successCount = 0;
    let failureCount = 0;
    const errors = [];

    todos.forEach((todoData, index) => {
      try {
        const todo = this.createTodo(todoData);
        if (todoData.is_completed) this.setTodoCompleted(todo.id, true);
        successCount++;
      } catch (error) {
        failureCount++;
        errors.push({
          index,
          error: error.message,
          data: todoData
        });
      }
    });

    const result = {
      success: successCount,
      failure: failureCount,
      total: todos.length,
      errors
    };

    this.emit('todos-imported', result);
    return result;
  }

  /**
   * 导出待办事项
   */
  exportTodos(options: Record<string, any> = {}) {
    const todos = this.getAllTodos(options);
    return {
      version: '2.0',
      exportTime: new Date().toISOString(),
      data: {
        todos: todos.map(todo => ({
          content: todo.content,
          is_completed: Boolean(todo.is_completed),
          is_important: Boolean(todo.is_important),
          is_urgent: Boolean(todo.is_urgent),
          due_date: todo.due_date,
          created_at: todo.created_at,
          completed_at: todo.completed_at
        }))
      }
    };
  }

  /**
   * 处理重复任务 (Schedule model: no longer clones, kept for API compatibility)
   */
  handleRecurringTodo(todo) {
    // Schedule model: completions are tracked in-place, no cloning needed.
    // This method is retained for backward compatibility but is now a no-op.
    return null;
  }

  /**
   * 获取重复事项
   */
  getRecurringTodos() {
    return this.todoDAO.findRecurringTodos();
  }

  /**
   * 处理到期的重复事项 (Schedule model: no-op, kept for API compatibility)
   */
  processRecurringTodos() {
    // Schedule model: recurring todos are handled in-place via toggleTodoComplete.
    // No periodic processing needed.
    return {
      processedCount: 0,
      newTodos: []
    };
  }

  /**
   * 检查并通知到期的待办事项
   */
  checkAndNotifyDueTodos() {
    try {
      const dueTodos = this.getDueTodosForNotification();
      
      if (this.notificationService && dueTodos.length > 0) {
        this.notificationService.handleDueTodos(dueTodos);
      }
    } catch (error) {
      console.error('检查到期待办事项时出错:', error);
    }
  }

  /**
   * 获取需要通知的到期待办事项
   * @returns {Array} 到期的待办事项列表
   */
  getDueTodosForNotification() {
    const now = new Date();
    const dueTodos = [];

    // 获取今日到期的待办事项
    const todayDue = this.getTodosDueToday();
    dueTodos.push(...todayDue);

    // 获取逾期的待办事项
    const overdue = this.getOverdueTodos();
    dueTodos.push(...overdue);

    // 获取即将到期的待办事项（未来1小时内）
    const soonDue = this.getTodosDueSoon(60); // 60分钟内
    dueTodos.push(...soonDue);

    // 去重（避免同一个待办事项出现在多个列表中）
    const uniqueTodos = dueTodos.filter((todo, index, self) => 
      index === self.findIndex(t => t.id === todo.id)
    );

    return uniqueTodos;
  }

  /**
   * 获取即将到期的待办事项
   * @param {number} minutesAhead - 提前多少分钟
   * @returns {Array} 即将到期的待办事项列表
   */
  getTodosDueSoon(minutesAhead = 60) {
    try {
      const db = this.todoDAO.getDB();
      const nowUTC = TimeZoneUtils.nowUTC();
      const soonTimeUTC = TimeZoneUtils.addMinutesUTC(minutesAhead);
      
      console.log(`[TodoService] 查询即将到期的待办事项 (${minutesAhead}分钟内):`);
      console.log(`  - 当前时间 (UTC): ${nowUTC}`);
      console.log(`  - 截止时间 (UTC): ${soonTimeUTC}`);
      
      const stmt = db.prepare(`
         SELECT * FROM todos 
         WHERE is_completed = 0 
           AND due_date > ?
           AND due_date <= ?
         ORDER BY due_date ASC
       `);
      
      const results = stmt.all(nowUTC, soonTimeUTC);
      console.log(`  - 找到 ${results.length} 个即将到期的待办事项`);
      
      return results;
    } catch (error) {
      console.error('获取即将到期的待办事项时出错:', error);
      return [];
    }
  }

  /**
   * 手动触发通知检查（用于测试）
   */
  triggerNotificationCheck() {
    this.checkAndNotifyDueTodos();
  }
}

export = TodoService;
