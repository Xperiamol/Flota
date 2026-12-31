import nativeCoreModule = require('./nativeCore')
const { storeDataUrl } = nativeCoreModule;
import userDataPathModule = require('../utils/userDataPath')
const { getUserDataPath } = userDataPathModule;
const fs = require('fs').promises;
import path = require('path');
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule;

const IMAGE_MIME_TYPES = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  bmp: 'image/bmp'
};

/**
 * 图片存储服务
 * 用于管理画布和笔记中的图片文件
 * 将base64图片数据存储到文件系统，而非数据库
 */
class ImageStorageService {
  storageDir: string
  whiteboardDir: string
  initialized: boolean

  constructor() {
    // 图片存储目录
    this.storageDir = path.join(getUserDataPath(), 'images');
    this.whiteboardDir = path.join(this.storageDir, 'whiteboard');
    this.initialized = false;
  }

  /**
   * 初始化存储目录
   */
  async initialize() {
    if (this.initialized) return;

    try {
      // 创建存储目录
      await fs.mkdir(this.storageDir, { recursive: true });
      await fs.mkdir(this.whiteboardDir, { recursive: true });
      
      console.log('图片存储服务初始化成功');
      console.log('- 存储目录:', this.storageDir);
      console.log('- 画布图片:', this.whiteboardDir);
      
      this.initialized = true;
    } catch (error) {
      console.error('初始化图片存储目录失败:', error);
      throw error;
    }
  }

  /**
   * 保存画布图片
   * @param {string} fileId - Excalidraw的文件ID
   * @param {string} base64Data - base64编码的图片数据
   * @returns {Promise<string>} 文件名（内容的指纹）
   */
  async saveWhiteboardImage(fileId: string, base64Data: string) {
    await this.initialize();
    return storeDataUrl(this.whiteboardDir, base64Data);
  }

  /**
   * 批量保存画布图片
   * @param {Object} files - Excalidraw的files对象
   * @returns {Promise<Object>} 返回文件ID到文件路径的映射
   */
  async saveWhiteboardImages(files: Record<string, any>) {
    await this.initialize();

    const fileMap = {};
    const promises = [];
    const failures = [];

    for (const [fileId, fileData] of Object.entries(files)) {
      if (fileData.dataURL) {
        const promise = this.saveWhiteboardImage(fileId, fileData.dataURL)
          .then(fileName => {
            fileMap[fileId] = {
              fileName,
              mimeType: fileData.mimeType,
              created: fileData.created || Date.now()
            };
          })
          .catch(error => {
            console.error(`保存图片失败 (${fileId}):`, error);
            failures.push(`${fileId}: ${error.message}`);
          });
        promises.push(promise);
      }
    }

    await Promise.all(promises);
    if (failures.length) {
      throw new Error(tr('画布图片保存失败（{0} 个）：{1}', failures.length, failures.join('; ')));
    }
    
    console.log(`批量保存完成: ${Object.keys(fileMap).length} 个图片`);
    
    return fileMap;
  }

  /**
   * 加载画布图片
   * @param {string} fileName - 图片文件名
   * @returns {Promise<string>} 返回base64编码的图片数据
   */
  async loadWhiteboardImage(fileName: string) {
    await this.initialize();

    try {
      // 文件名来自画布内容（可能是同步来的），只认画布图片目录里的文件
      if (path.basename(fileName) !== fileName) throw new Error(`Invalid image name: ${fileName}`);
      const filePath = path.join(this.whiteboardDir, fileName);
      
      // 读取文件
      const buffer = await fs.readFile(filePath);
      
      // 检测MIME类型
      const ext = path.extname(fileName).slice(1).toLowerCase();
      const mimeType = this.getMimeType(ext);
      
      // 转换为base64
      const base64Data = `data:${mimeType};base64,${buffer.toString('base64')}`;
      
      return base64Data;
    } catch (error) {
      console.error('加载画布图片失败:', fileName, error);
      throw error;
    }
  }

