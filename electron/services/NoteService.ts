import NoteDAO = require('../dao/NoteDAO');
import blankNoteModule = require('../utils/blankNote')
const { isBlankNote } = blankNoteModule;
import TagService = require('./TagService');
import canvasSummariesModule = require('./canvasSummaries')
const { createCanvasSummaries } = canvasSummariesModule;
import eventsModule = require('events')
const { EventEmitter } = eventsModule;
import fileTimesModule = require('../utils/fileTimes')
const { toStoredTime } = fileTimesModule;
import notePrivacyModule = require('../utils/notePrivacy.mjs')
const { isLockedNote, isLockedContent } = notePrivacyModule;
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule;

// 画布正文里还带着视图位置：只挪过视图不算改过
const sameCanvas = (a, b) => {
  try {
    const [left, right] = [a, b].map((content) => {
      const { elements = [], fileMap = {} } = JSON.parse(content || '{}');
      return JSON.stringify([elements, fileMap]);
    });
    return left === right;
  } catch {
    return false;
  }
};

// 背景色、网格也没动，只是平移或缩放：视图位置照存，修改时间不变
const onlyViewMoved = (a, b) => {
  if (!sameCanvas(a, b)) return false;
  const [left, right] = [a, b].map((content) => {
    const { viewBackgroundColor = '#ffffff', gridModeEnabled = false } = JSON.parse(content || '{}').appState || {};
    return `${viewBackgroundColor}|${Boolean(gridModeEnabled)}`;
  });
  return left === right;
};

class NoteService extends EventEmitter {
  noteDAO: import('../dao/NoteDAO')
  dbManager: ReturnType<typeof import('../dao/DatabaseManager').getInstance>
  canvasSummaries: Record<string, any>
  autoSaveTimers: Map<any, any>

  constructor() {
    super();
    this.noteDAO = new NoteDAO();
    this.dbManager = this.noteDAO.dbManager;
    this.canvasSummaries = createCanvasSummaries(this.noteDAO);
    this.autoSaveTimers = new Map(); // 存储自动保存定时器
  }

  async listVersions(id) {
    return { success: true, data: this.noteDAO.listVersions(id) };
  }

  async getVersion(id, versionId) {
    return { success: true, data: this.noteDAO.getVersion(id, versionId) };
  }

  async restoreVersion(id, versionId, revision) {
    const note = this.noteDAO.restoreVersion(id, versionId, revision);
    this.emit('note-updated', note);
    return { success: true, data: note };
  }

