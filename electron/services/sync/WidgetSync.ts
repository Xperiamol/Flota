import payloadValidationModule = require('./payloadValidation')
const { validateWidgetManifest, validateWidgetData } = payloadValidationModule;
/**
 * 组件同步（独立于主 manifest）
 *
 * 远端布局（widgets/v2/）：
 *   manifest.json            { version, widgets: { [id]: 组件条目 }, instances: { [id]: 实例条目 } }
 *   code/<widgetId>.html     组件代码（单文件 HTML）
 *   data/<instanceId>.json   实例数据 { version, records: [...] }（含删除墓碑）
 *
 * 之所以不放进主 manifest：Android 端会把主 manifest 里不认识的条目当成笔记下载，
 * 且写回时会丢弃未知顶层字段。独立目录让旧版本客户端完全感知不到组件。
 *
 * 组件代码与实例元数据：与笔记一致的三方比较（远端 / 本地 / 上次同步缓存），双端都改时时间戳较新者胜。
 * 实例数据：按记录 updated_at 逐条合并（可交换、幂等），合并后与远端不一致才上传。
 */

import fs = require('fs');
import utilModule = require('util')
const { isDeepStrictEqual } = utilModule;
import atomicFileModule = require('../../utils/atomicFile')
const { writeFileAtomicSync } = atomicFileModule;
import hashUtils = require('./utils/hash');
import WidgetDAO = require('../../dao/WidgetDAO');
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule;

const MANIFEST_VERSION = 2;

const notifyRenderer = (channel, payload) => {
  try {
    const { BrowserWindow } = require('electron');
    if (!BrowserWindow) return;
    BrowserWindow.getAllWindows().forEach((win) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
    });
  } catch {
    // 独立运行（测试）时没有窗口
  }
};

// 三方比较：返回 'download' | 'upload' | 'none'
const decide = (remote, local, cached) => {
  if (remote && !local) return 'download';
  if (local && !remote) return 'upload';
  if (!remote && !local) return 'none';
  if (remote.h === local.h) return 'none';
  const remoteChanged = !cached || cached.h !== remote.h;
  const localChanged = !cached || cached.h !== local.h;
  if (remoteChanged && !localChanged) return 'download';
  if (localChanged && !remoteChanged) return 'upload';
  return (remote.t || 0) >= (local.t || 0) ? 'download' : 'upload';
};

class WidgetSync {
  client: any
  dir: string
  cachePath: any
  log: any
  dao: any
  _directoriesReady: Promise<any> | null

  /**
   * @param {object} options
   * @param {import('./webdavClient')} options.client
   * @param {string} options.rootPath 以 / 结尾
   * @param {string} options.cachePath 本地缓存 manifest 路径
   * @param {(...args: any[]) => void} [options.log]
   */
  constructor({ client, rootPath, cachePath, log }) {
    this.client = client;
    this.dir = `${rootPath}widgets/v2/`;
    this.cachePath = cachePath;
    this.log = log || (() => {});
    this.dao = new WidgetDAO();
  }

  hash(value) {
    return hashUtils.calculateHash(JSON.stringify(value));
  }

  widgetEntry(widget) {
    return {
      h: this.hash([widget.name, widget.code, widget.pinned, widget.isDeleted, widget.source, widget.storeId]),
      t: widget.updatedAt,
      c: widget.createdAt,
      name: widget.name,
      pinned: widget.pinned,
      source: widget.source,
      storeId: widget.storeId,
      d: widget.isDeleted ? 1 : 0,
      deletedAt: widget.deletedAt,
    };
  }

  instanceEntry(instance) {
    return {
      h: this.hash([instance.widgetId, instance.name, instance.isDeleted]),
      t: instance.updatedAt,
      c: instance.createdAt,
      widgetId: instance.widgetId,
      name: instance.name,
      d: instance.isDeleted ? 1 : 0,
      deletedAt: instance.deletedAt,
    };
  }

  loadCache() {
    try {
      if (!fs.existsSync(this.cachePath)) return { widgets: {}, instances: {} };
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf8'));
      return { widgets: parsed.widgets || {}, instances: parsed.instances || {} };
    } catch (error) {
      this.log('[WidgetSync] 读取本地缓存失败，按首次同步处理', error.message);
      return { widgets: {}, instances: {} };
    }
  }

  saveCache(manifest) {
    writeFileAtomicSync(this.cachePath, JSON.stringify(manifest, null, 2));
  }