  /**
   * 批量加载画布图片
   * @param {Object} fileMap - 文件ID到文件路径的映射
   * @returns {Promise<Object>} 返回Excalidraw的files对象
   */
  async loadWhiteboardImages(fileMap: Record<string, any>) {
    await this.initialize();

    const files = {};
    const promises = [];

    for (const [fileId, fileInfo] of Object.entries(fileMap)) {
      // 兼容旧版本曾直接写入笔记的 BinaryFileData。新版本会统一落盘，
      // 但这里保留读取能力，让已经生成却显示为空白的 SVG/图片可以恢复。
      if (fileInfo && fileInfo.dataURL) {
        files[fileId] = {
          ...fileInfo,
          id: fileId,
          created: fileInfo.created || Date.now()
        };
        continue;
      }
      const promise = this.loadWhiteboardImage(fileInfo.fileName)
        .then(base64Data => {
          files[fileId] = {
            mimeType: fileInfo.mimeType || this.getMimeType(path.extname(fileInfo.fileName).slice(1)),
            id: fileId,
            dataURL: base64Data,
            created: fileInfo.created || Date.now()
          };
        })
        .catch(error => {
          console.error(`加载图片失败 (${fileId}):`, error);
          // 继续处理其他图片
        });
      promises.push(promise);
    }

    await Promise.all(promises);
    
    console.log(`批量加载完成: ${Object.keys(files).length} 个图片`);
    
    return files;
  }

  /**
   * 删除画布图片
   * @param {string} fileName - 图片文件名
   */
  async deleteWhiteboardImage(fileName: string) {
    await this.initialize();

    if (path.basename(fileName) !== fileName) return;
    try {
      const filePath = path.join(this.whiteboardDir, fileName);
      await fs.unlink(filePath);
      console.log(`图片已删除: ${fileName}`);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('删除图片失败:', fileName, error);
      }
    }
  }

  /**
   * 批量删除画布图片
   * @param {Object} fileMap - 文件ID到文件路径的映射
   */
  async deleteWhiteboardImages(fileMap: Record<string, any>) {
    await this.initialize();

    const promises = [];
    
    for (const fileInfo of Object.values(fileMap)) {
      promises.push(this.deleteWhiteboardImage(fileInfo.fileName));
    }

    await Promise.all(promises);
    console.log(`批量删除完成: ${promises.length} 个图片`);
  }

  /**
   * 清理未使用的图片（垃圾回收）
   * @param {Array<string>} usedFileNames - 正在使用的文件名列表
   */
  async cleanupUnusedImages(usedFileNames = []) {
    await this.initialize();

    try {
      const files = await fs.readdir(this.whiteboardDir);
      const usedSet = new Set(usedFileNames);
      
      let deletedCount = 0;
      
      for (const file of files) {
        if (!usedSet.has(file)) {
          await this.deleteWhiteboardImage(file);
          deletedCount++;
        }
      }
      
      console.log(`清理完成: 删除 ${deletedCount} 个未使用的图片`);
      
      return deletedCount;
    } catch (error) {
      console.error('清理未使用图片失败:', error);
      throw error;
    }
  }

  /**
   * 获取存储统计信息
   */
  async getStorageStats() {
    await this.initialize();

    try {
      const files = await fs.readdir(this.whiteboardDir);
      let totalSize = 0;
      
      for (const file of files) {
        const filePath = path.join(this.whiteboardDir, file);
        const stats = await fs.stat(filePath);
        totalSize += stats.size;
      }
      
      return {
        totalFiles: files.length,
        totalSize, // bytes
        totalSizeMB: (totalSize / 1024 / 1024).toFixed(2),
        storageDir: this.storageDir,
        whiteboardDir: this.whiteboardDir
      };
    } catch (error) {
      console.error('获取存储统计失败:', error);
      throw error;
    }
  }

  /**
   * 根据扩展名获取MIME类型
   */
  getMimeType(ext) {
    return IMAGE_MIME_TYPES[ext.toLowerCase()] || 'image/png';
  }
}

// 单例模式
let instance = null;

function getInstance() {
  if (!instance) {
    instance = new ImageStorageService();
  }
  return instance;
}

export = {
  ImageStorageService,
  getInstance
};
