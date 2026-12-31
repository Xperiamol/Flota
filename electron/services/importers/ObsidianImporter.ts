import BaseImporter = require('./BaseImporter');
import path = require('path');
const fs = require('fs').promises;
import fileTimesModule = require('../../utils/fileTimes')
const { getFileTimes } = fileTimesModule;
import nativeCoreModule = require('../nativeCore')
const { parseObsidianNotes } = nativeCoreModule;
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule;

const BATCH_SIZE = 32;

/**
 * Obsidian 导入器
 * 专门处理 Obsidian 格式的 Markdown 文件
 * 支持：
 * - YAML Front-matter
 * - [[WikiLinks]] 内部链接
 * - ![[image.png]] 图片嵌入
 * - 标签 #tag
 * - 附件路径重映射
 */
class ObsidianImporter extends BaseImporter {
  config: any
  linkMap: Map<any, any>
  stats: any
  imageIndex: Map<any, any>
  importedImages: Map<any, any>

  constructor(noteService, imageStorageService) {
    super(noteService, imageStorageService);
    
    // Obsidian 配置
    this.config = {
      // 附件文件夹名称（可配置）
      attachmentFolders: ['attachments', 'assets', 'files', '_resources'],
      // 图片扩展名
      imageExtensions: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp'],
      // 是否转换 WikiLinks 为标准 Markdown 链接
      convertWikiLinks: true,
      // 是否保留 Front-matter
      preserveFrontMatter: true,
      // 是否导入链接的笔记
      followLinks: false
    };

    // 链接映射表（原文件名 -> 新笔记ID）
    this.linkMap = new Map();
  }

  /**
   * 导入 Obsidian vault
   * @param {object} options - 导入选项
   * @returns {Promise<object>} 导入结果
   */
  async import(options: Record<string, any>) {
    const { 
      folderPath, 
      config = {},
      importAttachments = true,
      createCategories = true 
    } = options;

    // 合并配置
    this.config = { ...this.config, ...config };
    this.resetStats();

    try {
      // 验证文件夹
      const stats = await fs.stat(folderPath);
      if (!stats.isDirectory()) {
        return {
          success: false,
          error: tr('指定的路径不是文件夹')
        };
      }

      // 扫描所有 Markdown 文件
      const files = await this.scanFolder(folderPath, true, (filePath) => {
        return this.isSupportedFile(filePath);
      });

      this.stats.totalFiles = files.length;
      this.emit('import-started', { 
        totalFiles: files.length, 
        vaultPath: folderPath 
      });

      // Obsidian 默认按文件名在整个库里找附件（![[pic.png]] 不带路径），先建一份文件名索引；
      // 同一张图被多篇笔记引用时只复制一次
      this.imageIndex = importAttachments ? await this.buildImageIndex(folderPath) : new Map();
      this.importedImages = new Map();

      const noteResults = [];
      let batch;
      for (let i = 0; i < files.length; i++) {
        const filePath = files[i];
        this.emit('file-processing', { 
          filePath, 
          current: i + 1, 
          total: files.length,
          phase: 'importing'
        });

        try {
          if (i % BATCH_SIZE === 0) {
            batch = await this.readBatch(files.slice(i, i + BATCH_SIZE), importAttachments);
          }
          const file = batch[i % BATCH_SIZE];
          if (file.status === 'rejected') throw file.reason;
          const parsed = file.value;
          const noteData = await this.buildNoteData(parsed, filePath);
          
          if (noteData) {
            // 如果启用分类，根据文件夹结构创建分类
            if (createCategories) {
              noteData.category = this.extractCategory(filePath, folderPath);
            }

            // 图片在保存前就复制进应用图片目录并改写引用：保存后再 updateNote 会把修改时间改成现在
            if (importAttachments) {
              noteData.content = await this.importNoteImages(noteData.content, parsed.images, filePath, folderPath);
            }

            const result = await this.saveNote(noteData);
            if (!result?.success || !result.data) {
              throw new Error(result?.error || tr('保存笔记失败'));
            }
            
            // 记录文件名到笔记ID的映射
            const fileName = path.basename(filePath, path.extname(filePath));
            this.linkMap.set(fileName, result.data.id);
            
            noteResults.push({ 
              filePath, 
              noteId: result.data.id, 
              success: true, 
              data: result.data 
            });
            this.stats.successCount++;
          } else {
            this.stats.skippedCount++;
          }
        } catch (error) {
          this.stats.errorCount++;
          this.addError(filePath, error.message);
          noteResults.push({ filePath, success: false, error: error.message });
        }
      }

      this.emit('import-completed', this.stats);

      return {
        success: true,
        data: {
          ...this.stats,
          results: noteResults,
          linkMap: Object.fromEntries(this.linkMap)
        }
      };
    } catch (error) {
      this.emit('import-error', { error: error.message });
      return {
        success: false,
        error: error.message
      };
    }
  }

