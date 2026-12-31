import fs = require('fs');
const fsp = require('fs').promises;
import os = require('os');
import path = require('path');
import Database = require('better-sqlite3');
import electronModule = require('electron')
const { dialog, app } = electronModule;
import DatabaseManager = require('../dao/DatabaseManager');
import storeModule = require('./retrieval/store')
const { createRetrievalStore } = storeModule;
import archiveModule = require('./archive')
const { writeZip, listZip, extractZip } = archiveModule;
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule;

const getUserDataPath = () => app.getPath('userData');

// 跟数据库一起打包的用户文件目录（相对 userData）
const DATA_DIRS = ['images', 'audio', 'attachments', 'wallpaper'];
// 本地同步缓存：恢复后必须清掉，否则同步会把"备份之后新建的笔记"当成本机删掉的，去删其他设备上的
const SYNC_CACHE_FILES = ['sync-manifest.json', 'sync-widgets-v2-manifest.json'];

// 数据目录里的子目录可能链接到别的磁盘，改名会跨设备失败，退回复制并保留修改时间
function moveIntoPlace(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    const { atime, mtime } = fs.statSync(from);
    fs.rmSync(to, { force: true });
    fs.copyFileSync(from, to);
    fs.utimesSync(to, atime, mtime);
  }
}

class BackupService {
  /**
   * 创建完整备份（数据库 + 图片 + 音频 + 附件 + 壁纸）
   * @returns {{ success: boolean, data?: { filePath: string, size: number }, error?: string }}
   */
  async createBackup() {
    try {

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const result = await dialog.showSaveDialog({
        title: tr('选择备份保存位置'),
        defaultPath: `Flota-backup-${timestamp}.zip`,
        filters: [{ name: tr('ZIP 压缩文件'), extensions: ['zip'] }],
      });
      if (result.canceled || !result.filePath) {
        return { success: false, error: '用户取消' };
      }

      await this.writeArchive(result.filePath);
      const stat = await fsp.stat(result.filePath);
      return { success: true, data: { filePath: result.filePath, size: stat.size } };
    } catch (error) {
      console.error('创建备份失败:', error);
      return { success: false, error: error.message };
    }
  }


  async writeArchive(filePath, { portable = false }: { portable?: boolean } = {}) {
    const userDataPath = getUserDataPath();
    const dbManager = DatabaseManager.getInstance();
    let snapshotDir;
    try {
      // 数据库在 userData/database/flota.db（以前误读 userData/flota.db，备份永远失败）。
      // 用 SQLite 在线备份拿一致快照，不直接复制正在写的库文件和 WAL
      snapshotDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'flota-backup-'));
      const snapshotPath = path.join(snapshotDir, 'flota.db');
      await dbManager.backup(snapshotPath);
      const snapshot = new Database(snapshotPath);
      try {
        snapshot.pragma('journal_mode = DELETE');
        const hadRetrievalIndex = snapshot.prepare(
          "SELECT 1 FROM sqlite_master WHERE name GLOB 'retrieval_*' LIMIT 1"
        ).get();
        if (hadRetrievalIndex) {
          createRetrievalStore(snapshot).remove();
          snapshot.exec('VACUUM');
        }
        if (portable) {
          const { isSyncableSetting } = require('./sync/StorageAdapter');
          const remove = snapshot.prepare('DELETE FROM settings WHERE key = ?');
          snapshot.transaction(() => {
            for (const row of snapshot.prepare('SELECT key, value FROM settings').all()) {
              if (!isSyncableSetting(row.key, row.value)) remove.run(row.key);
            }
          })();
        }
      } finally { snapshot.close(); }

