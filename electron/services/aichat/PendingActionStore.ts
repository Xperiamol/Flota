/**
 * 待确认动作（写入类工具的二次确认）。
 */

import constantsModule = require('./constants')
const { ACTION_LABELS } = constantsModule;

// 待确认动作的存活时长。超过后视为过期，确认时直接拒绝，避免历史确认卡/重启后残留卡被重放。
const PENDING_ACTION_TTL_MS = 10 * 60 * 1000;

class PendingActionStore {
  mem0Service: import('../Mem0Service')
  _pendingActions: Map<any, any>

  constructor({ mem0Service }) {
    this.mem0Service = mem0Service;
    this._pendingActions = new Map();
  }

  // 惰性清理：每次写入/读取顺带清掉过期项，避免 Map 无限增长。
  _sweepExpired(now = Date.now()) {
    for (const [id, action] of this._pendingActions) {
      if (action.expiresAt && action.expiresAt <= now) this._pendingActions.delete(id);
    }
  }

  /** @param {object} [extra] { preview }：确认卡上展示的修改前后对比 */
  async create(name, args, context = null, extra: Record<string, any> = {}) {
    const now = Date.now();
    this._sweepExpired(now);
    const actionId = `${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const memoryReview = await this._getMemoryReview(name, args);
    const action = {
      id: actionId,
      name,
      label: ACTION_LABELS[name] || name,
      args,
      // 创建时上下文快照（如当前笔记 id/标题），确认时据此定位目标，避免用户切换后改错对象。
      context: context && typeof context === 'object' ? context : null,
      memoryReview,
      preview: extra?.preview || null,
      createdAt: now,
      expiresAt: now + PENDING_ACTION_TTL_MS
    };
    this._pendingActions.set(actionId, action);

    return {
      requiresConfirmation: true,
      actionId,
      name,
      label: action.label,
      args,
      context: action.context,
      summary: this._summarizeAction(name, args, extra?.preview),
      confirmationHint: '确认卡已显示。请等待用户点击卡片或输入简短确认；不要再次调用同一写入工具创建重复计划。',
      memoryReview,
      ...(extra?.preview ? { preview: extra.preview } : {})
    };
  }

  // 只读校验：确认前判断动作是否仍有效（存在且未过期），不消费。
  peek(actionId) {
    const action = this._pendingActions.get(actionId);
    if (!action) return null;
    if (action.expiresAt && action.expiresAt <= Date.now()) {
      this._pendingActions.delete(actionId);
      return null;
    }
    return action;
  }

  take(actionId) {
    const action = this._pendingActions.get(actionId);
    if (!action) return null;
    this._pendingActions.delete(actionId);
    if (action.expiresAt && action.expiresAt <= Date.now()) return null;
    return action;
  }

  async _getMemoryReview(name, args: Record<string, any> = {}) {
    if (!['add_memory', 'update_memory'].includes(name)) return null;
    if (!this.mem0Service?.isAvailable() || !args.content?.trim()) return null;

    try {
      const similar = await this.mem0Service.searchMemories('current_user', args.content.trim(), { limit: 3, touch: false });
      const candidates = (similar || [])
        .filter((item) => item?.content)
        .map((item) => ({
          id: item.id,
          content: String(item.content).slice(0, 180),
          score: item.score,
          category: item.category,
          memory_layer: item.memory_layer
        }));

      if (candidates.length === 0) return null;

      const highSimilarity = candidates.some((item) => Number(item.score || 0) >= 0.72);
      return {
        level: highSimilarity ? 'warning' : 'info',
        summary: highSimilarity
          ? '发现相似记忆，请确认是更新旧记忆还是新增一条'
          : '找到可能相关的既有记忆',
        candidates
      };
    } catch (error) {
      return { level: 'info', summary: `相似记忆检查失败：${error.message}`, candidates: [] };
    }
  }

  _summarizeAction(name, args: Record<string, any> = {}, preview = null) {
    const repeatLabel = (todo: Record<string, any> = {}) => {
      if (!todo.repeat_type || todo.repeat_type === 'none') return '';
      const interval = Number(todo.repeat_interval) > 1 ? Number(todo.repeat_interval) : 1;
      const unit = {
        daily: '天',
        weekly: '周',
        monthly: '月',
        yearly: '年'
      }[todo.repeat_type];
      return unit ? `（${interval > 1 ? `每${interval}${unit}` : `每${unit}`}）` : '';
    };

    switch (name) {
      case 'update_settings': return require('./tools/handlers/settings').summarizeChanges(args.changes);
      case 'create_note': return `创建笔记「${args.title || '未命名'}」`;
      case 'schedule_task': {
        const { REPEAT_LABELS } = require('./tools/handlers/automation');
        const time = Date.parse(String(args.at || ''));
        const when = Number.isFinite(time) ? new Date(time).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : String(args.at || '');
        return `定时任务「${args.title || '未命名'}」：${args.repeat && args.repeat !== 'once' ? `${REPEAT_LABELS[args.repeat] || args.repeat}，从 ${when} 开始` : when}`;
      }
      case 'cancel_scheduled_task': return `取消定时任务 ${args.id || ''}`;
      case 'save_document': return `保存长文《${args.title || '未命名'}》${args.chars ? `，约 ${args.chars} 字` : ''}`;
      case 'edit_note': {
        const title = args.title ? `，标题改为「${args.title}」` : '';
        if (preview?.mode === 'partial') return `修改笔记 #${args.id} 中的 ${preview.total} 处内容${title}`;
        if (preview?.mode === 'rewrite') return `改写笔记 #${args.id}（变动约 ${preview.changedLines} 行）${title}`;
        return `编辑笔记 #${args.id}${title}`;
      }
      case 'edit_notes': {
        const list = Array.isArray(args.edits) ? args.edits : [];
        return `批量编辑 ${list.length} 条笔记`;
      }
      case 'create_whiteboard': return `创建画布「${args.title || '未命名画布'}」`;
      case 'update_whiteboard': {
        const how = args.patch ? '局部修改' : (args.mode || args.action) === 'replace' ? '整张重画' : (args.canvas || args.mermaid) ? '追加内容' : (args.action || '');
        return `修改画布 #${args.target_note_id || '当前'}${how ? `（${how}）` : ''}`;
      }
      case 'create_todo': {
        const subtaskCount = Array.isArray(args.subtasks) ? args.subtasks.length : 0;
        const parentLabel = args.parent_id != null ? `，作为待办 #${args.parent_id} 的子任务` : '';
        return `创建待办「${args.content || '未命名待办'}」${repeatLabel(args)}${parentLabel}${args.source_note_id ? `，关联笔记 #${args.source_note_id}${args.embed_in_note ? '并插入待办清单' : ''}` : ''}${subtaskCount ? `，含 ${subtaskCount} 个子任务` : ''}`;
      }
      case 'create_todos': {
        const list = Array.isArray(args.todos) ? args.todos : [];
        const first = list[0]?.content || '';
        const subtaskCount = list.reduce((count, todo) => count + (Array.isArray(todo?.subtasks) ? todo.subtasks.length : 0), 0);
        return `批量创建 ${list.length} 条待办${subtaskCount ? `，含 ${subtaskCount} 个子任务` : ''}${first ? `：${first}…` : ''}${args.source_note_id ? `；关联笔记 #${args.source_note_id}${args.embed_in_note ? '并插入待办清单' : ''}` : ''}`;
      }
      case 'create_widget': return `生成组件：${String(args.widget_name || args.instruction || '').slice(0, 60)}`;
      case 'update_widget': return `修改组件：${String(args.summary || args.instruction || args.widget_name || '').slice(0, 60)}`;
      case 'create_widget_instance': return `新建实例「${args.name || '未命名'}」`;
      case 'add_widget_records': return `向实例写入 ${Array.isArray(args.records) ? args.records.length : 0} 条数据`;
      case 'add_memory': return `保存记忆「${String(args.content || '').slice(0, 40)}」`;
      case 'update_memory': return `更新记忆 #${args.id}`;
      default: return ACTION_LABELS[name] || name;
    }
  }
}

export = PendingActionStore;