  parseTexts(files, importAttachments) {
    return parseObsidianNotes(
      files.map(({ text, filePath }) => ({ text, fallbackTitle: path.basename(filePath, path.extname(filePath)) })),
      Boolean(this.config.convertWikiLinks),
      importAttachments ? this.config.imageExtensions : [],
      process.platform === 'win32'
    );
  }

  async readBatch(paths, importAttachments) {
    const files = await Promise.allSettled(paths.map(async filePath => ({ text: await this.readFile(filePath), filePath })));
    const readable = files.filter(file => file.status === 'fulfilled');
    if (!readable.length) return files;

    try {
      const parsed = await this.parseTexts(readable.map(file => file.value), importAttachments);
      readable.forEach((file, index) => { file.value = parsed[index]; });
    } catch (reason) {
      readable.forEach(file => Object.assign(file, { status: 'rejected', reason }));
    }
    return files;
  }

  async parseFile(content, filePath) {
    try {
      const [parsed] = await this.parseTexts([{ text: content, filePath }], false);
      return await this.buildNoteData(parsed, filePath);
    } catch (error) {
      this.addError(tr('解析文件失败: {0}', filePath), error.message);
      throw error;
    }
  }

  async buildNoteData(parsed, filePath) {
    const frontMatter = parsed.frontMatter ? Object.fromEntries(parsed.frontMatter) : null;
    const fileTimes = await getFileTimes(filePath);
    const created = frontMatter?.created || frontMatter?.date;
    const updated = frontMatter?.updated || frontMatter?.modified;
    return {
      title: parsed.title,
      content: parsed.content,
      tags: parsed.tags,
      category: frontMatter?.category || 'default',
      note_type: 'markdown',
      metadata: {
        source: 'obsidian',
        originalPath: filePath,
        frontMatter: this.config.preserveFrontMatter ? frontMatter : null
      },
      created_at: created && !Number.isNaN(new Date(created).getTime()) ? String(created) : fileTimes.created_at,
      updated_at: updated && !Number.isNaN(new Date(updated).getTime()) ? String(updated) : fileTimes.updated_at
    };
  }

  /**
   * 把笔记里引用的本地图片复制进应用图片目录，并把引用改写成 ![alt](images/xxx)
   * @param {string} content - 笔记内容
   * @param {Array<object>} images - 笔记内的图片引用
   * @param {string} notePath - 笔记文件路径
   * @param {string} vaultPath - Vault 根路径
   * @returns {Promise<string>} 改写后的内容
   */
  async importNoteImages(content: string, images, notePath: string, vaultPath: string) {
    let result = content;
    for (const imageRef of images) {
      const source = this.resolveImagePath(imageRef.path, notePath, vaultPath);
      if (!source) {
        this.addWarning(imageRef.path, tr('找不到图片（{0}）', path.basename(notePath)));
        continue;
      }
      let stored = this.importedImages?.get(source);
      if (!stored) {
        stored = await this.processImage(source, vaultPath);
        if (!stored) continue;
        this.importedImages?.set(source, stored);
      }
      result = result.split(imageRef.original).join(`![${imageRef.alt}](${stored})`);
    }
    return result;
  }