  async loadRemoteManifest() {
    try {
      const remote = validateWidgetManifest(await this.client.downloadJson(`${this.dir}manifest.json`));
      return { widgets: remote?.widgets || {}, instances: remote?.instances || {} };
    } catch (error) {
      if (error.response?.status === 404 || /^(?:WebDAV 资源不存在|文件不存在:)/.test(error.message)) return { widgets: {}, instances: {} };
      throw error;
    }
  }

  async ensureDirectories() {
    for (const dir of [`${this.dir.replace(/v2\/$/, '')}`, this.dir, `${this.dir}code/`, `${this.dir}data/`]) {
      try {
        await this.client.createDirectory(dir);
      } catch (error) {
        if (!/405|409|301/.test(error.message || '')) throw error;
      }
    }
  }

  async prepareUpload() {
    if (!this._directoriesReady) this._directoriesReady = this.ensureDirectories();
    await this._directoriesReady;
  }

  async syncWidget(id, remote, local, cached, stats) {
    const action = decide(remote, local, cached);
    if (action === 'none') return remote || local;
    if (action === 'download') {
      const code = remote.d ? (this.dao.getWidget(id, { includeDeleted: true })?.code || '') : await this.client.downloadText(`${this.dir}code/${id}.html`);
      if (!remote.d && this.hash([remote.name, code, remote.pinned, false, remote.source, remote.storeId]) !== remote.h) {
        throw new Error(tr('云端组件代码与索引不一致：{0}', id));
      }
      const current = this.dao.getWidget(id, { includeDeleted: true });
      if (!isDeepStrictEqual(current ? this.widgetEntry(current) : undefined, local)) {
        throw new Error(tr('下载期间组件已在本地修改：{0}', id));
      }
      this.dao.upsertWidgetFromSync({
        id, name: remote.name, code, source: remote.source, storeId: remote.storeId, pinned: remote.pinned,
        createdAt: remote.c, updatedAt: remote.t, isDeleted: Boolean(remote.d), deletedAt: remote.deletedAt,
      });
      if (!remote.d) this.dao.addVersion(id, code, '从其他设备同步');
      stats.downloaded++;
      stats.changed = true;
      return remote;
    }
    const widget = this.dao.getWidget(id, { includeDeleted: true });
    await this.prepareUpload();
    if (!widget.isDeleted) {
      const codePath = `${this.dir}code/${id}.html`;
      const content = widget.code || '';
      let alreadyUploaded = false;
      await this.client.prepareWrite?.(codePath, code => {
        alreadyUploaded = code === content;
        return alreadyUploaded || !remote || remote.d ||
          this.hash([remote.name, code, remote.pinned, false, remote.source, remote.storeId]) === remote.h;
      });
      if (!alreadyUploaded) await this.client.uploadText(codePath, content, 'text/html; charset=utf-8');
    }
    stats.uploaded++;
    return this.widgetEntry(widget);
  }

  syncInstanceMeta(id, remote, local, cached, stats) {
    const action = decide(remote, local, cached);
    if (action === 'download') {
      this.dao.upsertInstanceFromSync({
        id, widgetId: remote.widgetId, name: remote.name, createdAt: remote.c, updatedAt: remote.t,
        isDeleted: Boolean(remote.d), deletedAt: remote.deletedAt,
      });
      stats.downloaded++;
      stats.changed = true;
      return remote;
    }
    if (action === 'upload') stats.uploaded++;
    return action === 'upload' ? local : (remote || local);
  }

  async syncData(id, remoteEntry, stats) {
    let local = this.dao.exportForSync(id);
    let localHash = this.hash(local);
    const remoteHash = remoteEntry?.dh || null;
    if (remoteHash === localHash) return localHash;
    // 旧版本在数据为空时只记了指纹、没传数据文件。指纹为“空”时没有内容可合并，不能要求文件存在。
    if (remoteHash && remoteHash !== this.hash([])) {
      const remote = await this.client.downloadJson(`${this.dir}data/${id}.json`);
      const records = validateWidgetData(remote);
      if (this.hash(records) !== remoteHash) throw new Error(tr('云端组件数据与索引不一致：{0}', id));
      const applied = this.dao.mergeFromSync(id, records);
      if (applied > 0) {
        notifyRenderer('widget:data-changed', { instanceId: id, collection: '*', at: Date.now() });
        local = this.dao.exportForSync(id);
        localHash = this.hash(local);
      }
    }
    // 索引里还没有指纹时，空数据也要传一次：指纹总有对应文件，其他设备下载时不会缺失。
    if (localHash !== remoteHash && (local.length > 0 || !remoteHash)) {
      await this.prepareUpload();
      await this.client.uploadJson(`${this.dir}data/${id}.json`, { version: MANIFEST_VERSION, records: local });
      stats.uploaded++;
      return localHash;
    }
    return remoteHash || localHash;
  }

