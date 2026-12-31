/**
 * 找出并清理没有任何内容引用的本地图片。
 * 同步后的自动清理和设置页的手动清理共用这里。
 */
import fs = require('fs');
import path = require('path');
import nativeCoreModule = require('./nativeCore')
const { UnusedImageScan } = nativeCoreModule;
import userDataPathModule = require('../utils/userDataPath')
const { getUserDataPath } = userDataPathModule;
import notePrivacyModule = require('../utils/notePrivacy.mjs')
const { vaultPrefix } = notePrivacyModule;
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule;

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg']);
const DAY = 24 * 60 * 60 * 1000;
// 画布预览图（whiteboard-preview）由画布自己管理，不在这里
const FOLDERS = ['images', 'images/whiteboard'];
// 每批读这么多正文就让出主线程
const BATCH_BYTES = 2 * 1024 * 1024;
// 含回收站和历史版本：恢复之后图片还要用
const SOURCES = [
  ['notes', 'content'],
  ['todos', 'description'],
  ['note_versions', 'snapshot'],
];

class ImageCleanupService {
  db: any

  /** @param {import('better-sqlite3').Database} db */
  constructor(db) {
    this.db = db;
  }

  /**
   * 密码箱和上锁笔记的正文是密文，看不出引用了哪些图片，这时一张都不能删。
   * 密码箱存在界面的本机存储里，由界面上报；还没上报过就按「有」处理。
   */
  hasUnreadableContent() {
    const vault = this.db.prepare("SELECT value FROM settings WHERE key = 'vault_in_use'").pluck().get();
    return vault !== 'false'
      || Boolean(this.db.prepare('SELECT 1 FROM notes WHERE substr(content, 1, ?) = ? LIMIT 1').get(vaultPrefix.length, vaultPrefix));
  }

  async listOldImages(retentionDays) {
    const before = Date.now() - retentionDays * DAY;
    const images = [];
    for (const folder of FOLDERS) {
      const entries = await fs.promises.readdir(path.join(getUserDataPath(), folder), { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isFile() || !IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
        const file = path.join(getUserDataPath(), folder, entry.name);
        const stat = await fs.promises.stat(file).catch(() => null);
        if (stat && (retentionDays <= 0 || stat.mtimeMs <= before)) {
          images.push({ name: entry.name, path: file, relativePath: `${folder}/${entry.name}`, size: stat.size });
        }
      }
    }
    return images;
  }

  /** 新增一处引用必然改变正文长度或条数，用来发现扫描期间的改动 */
  contentStamp() {
    return SOURCES.map(([table, column]) =>
      this.db.prepare(`SELECT count(*) || ':' || max(id) || ':' || sum(octet_length(${column})) FROM ${table}`).pluck().get()).join('|');
  }

  * contentBatches() {
    for (const [table, column] of SOURCES) {
      const rows = this.db.prepare(`SELECT id, octet_length(${column}) AS bytes FROM ${table} WHERE ${column} <> ''`).all();
      const read = this.db.prepare(`SELECT ${column} FROM ${table} WHERE id = ?`).pluck();
      let texts = [];
      let size = 0;
      for (const { id, bytes } of rows) {
        const text = read.get(id);
        if (text) texts.push(text);
        size += bytes;
        if (size >= BATCH_BYTES) {
          yield texts;
          texts = [];
          size = 0;
        }
      }
      if (texts.length) yield texts;
    }
  }

  /** @returns {Promise<Array<{ name: string, path: string, relativePath: string, size: number }>>} */
  async findUnusedImages(retentionDays = 30) {
    if (this.hasUnreadableContent()) return [];
    const images = await this.listOldImages(retentionDays);
    if (images.length === 0) return [];

    const stamp = this.contentStamp();
    const scan = new UnusedImageScan([...new Set(images.map(image => image.name))]);
    let unused = [];
    for (const texts of this.contentBatches()) {
      unused = await scan.scan(texts);
      if (unused.length === 0) return [];
    }
    if (this.hasUnreadableContent() || stamp !== this.contentStamp()) {
      throw new Error(tr('扫描期间内容有改动，请稍后再试'));
    }
    const names = new Set(unused);
    return images.filter(image => names.has(image.name));
  }

  /** @returns {{ deleted: object[], totalSize: number }} */
  deleteImages(images) {
    const deleted = images.filter(image => {
      try {
        fs.unlinkSync(image.path);
        return true;
      } catch (error) {
        console.error(`[ImageCleanup] 删除失败: ${image.relativePath}`, error.message);
        return false;
      }
    });
    return { deleted, totalSize: deleted.reduce((sum, image) => sum + image.size, 0) };
  }
}

export = ImageCleanupService;