  /**
   * 创建新笔记
   */
  async createNote(noteData, { external = false }: { external?: boolean } = {}) {
    if (external && isLockedContent(noteData?.content)) return { success: false, error: tr('笔记已上锁') };
    try {
      // 确保noteData存在并设置默认值
      const safeNoteData = {
        title: String(noteData?.title || '').trim(),
        content: noteData?.content || '',
        tags: noteData?.tags || [],
        category: noteData?.category || 'default',
        // 兼容历史调用方: 有的传 note_type, 有的传 type
        note_type: noteData?.note_type || noteData?.type || 'markdown'
      };
      
      // 使用TagService规范化标签
      const tagsString = TagService.formatTags(TagService.parseTags(safeNoteData.tags));

      // 导入时带上原来的时间，笔记才会落在日历上它真正写成的那天；无效或晚于现在的时间忽略
      const createdAt = toStoredTime(noteData?.created_at);
      const updatedAt = createdAt ? toStoredTime(noteData?.updated_at) : null;

      const notePayload = {
        title: safeNoteData.title,
        content: safeNoteData.content,
        tags: tagsString,
        category: safeNoteData.category,
        note_type: safeNoteData.note_type,
        ...(createdAt ? { created_at: createdAt, updated_at: updatedAt && updatedAt > createdAt ? updatedAt : createdAt } : {}),
        ...(noteData?.meta ? { meta: noteData.meta } : {})
      };

      const note = this.noteDAO.create(notePayload);
      
      this.emit('note-created', note);
      return {
        success: true,
        data: note
      };
    } catch (error) {
      console.error('创建笔记失败:', error);

      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 获取笔记详情
   */
  async getNoteById(id, { includeLocked = true }: { includeLocked?: boolean } = {}) {
    try {
      const note = this.noteDAO.findById(id);
      if (!note || (!includeLocked && isLockedNote(note))) {
        return {
          success: false,
          error: tr('笔记不存在')
        };
      }
      
      return {
        success: true,
        data: note
      };
    } catch (error) {
      console.error('获取笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 编辑器不是从库里现在这一版改起的：两份里会丢掉的那一份另存成笔记。
   * 默认留下库里的（编辑器正开着，以手上的为准）；keepMineAsCopy 时留下送来的这份。
   */
  keepOverwrittenVersion(id, incoming, baseContent, keepMineAsCopy) {
    if (typeof baseContent !== 'string' || typeof incoming.content !== 'string') return null;
    const current = this.noteDAO.findById(id);
    const stored = current?.content || '';
    if (!current || stored === baseContent || stored === incoming.content || isLockedNote(current)) return null;
    if (current.note_type === 'whiteboard' && (sameCanvas(stored, baseContent) || sameCanvas(stored, incoming.content))) return null;
    const content = keepMineAsCopy ? incoming.content : stored;
    if (!content.trim()) return null;
    const copy = this.noteDAO.create({
      title: `${current.title || tr('未命名笔记')} · ${tr('另一处的修改')}`,
      content,
      tags: current.tags,
      category: current.category,
      note_type: current.note_type,
    });
    this.emit('note-created', copy);
    return { id: copy.id, title: copy.title };
  }

  /**
   * 更新笔记
   * @param {boolean} silent - 是否静默更新（不触发事件）
   */
  async updateNote(id, noteData, silent = false, { external = false }: { external?: boolean } = {}) {
    let normalizedData = { ...noteData };

    // 规范化 tags 参数：如果是数组则转换为逗号分隔的字符串
    if (normalizedData.tags !== undefined) {
      if (Array.isArray(normalizedData.tags)) {
        normalizedData.tags = normalizedData.tags.join(',');
      } else if (typeof normalizedData.tags !== 'string') {
        normalizedData.tags = '';
      }
    }

    if (normalizedData.title !== undefined) {
      normalizedData.title = String(normalizedData.title || '').trim();
    }

    // 修改创建时间（日历里拖动、信息面板里编辑）：统一存成 UTC 的 SQLite 时间格式，不允许晚于现在
    if (normalizedData.created_at !== undefined) {
      const date = new Date(normalizedData.created_at);
      if (Number.isNaN(date.getTime())) return { success: false, error: tr('创建时间格式不正确') };
      if (date.getTime() > Date.now() + 60 * 1000) return { success: false, error: tr('创建时间不能晚于现在') };
      normalizedData.created_at = date.toISOString().replace('T', ' ').slice(0, 19);
    }

    const blocked = () => external && (isLockedNote(this.noteDAO.findById(id)) || isLockedContent(normalizedData.content));
    try {
      if (blocked()) return { success: false, error: tr('笔记已上锁') };
      // A stale editor must never overwrite a lock applied from another window.
      if (normalizedData.expectedVaultContent !== undefined || normalizedData.content !== undefined) {
        const current = this.noteDAO.findById(id);
        const expected = normalizedData.expectedVaultContent;
        delete normalizedData.expectedVaultContent;
        if ((expected !== undefined && current?.content !== expected) ||
            (isLockedNote(current) && current.content !== normalizedData.content && expected !== current.content)) {
          return { success: false, error: tr('笔记已上锁或已更新，请重新打开') };
        }
        if (current?.note_type === 'whiteboard' && (normalizedData.note_type || 'whiteboard') === 'whiteboard'
            && normalizedData.updated_at === undefined
            && (normalizedData.title === undefined || normalizedData.title === current.title)
            && typeof normalizedData.content === 'string' && normalizedData.content !== current.content
            && onlyViewMoved(current.content, normalizedData.content)) {
          normalizedData.updated_at = current.updated_at;
        }
      }
      const { baseContent, keepMineAsCopy } = normalizedData;
      delete normalizedData.baseContent;
      delete normalizedData.keepMineAsCopy;
      const conflictCopy = this.keepOverwrittenVersion(id, normalizedData, baseContent, keepMineAsCopy);
      // 过期的重试：库里已经有更新的版本，只留下副本，不碰现在的正文
      if (conflictCopy && keepMineAsCopy) {
        return { success: true, data: this.noteDAO.findById(id), conflictCopy };
      }
      // 清除自动保存定时器
      this.clearAutoSaveTimer(id);
      
      const note = this.noteDAO.update(id, normalizedData, { includeLocked: !external });
      if (!note) {
        return {
          success: false,
          error: tr('笔记不存在')
        };
      }
      
      // 只在非静默模式下触发事件
      if (!silent) {
        this.emit('note-updated', note);
      }
      return {
        success: true,
        data: note,
        ...(conflictCopy ? { conflictCopy } : {})
      };
    } catch (error) {
      console.error('更新笔记失败:', error);

      // 命中数据库损坏错误时，自动修复一次并重试，减少用户手动介入
      if (this.dbManager?.isCorruptionError?.(error)) {
        const repairResult = await this.dbManager.tryRepairOnCorruption(error, 'NoteService.updateNote');

        if (repairResult.success) {
          try {
            if (blocked()) return { success: false, error: tr('笔记已上锁') };
            const retriedNote = this.noteDAO.update(id, normalizedData, { includeLocked: !external });
            if (!retriedNote) {
              return { success: false, error: tr('笔记不存在') };
            }

            if (!silent) {
              this.emit('note-updated', retriedNote);
            }

            return { success: true, data: retriedNote };
          } catch (retryError) {
            console.error('数据库修复后重试更新仍失败:', retryError);
            return {
              success: false,
              error: this.dbManager.getCorruptionGuidanceMessage()
            };
          }
        }

        return {
          success: false,
          error: repairResult.error || this.dbManager.getCorruptionGuidanceMessage()
        };
      }

      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 自动保存笔记
   */
  async autoSaveNote(id, noteData, delay = 0) {
    // 取消之前的自动保存定时器，避免竞态
    this.clearAutoSaveTimer(id)

    try {
      const result = await this.updateNote(id, noteData)
      if (result && result.success) {
        this.emit('note-auto-saved', (result as { data?: any }).data)
      }
      return result
    } catch (error) {
      console.error('自动保存失败:', error)
      throw error
    }
  }

  /**
   * 清除自动保存定时器
   */
  clearAutoSaveTimer(id) {
    const timer = this.autoSaveTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      this.autoSaveTimers.delete(id)
    }
  }

  /**
   * 删除笔记
   */
  async deleteNote(id) {
    try {
      const success = this.noteDAO.softDelete(id);
      if (!success) {
        return {
          success: false,
          error: tr('笔记不存在')
        };
      }
      
      // 清除自动保存定时器
      this.clearAutoSaveTimer(id);
      
      this.emit('note-deleted', { id });
      return {
        success: true,
        message: tr('笔记已删除')
      };
    } catch (error) {
      console.error('删除笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 恢复已删除的笔记
   */
  async restoreNote(id) {
    try {
      const success = this.noteDAO.restore(id);
      if (!success) {
        return {
          success: false,
          error: tr('笔记不存在')
        };
      }
      
      const note = this.noteDAO.findById(id);
      this.emit('note-restored', note);
      return {
        success: true,
        data: note
      };
    } catch (error) {
      console.error('恢复笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 「快速输入」的窗口关掉时，一个字没写的笔记直接清掉，不进回收站
   */
  async discardIfBlank(id) {
    if (!isBlankNote(this.noteDAO.findById(id))) return false;
    const result = await this.permanentDeleteNote(id);
    if (result.success) this.emit('note-deleted', { id, source: 'discard-blank' });
    return result.success;
  }

  /**
   * 永久删除笔记
   */
  async permanentDeleteNote(id) {
    try {
      const success = this.noteDAO.hardDelete(id);
      if (!success) {
        return {
          success: false,
          error: tr('笔记不存在')
        };
      }
      
      // 清除自动保存定时器
      this.clearAutoSaveTimer(id);
      
      this.emit('note-permanent-deleted', { id });
      return {
        success: true,
        message: tr('笔记已永久删除')
      };
    } catch (error) {
      console.error('永久删除笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 获取笔记列表
   */
  async getNotes(options: Record<string, any> = {}) {
    try {
      const canvasHits = options.search ? await this.canvasSummaries.matching(options.search) : undefined;
      const result = this.noteDAO.findAll({ ...options, canvasHits });
      if (options.omitCanvasContent) await this.canvasSummaries.attach(result.notes);
      return {
        success: true,
        data: result
      };
    } catch (error) {
      console.error('获取笔记列表失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /** 列表刷新和搜索：只返回调用方手里没有的笔记，见 NoteDAO.findChanged */
  async getChangedNotes(options: Record<string, any> = {}) {
    try {
      const canvasHits = options.query ? await this.canvasSummaries.matching(options.query) : undefined;
      const result = this.noteDAO.findChanged({ ...options, canvasHits });
      await this.canvasSummaries.attach(result.notes);
      return { success: true, data: result };
    } catch (error) {
      console.error('获取笔记列表失败:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * 获取一条随机笔记
   * @param {object} options
   * @param {boolean} [options.includeDeleted=false] 是否包含已删除笔记
   * @param {number} [options.pageSize=50] 每次批量读取的数量
   */
  async getRandomNote(options: Record<string, any> = {}) {
    const {
      includeDeleted = false,
      includeLocked = true,
      pageSize: rawPageSize = 50
    } = options

    const pageSize = Math.min(200, Math.max(1, Number(rawPageSize) || 50))

    try {
      const initialBatch = this.noteDAO.findAll({
        page: 1,
        limit: pageSize,
        includeDeleted,
        includeLocked,
        pinnedFirst: false,
        sortBy: 'updated_at',
        sortOrder: 'DESC'
      })

      const total = initialBatch?.pagination?.total || 0
      if (!total) {
        return {
          success: true,
          data: null
        }
      }

      const randomIndex = Math.floor(Math.random() * total)
      const targetPage = Math.floor(randomIndex / pageSize) + 1
      const offsetIndex = randomIndex % pageSize

      const batch = targetPage === 1
        ? initialBatch
        : this.noteDAO.findAll({
            page: targetPage,
            limit: pageSize,
            includeDeleted,
            includeLocked,
            pinnedFirst: false,
            sortBy: 'updated_at',
            sortOrder: 'DESC'
          })

      const note = Array.isArray(batch?.notes) ? batch.notes[offsetIndex] || batch.notes[0] || null : null

      return {
        success: true,
        data: note
      }
    } catch (error) {
      console.error('获取随机笔记失败:', error)
      return {
        success: false,
        error: error.message
      }
    }
  }

  /**
   * 获取置顶笔记
   */
  async getPinnedNotes() {
    try {
      const notes = this.noteDAO.findPinned();
      return {
        success: true,
        data: notes
      };
    } catch (error) {
      console.error('获取置顶笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 获取已删除的笔记
   */
  async getDeletedNotes(options: Record<string, any> = {}) {
    try {
      const result = this.noteDAO.findDeleted(options);
      return {
        success: true,
        data: result
      };
    } catch (error) {
      console.error('获取已删除笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 搜索笔记
   */
  async searchNotes(query, options: Record<string, any> = {}) {
    try {
      if (!query || query.trim() === '') {
        return {
          success: true,
          data: []
        };
      }
      
      const text = query.trim();
      const notes = this.noteDAO.search(text, { ...options, canvasHits: await this.canvasSummaries.matching(text) });
      return {
        success: true,
        data: notes
      };
    } catch (error) {
      console.error('搜索笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 切换笔记置顶状态
   */
  async togglePinNote(id) {
    try {
      const note = this.noteDAO.togglePin(id);
      if (!note) {
        return {
          success: false,
          error: tr('笔记不存在')
        };
      }
      
      this.emit('note-pin-toggled', note);
      return {
        success: true,
        data: note
      };
    } catch (error) {
      console.error('切换置顶状态失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 批量操作笔记
   */
  async batchUpdateNotes(ids, updates) {
    try {
      this.noteDAO.batchUpdate(ids, updates);
      this.emit('notes-batch-updated', { ids, updates });
      return {
        success: true,
        message: tr('已更新 {0} 条笔记', ids.length)
      };
    } catch (error) {
      console.error('批量更新笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 批量删除笔记
   */
  async batchDeleteNotes(ids) {
    try {
      this.noteDAO.batchDelete(ids);
      
      // 清除所有相关的自动保存定时器
      ids.forEach(id => this.clearAutoSaveTimer(id));
      
      this.emit('notes-batch-deleted', { ids });
      return {
        success: true,
        message: tr('已删除 {0} 条笔记', ids.length)
      };
    } catch (error) {
      console.error('批量删除笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 批量恢复笔记
   */
  async batchRestoreNotes(ids) {
    try {
      this.noteDAO.batchRestore(ids);
      
      this.emit('notes-batch-restored', { ids });
      return {
        success: true,
        message: tr('已恢复 {0} 条笔记', ids.length)
      };
    } catch (error) {
      console.error('批量恢复笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 批量永久删除笔记
   */
  async batchPermanentDeleteNotes(ids) {
    try {
      this.noteDAO.batchHardDelete(ids);
      
      // 清除所有相关的自动保存定时器
      ids.forEach(id => this.clearAutoSaveTimer(id));
      
      this.emit('notes-batch-permanent-deleted', { ids });
      return {
        success: true,
        message: tr('已永久删除 {0} 条笔记', ids.length)
      };
    } catch (error) {
      console.error('批量永久删除笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 清空回收站：永久删除所有已删除的笔记
   */
  async emptyTrash() {
    try {
      const ids = this.noteDAO.findDeletedIds();
      if (ids.length === 0) return { success: true, data: { count: 0 } };
      const result = await this.batchPermanentDeleteNotes(ids);
      return result.success ? { success: true, data: { count: ids.length, ids } } : result;
    } catch (error) {
      console.error('清空回收站失败:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * 获取最近修改的笔记
   */
  async getRecentNotes(limit = 10) {
    try {
      const notes = this.noteDAO.findRecent(limit);
      return {
        success: true,
        data: notes
      };
    } catch (error) {
      console.error('获取最近笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 获取笔记统计信息
   */
  async getNoteStats() {
    try {
      const stats = this.noteDAO.getStats();
      const categoryStats = this.noteDAO.countByCategory();
      
      return {
        success: true,
        data: {
          ...stats,
          categoryStats
        }
      };
    } catch (error) {
      console.error('获取笔记统计失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 获取笔记活动热力图数据（基于变更日志，精确到每天的真实活动次数）
   * @param {number} days - 统计最近天数
   */
  /**
   * 日历「笔记视图」的活动：每天改过哪些笔记（按变更日志；已同步的旧记录会被清理，只保证近期完整）
   * @returns {{ [day: string]: string[] }} day 为本地日期 YYYY-MM-DD，值是笔记的 sync_id（变更日志按 sync_id 记录）
   */
  async getActivityRange(startDay, endDay) {
    try {
      const rows = this.noteDAO.changeLog.getEntityActivity('note', startDay, endDay);
      const byDay = {};
      rows.forEach((row) => {
        if (!byDay[row.day]) byDay[row.day] = [];
        byDay[row.day].push(String(row.entity_id));
      });
      return { success: true, data: byDay };
    } catch (error) {
      console.error('获取笔记活动失败:', error);
      return { success: false, error: error.message };
    }
  }

  async getActivityHeatmap(days = 90) {
    try {
      const counts = this.noteDAO.changeLog.getDailyActivityCounts('note', days);
      return { success: true, data: counts };
    } catch (error) {
      console.error('获取笔记活动热力图失败:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * 导出笔记
   */
  async exportNotes(options: Record<string, any> = {}) {
    try {
      const { format = 'json', includeDeleted = false, category = null } = options;
      
      const notesResult = this.noteDAO.findAll({
        includeDeleted,
        category,
        limit: -1
      });
      
      const exportData = {
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        totalNotes: notesResult.notes.length,
        notes: notesResult.notes
      };
      
      if (format === 'json') {
        return {
          success: true,
          data: exportData,
          filename: `Flota-export-${new Date().toISOString().split('T')[0]}.json`
        };
      }
      
      // 可以扩展其他格式的导出
      return {
        success: false,
        error: tr('不支持的导出格式')
      };
    } catch (error) {
      console.error('导出笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 导入笔记
   */
  async importNotes(data) {
    try {
      if (!data.notes || !Array.isArray(data.notes)) {
        return {
          success: false,
          error: tr('无效的导入数据格式')
        };
      }
      
      let successCount = 0;
      let errorCount = 0;
      const errors = [];
      
      for (const noteData of data.notes) {
        try {
          const result = await this.createNote({
            title: noteData.title || '',
            content: noteData.content || '',
            tags: TagService.parseTags(noteData.tags),
            category: noteData.category || 'default',
            note_type: noteData.note_type === 'whiteboard' ? 'whiteboard' : 'markdown',
            created_at: noteData.created_at || noteData.createdAt,
            updated_at: noteData.updated_at || noteData.updatedAt
          });
          if (!result?.success) throw new Error(result?.error || tr('创建失败'));
          successCount++;
        } catch (error) {
          errorCount++;
          errors.push(tr('导入笔记失败: {0}', error.message));
        }
      }
      
      this.emit('notes-imported', { successCount, errorCount });
      
      return {
        success: true,
        data: {
          successCount,
          errorCount,
          errors: errors.slice(0, 10) // 只返回前10个错误
        }
      };
    } catch (error) {
      console.error('导入笔记失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 批量设置标签
   */
  async batchSetTags({ noteIds, tags, replaceMode = false }) {
    try {
      if (!Array.isArray(noteIds) || noteIds.length === 0) {
        return {
          success: false,
          error: tr('无效的笔记ID列表')
        };
      }

      if (!Array.isArray(tags)) {
        return {
          success: false,
          error: tr('无效的标签列表')
        };
      }

      // 规范化标签
      const normalizedTags = tags.filter(tag => tag && tag.trim()).map(tag => tag.trim());

      let updatedCount = 0;
      const errors = [];

      for (const noteId of noteIds) {
        try {
          const existingNote = this.noteDAO.findById(noteId);
          if (!existingNote) {
            errors.push(tr('笔记 {0} 不存在', noteId));
            continue;
          }

          let finalTags;
          if (replaceMode) {
            // 替换模式：直接使用新标签
            finalTags = normalizedTags;
          } else {
            // 追加模式：合并现有标签和新标签
            const existingTags = TagService.parseTags(existingNote.tags || '');
            const combinedTags = [...new Set([...existingTags, ...normalizedTags])];
            finalTags = combinedTags;
          }

          const finalTagsString = TagService.formatTags(finalTags);

          // 更新笔记标签
          if (finalTagsString === (existingNote.tags || '')) continue;
          const result = this.noteDAO.update(noteId, { tags: finalTagsString });

          // 标签使用次数由 NoteDAO.update 按实际笔记重算
          if (result) updatedCount++;
        } catch (error) {
          errors.push(tr('更新笔记 {0} 失败: {1}', noteId, error.message));
        }
      }

      return {
        success: true,
        data: {
          updatedCount,
          totalCount: noteIds.length,
          errors: errors.slice(0, 10) // 只返回前10个错误
        }
      };
    } catch (error) {
      console.error('批量设置标签失败:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 清理所有自动保存定时器
   */
  cleanup() {
    for (const [id, timer] of this.autoSaveTimers) {
      clearTimeout(timer);
    }
    this.autoSaveTimers.clear();
  }
}

export = NoteService;