  /**
   * @returns {Promise<{ uploaded: number, downloaded: number, errors: number, errorDetails: string[] }>}
   */
  async run() {
    const stats = { uploaded: 0, downloaded: 0, errors: 0, errorDetails: [], changed: false };
    this._directoriesReady = null;

    const remote = await this.loadRemoteManifest();
    const cache = this.loadCache();
    const localWidgets = Object.fromEntries(this.dao.listWidgets({ includeDeleted: true }).map((w) => [w.id, this.widgetEntry(w)]));
    const localInstances = Object.fromEntries(this.dao.listAllInstances({ includeDeleted: true }).map((i) => [i.id, this.instanceEntry(i)]));
    const result = { widgets: {}, instances: {} };
    const failed = { widgets: new Set(), instances: new Set() };
    // 云端索引描述服务器状态；本地缓存只能描述实际成功获取的状态。
    const saveObservedCache = () => {
      const observed = { widgets: { ...result.widgets }, instances: { ...result.instances } };
      for (const kind of ['widgets', 'instances']) {
        for (const id of failed[kind]) {
          if (cache[kind][id]) observed[kind][id] = cache[kind][id];
          else delete observed[kind][id];
        }
      }
      if (!isDeepStrictEqual(cache, observed)) this.saveCache(observed);
    };

    for (const id of new Set([...Object.keys(remote.widgets), ...Object.keys(localWidgets)])) {
      try {
        // 从未同步过就已删除的组件，不需要在远端留下记录
        if (!remote.widgets[id] && localWidgets[id]?.d) continue;
        result.widgets[id] = await this.syncWidget(id, remote.widgets[id], localWidgets[id], cache.widgets[id], stats);
      } catch (error) {
        stats.errors++;
        stats.errorDetails.push(tr('组件 {0}: {1}', id, error.message));
        failed.widgets.add(id);
        if (remote.widgets[id]) result.widgets[id] = remote.widgets[id];
      }
    }

    for (const id of new Set([...Object.keys(remote.instances), ...Object.keys(localInstances)])) {
      try {
        if (!remote.instances[id] && localInstances[id]?.d) continue;
        const entry = this.syncInstanceMeta(id, remote.instances[id], localInstances[id], cache.instances[id], stats);
        // 已删除的实例不再同步数据，但保留远端数据文件，恢复后可以继续使用
        const dh = entry.d ? (remote.instances[id]?.dh || null) : await this.syncData(id, remote.instances[id], stats);
        result.instances[id] = { ...entry, dh };
      } catch (error) {
        stats.errors++;
        stats.errorDetails.push(tr('实例 {0}: {1}', id, error.message));
        failed.instances.add(id);
        if (remote.instances[id]) result.instances[id] = remote.instances[id];
      }
    }

    // 无变化时不重建目录、不二次下载、不刷新远端时间戳。
    if (isDeepStrictEqual(result, remote)) {
      saveObservedCache();
      if (stats.changed) notifyRenderer('widget:list-changed', { at: Date.now(), reason: 'sync' });
      return stats;
    }

    await this.prepareUpload();
    // 写回前重新拉取远端，保留这段时间内其他设备新增的条目
    const latest = await this.loadRemoteManifest();
    const merged = {
      version: MANIFEST_VERSION,
      updated_at: Date.now(),
      widgets: { ...latest.widgets },
      instances: { ...latest.instances },
    };
    for (const kind of ['widgets', 'instances']) {
      for (const [id, entry] of Object.entries(result[kind])) {
        if (!failed[kind].has(id) && !isDeepStrictEqual(entry, remote[kind][id])) {
          if (!isDeepStrictEqual(latest[kind][id], remote[kind][id]) && !isDeepStrictEqual(latest[kind][id], entry)) {
            throw new Error(tr('组件索引在同步期间变化：{0}，等待重新合并', id));
          }
          merged[kind][id] = entry;
        }
      }
    }
    await this.client.publishJson(`${this.dir}manifest.json`, merged);
    saveObservedCache();

    if (stats.changed) notifyRenderer('widget:list-changed', { at: Date.now(), reason: 'sync' });
    this.log(`[WidgetSync] 完成：上传 ${stats.uploaded}，下载 ${stats.downloaded}，错误 ${stats.errors}`);
    return stats;
  }
}

export = WidgetSync;