      const entries: { name: string; path?: string; data?: Buffer }[] = [{ name: 'flota.db', path: snapshotPath }];
      for (const dir of DATA_DIRS) {
        const fullDir = path.join(userDataPath, dir);
        if (fs.existsSync(fullDir)) this._collectFiles(entries, fullDir, dir);
      }
      entries.push({
        name: 'backup-meta.json',
        data: Buffer.from(JSON.stringify({
          version: app.getVersion(),
          createdAt: new Date().toISOString(),
          platform: process.platform,
        }, null, 2), 'utf8'),
      });
      await writeZip(filePath, entries);

    } finally {
      if (snapshotDir) fs.rmSync(snapshotDir, { recursive: true, force: true });
    }
    return filePath;
  }

  /**
   * 从备份恢复数据：校验 → 当前数据库另存一份 → 替换 → 清同步缓存 → 重启
   * @returns {{ success: boolean, data?: { restoredItems: string[], safetyCopy: string }, error?: string }}
   */
  async restoreBackup() {
    let stagingDir = null;
    let stagingData = null;
    try {
      const result = await dialog.showOpenDialog({
        title: tr('选择备份文件'),
        filters: [{ name: tr('ZIP 压缩文件'), extensions: ['zip'] }],
        properties: ['openFile'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, error: '用户取消' };
      }

      const source = result.filePaths[0];
      const names = await listZip(source);
      if (!names.includes('flota.db')) {
        return { success: false, error: tr('无效的备份文件：缺少数据库') };
      }

      // 1. 先解到临时目录并校验，坏的备份不能把现有数据换掉
      stagingDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'flota-restore-'));
      await extractZip(source, ['flota.db', 'flota.db-wal', 'flota.db-shm'].filter((name) => names.includes(name)), stagingDir);
      const stagedDb = path.join(stagingDir, 'flota.db');
      const check = new Database(stagedDb);
      try {
        const ok = check.pragma('quick_check', { simple: true });
        if (ok !== 'ok') throw new Error(tr('备份里的数据库已损坏（{0}）', ok));
        const hasNotes = check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='notes'").get();
        if (!hasNotes) throw new Error(tr('备份里的数据库不是 Flota 的数据'));
        // 把旧备份里的 WAL 合进主文件，替换后只需一个文件
        check.pragma('wal_checkpoint(TRUNCATE)');
        check.pragma('journal_mode = DELETE');
      } finally {
        check.close();
      }

      // 2. 当前数据库另存一份，恢复错了还能找回
      const userDataPath = getUserDataPath();
      const dbManager = DatabaseManager.getInstance();
      const livePath = dbManager.getDatabasePath();
      const safetyDir = path.join(path.dirname(livePath), 'backups');
      fs.mkdirSync(safetyDir, { recursive: true });
      const safetyCopy = path.join(safetyDir, `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
      await dbManager.backup(safetyCopy);

      // 图片等文件先全部解到旁边的临时目录（解压时会校验），都完好才挪进数据目录：
      // 直接往现用目录里解，备份里有一个坏文件就会留下半套被覆盖、被写坏的附件
      const dataNames = names.filter((name) => DATA_DIRS.some((dir) => name.startsWith(`${dir}/`)));
      stagingData = await fsp.mkdtemp(path.join(userDataPath, '.restore-'));
      await extractZip(source, dataNames, stagingData);
      // 数据库最后换：中途出错时现有数据库原样保留，应用还能继续用
      for (const name of dataNames) moveIntoPlace(path.join(stagingData, name), path.join(userDataPath, name));

      // 3. 关闭连接后替换数据库（正在使用的库文件不能直接覆盖）
      dbManager.close();
      for (const suffix of ['-wal', '-shm']) fs.rmSync(livePath + suffix, { force: true });
      fs.copyFileSync(stagedDb, livePath);

      const restoredItems = [tr('数据库')];
      for (const dir of DATA_DIRS) {
        const count = dataNames.filter((name) => name.startsWith(`${dir}/`)).length;
        if (count) restoredItems.push(`${{ images: tr('图片'), audio: tr('音频'), attachments: tr('附件'), wallpaper: tr('壁纸') }[dir]}(${count})`);
      }

      // 4. 清掉同步缓存：下次同步按首次同步处理，两边按修改时间取较新的版本
      for (const file of SYNC_CACHE_FILES) fs.rmSync(path.join(userDataPath, file), { force: true });

      // 5. 数据库已关闭，所有服务都要重新加载 → 直接重启
      setTimeout(() => { app.relaunch(); app.exit(0); }, 1500);

      return { success: true, data: { restoredItems, safetyCopy } };
    } catch (error) {
      console.error('恢复备份失败:', error);
      return { success: false, error: error.message };
    } finally {
      for (const dir of [stagingDir, stagingData]) {
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }

  _collectFiles(entries, dirPath, zipDir) {
    for (const item of fs.readdirSync(dirPath)) {
      const fullPath = path.join(dirPath, item);
      // zip 内一律用 /：Windows 上 path.join 会写成 images\\whiteboard，恢复时认不出目录
      const name = `${zipDir}/${item}`;
      if (fs.statSync(fullPath).isDirectory()) this._collectFiles(entries, fullPath, name);
      else entries.push({ name, path: fullPath });
    }
  }
}

export = BackupService;
