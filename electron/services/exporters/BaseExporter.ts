import BaseProcessor = require('../importers/BaseProcessor');

class BaseExporter extends BaseProcessor {
  noteService: import('../NoteService')

  async export(options): Promise<any> {
    throw new Error('子类必须实现 export 方法');
  }

  formatNote(note) {
    throw new Error('子类必须实现 formatNote 方法');
  }

  async getNotes(filters: Record<string, any> = {}) {
    // 列表查询默认只给一页（50 条）；导出要全部
    const options = { limit: -1, ...filters };
    const result = await this.noteService.getNotes(options);
    if (!result.success) throw new Error(result.error || '获取笔记失败');
    return result.data.notes || [];
  }

  async createExportDirectory(basePath) {
    await this.ensureDir(basePath);
    return basePath;
  }

  getName() { return 'Base Exporter'; }
  getDescription() { return '通用导出器基类'; }
  getSupportedFormat() { return 'unknown'; }
}

export = BaseExporter;