  /**
   * 建立 vault 内图片的文件名索引（小写文件名 -> 绝对路径，重名时取先找到的）
   * @param {string} vaultPath - Vault 根路径
   * @returns {Promise<Map<string, string>>}
   */
  async buildImageIndex(vaultPath: string) {
    const index = new Map();
    const walk = async (dir) => {
      let entries;
      try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(fullPath);
        else if (entry.isFile() && this.config.imageExtensions.includes(path.extname(entry.name).toLowerCase())) {
          const key = entry.name.toLowerCase();
          if (!index.has(key)) index.set(key, fullPath);
        }
      }
    };
    await walk(vaultPath);
    return index;
  }

  /**
   * 解析图片路径
   * @param {string} imagePath - 图片路径（可能是相对路径或附件名）
   * @param {string} notePath - 笔记文件路径
   * @param {string} vaultPath - Vault 根路径
   * @returns {string|null} 解析后的绝对路径
   */
  resolveImagePath(imagePath: string, notePath: string, vaultPath: string) {
    // 如果是绝对路径，直接返回
    if (path.isAbsolute(imagePath)) {
      return imagePath;
    }

    // 如果是 URL，跳过
    if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) {
      return null;
    }

    // 策略1：相对于笔记文件的路径
    const relativeToNote = path.join(path.dirname(notePath), imagePath);
    
    // 策略2：在常见附件文件夹中查找
    const attachmentPaths = this.config.attachmentFolders.map(folder => 
      path.join(vaultPath, folder, path.basename(imagePath))
    );

    // 策略3：在 vault 根目录查找
    const rootPath = path.join(vaultPath, imagePath);

    // 策略4：按文件名在整个 vault 里找（Obsidian 默认的"尽可能短的路径"写法）
    const indexed = this.imageIndex?.get(path.basename(imagePath).toLowerCase());

    // 返回第一个存在的路径
    const candidates = [relativeToNote, ...attachmentPaths, rootPath, indexed].filter(Boolean);
    
    for (const candidate of candidates) {
      try {
        // 同步检查文件是否存在（因为这里需要快速判断）
        const fs = require('fs');
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      } catch {
        // 继续尝试下一个
      }
    }

    return null;
  }

  /**
   * 从路径提取分类
   * @param {string} filePath - 文件路径
   * @param {string} vaultPath - Vault 路径
   * @returns {string} 分类名称
   */
  extractCategory(filePath: string, vaultPath: string) {
    const relativePath = path.relative(vaultPath, path.dirname(filePath));
    
    // 如果在根目录，返回 default
    if (!relativePath || relativePath === '.') {
      return 'default';
    }
    
    // 使用第一级文件夹作为分类
    const firstFolder = relativePath.split(path.sep)[0];
    return firstFolder || 'default';
  }

  /**
   * 检查文件是否支持
   */
  isSupportedFile(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return ['.md', '.markdown'].includes(ext);
  }

  /**
   * 获取支持的文件扩展名
   */
  getSupportedExtensions() {
    return ['.md', '.markdown'];
  }

  /**
   * 获取导入器名称
   */
  getName() {
    return 'Obsidian Importer';
  }

  /**
   * 获取导入器描述
   */
  getDescription() {
    return 'Import notes from Obsidian vaults with support for WikiLinks, Front-matter, and attachments';
  }

  /**
   * 更新配置
   * @param {object} newConfig - 新配置
   */
  updateConfig(newConfig: Record<string, any>) {
    this.config = { ...this.config, ...newConfig };
  }

  /**
   * 获取当前配置
   */
  getConfig() {
    return { ...this.config };
  }
}

export = ObsidianImporter;
