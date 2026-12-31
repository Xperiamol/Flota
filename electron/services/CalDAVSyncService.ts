import crypto = require('crypto');
import tsdavModule = require('tsdav')
const { createDAVClient } = tsdavModule;
const ICAL: typeof import('ical.js').default = require('ical.js');
import TodoDAO = require('../dao/TodoDAO');
import SettingDAO = require('../dao/SettingDAO');
import todoPrivacyModule = require('../utils/todoPrivacy')
const { redactTodoDescription } = todoPrivacyModule;
import electronModule = require('electron')
const { ipcMain } = electronModule;
import secureValueModule = require('../utils/secureValue')
const { encryptValue, decryptValue, isEncryptedValue } = secureValueModule;
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule;

const UID_SUFFIX = '@Flota.app';

interface TodoFields {
  content: string
  description: string
  /** 只有日期时是 YYYY-MM-DD，带时间时是 UTC 的 ISO 字符串 */
  due: string | null
  completed: boolean
  important: boolean
  urgent: boolean
}
interface RemoteTodo {
  url: string
  etag: string
  calendar: InstanceType<typeof ICAL.Component>
  fields: TodoFields
}

const signature = (fields: TodoFields) => crypto.createHash('sha1').update(JSON.stringify(fields)).digest('hex');

function remoteFields(vtodo: InstanceType<typeof ICAL.Component>): TodoFields {
  const text = (name: string) => String(vtodo.getFirstPropertyValue(name) ?? '');
  const due = vtodo.getFirstPropertyValue('due') as InstanceType<typeof ICAL.Time> | null;
  const priority = Number(text('priority')) || 0;
  return {
    content: text('summary').trim(),
    description: text('description'),
    due: !due ? null : due.isDate ? due.toString() : due.toJSDate().toISOString(),
    completed: text('status') === 'COMPLETED',
    important: priority >= 1 && priority <= 5,
    urgent: vtodo.getAllProperties('categories').some((property) => property.getValues().includes('URGENT')),
  };
}

function writeFields(vtodo: InstanceType<typeof ICAL.Component>, fields: TodoFields) {
  const before = remoteFields(vtodo);
  const now = ICAL.Time.fromJSDate(new Date(), true);
  vtodo.updatePropertyWithValue('dtstamp', now);
  vtodo.updatePropertyWithValue('last-modified', now);
  vtodo.updatePropertyWithValue('summary', fields.content);
  vtodo.updatePropertyWithValue('description', fields.description);
  if (fields.due !== before.due) {
    vtodo.removeAllProperties('due');
    if (fields.due) vtodo.addPropertyWithValue('due', fields.due.length === 10
      ? ICAL.Time.fromDateString(fields.due)
      : ICAL.Time.fromJSDate(new Date(fields.due), true));
  }
  if (fields.completed !== before.completed || !vtodo.hasProperty('status')) {
    vtodo.updatePropertyWithValue('status', fields.completed ? 'COMPLETED' : 'NEEDS-ACTION');
    vtodo.removeAllProperties('completed');
    vtodo.removeAllProperties('percent-complete');
    if (fields.completed) vtodo.addPropertyWithValue('completed', now);
  }
  if (fields.important !== before.important || !vtodo.hasProperty('priority')) {
    vtodo.updatePropertyWithValue('priority', fields.important ? 1 : 9);
  }
  if (fields.urgent && !before.urgent) vtodo.addPropertyWithValue('categories', 'URGENT');
  if (!fields.urgent && before.urgent) {
    const others = vtodo.getAllProperties('categories').flatMap((property) => property.getValues()).filter((name) => name !== 'URGENT');
    vtodo.removeAllProperties('categories');
    for (const name of others) vtodo.addPropertyWithValue('categories', name);
  }
}

function newCalendar(uid: string) {
  const calendar = new ICAL.Component('vcalendar');
  calendar.addPropertyWithValue('prodid', '-//Flota//CalDAV Sync//EN');
  calendar.addPropertyWithValue('version', '2.0');
  const vtodo = new ICAL.Component('vtodo');
  vtodo.addPropertyWithValue('uid', uid);
  calendar.addSubcomponent(vtodo);
  return calendar;
}

/**
 * CalDAV 日历同步服务
 * 支持双向同步待办事项与外部日历
 */
class CalDAVSyncService {
  todoDAO: import('../dao/TodoDAO')
  settingDAO: import('../dao/SettingDAO')
  davClient: Record<string, any> | null
  syncInProgress: boolean
  lastSyncTime: any
  syncTimer: NodeJS.Timeout | null
  syncMappings: Map<any, any>
  /** 每条待办上次同步时两边的内容指纹，用来判断是哪一边改过 */
  syncBase: Record<string, { local: string; remote: string }>
  onTodosChanged?: () => void

  constructor() {
    this.todoDAO = new TodoDAO();
    this.settingDAO = new SettingDAO();
    this.davClient = null;
    this.syncInProgress = false;
    this.lastSyncTime = null;
    this.syncTimer = null;

    // 同步映射表 (本地 todo_id <-> 远程 calendar event UID)
    this.syncMappings = new Map();
    this.syncBase = {};
    this._loadSyncMappings(); // 从持久化存储加载

    this.setupIpcHandlers();
  }

  /**
   * 初始化服务（应用启动时调用，恢复自动同步）
   */
  async initialize() {
    try {
      await this._ensureAutoSyncFromConfig();
    } catch (error) {
      console.error('[CalDAV] 初始化失败:', error);
    }
  }

  /**
   * 根据持久化配置恢复自动同步
   * @private
   */
  async _ensureAutoSyncFromConfig() {
    const config = await this.getConfig();
    if (config.enabled && config.serverUrl && config.calendarUrl) {
      const intervalMinutes = parseInt(config.syncInterval, 10);
      const safeMinutes = Number.isFinite(intervalMinutes) && intervalMinutes > 0 ? intervalMinutes : 30;
      this.startAutoSync(safeMinutes * 60 * 1000);
    }
  }

  /**
   * 加载同步映射表
   * @private
   */
  _loadSyncMappings() {
    try {
      const mappings = this.settingDAO.get('caldav_sync_mappings');
      if (mappings?.value) {
        const data = JSON.parse(mappings.value);
        this.syncMappings = new Map(Object.entries(data));
        console.log(`[CalDAV] 加载同步映射表: ${this.syncMappings.size} 条记录`);
      }
      const base = this.settingDAO.get('caldav_sync_base');
      if (base?.value) this.syncBase = JSON.parse(base.value);
    } catch (error) {
      console.error('[CalDAV] 加载同步映射表失败:', error);
    }
  }

  /**
   * 保存同步映射表
   * @private
   */
  _saveSyncMappings() {
    try {
      const data = Object.fromEntries(this.syncMappings.entries());
      this.settingDAO.set('caldav_sync_mappings', JSON.stringify(data));
      this.settingDAO.set('caldav_sync_base', JSON.stringify(this.syncBase));
      console.log(`[CalDAV] 保存同步映射表: ${this.syncMappings.size} 条记录`);
    } catch (error) {
      console.error('[CalDAV] 保存同步映射表失败:', error);
    }
  }

  /**
   * 创建统一的 IPC handler（带错误处理）
   */
  createHandler(methodName, errorMsg, wrapData = true) {
    return async (event, ...args) => {
      try {
        const result = await this[methodName](...args);
        return wrapData && result !== undefined ? { success: true, data: result } : { success: true };
      } catch (error) {
        console.error(`[CalDAV] ${errorMsg}:`, error);
        return { success: false, error: error.message };
      }
    };
  }

  /**
   * 设置 IPC 处理器
   */
  setupIpcHandlers() {
    const handlers: [string, string, string, boolean?][] = [
      ['caldav:test-connection', 'testConnection', '连接测试失败'],
      ['caldav:save-config', 'saveConfig', '保存配置失败', false],
      ['caldav:get-config', 'getConfig', '获取配置失败'],
      ['caldav:sync', 'syncNow', '同步失败'],
      ['caldav:get-status', 'getSyncStatus', '获取状态失败']
    ];

    handlers.forEach(([channel, method, errorMsg, wrapData = true]) => {
      ipcMain.handle(channel, this.createHandler(method, errorMsg, wrapData));
    });
  }

  /**
   * 测试 CalDAV 连接
   * @param {object} config - CalDAV 配置
   * @returns {Promise<object>}
   */
  async testConnection(config: Record<string, any>) {
    console.log('[CalDAV] 测试连接:', config.serverUrl);

    try {
      const client = await createDAVClient({
        serverUrl: config.serverUrl,
        credentials: {
          username: config.username,
          password: config.password,
        },
        authMethod: 'Basic',
        defaultAccountType: 'caldav',
      });

      // 获取日历列表
      const calendars = await client.fetchCalendars();

      console.log('[CalDAV] 连接成功,找到', calendars.length, '个日历');

      return {
        connected: true,
        calendars: calendars.map(cal => ({
          displayName: cal.displayName,
          url: cal.url,
          ctag: cal.ctag,
          description: cal.description,
          timezone: cal.timezone,
        })),
      };
    } catch (error) {
      console.error('[CalDAV] 连接失败:', error.message);

      // 提供更友好的错误信息
      let friendlyMessage = error.message;

      if (error.message.includes('ETIMEDOUT') || error.message.includes('ECONNREFUSED')) {
        friendlyMessage = tr('连接超时。可能原因：\n1. 服务器地址不正确\n2. 网络连接问题（Google服务可能需要代理）\n3. 防火墙阻止了连接\n\n建议：检查网络连接或尝试使用 iCloud');
      } else if (error.message.includes('401') || error.message.includes('Unauthorized')) {
        friendlyMessage = tr('认证失败：用户名或密码错误\n提示：Google Calendar 需要使用"应用专用密码"而非账户密码');
      } else if (error.message.includes('404')) {
        friendlyMessage = tr('服务器地址不正确或日历不存在');
      }

      throw new Error(friendlyMessage);
    }
  }

  /**
   * 保存 CalDAV 配置
   * @param {object} config - CalDAV 配置
   */
  async saveConfig(config: Record<string, any>) {
    console.log('[CalDAV] 保存配置');

    // 换了日历就要把待办重新传一遍
    if (config.calendarUrl !== (await this.getConfig()).calendarUrl) {
      this.syncBase = {};
      this._saveSyncMappings();
    }
    await this.settingDAO.set('caldav_enabled', config.enabled ? '1' : '0');
    await this.settingDAO.set('caldav_server_url', config.serverUrl);
    await this.settingDAO.set('caldav_username', config.username);
    await this.settingDAO.set('caldav_password', encryptValue(config.password));
    await this.settingDAO.set('caldav_calendar_url', config.calendarUrl);
    await this.settingDAO.set('caldav_sync_interval', config.syncInterval || '30');
    await this.settingDAO.set('caldav_sync_direction', config.syncDirection || 'bidirectional');

    // 地址或密码可能变了，下次同步重新登录
    this.davClient = null;

    // 如果启用了自动同步,开始定时任务
    if (config.enabled) {
      this.startAutoSync(parseInt(config.syncInterval) * 60 * 1000);
    } else {
      this.stopAutoSync();
    }
  }

  /**
   * 获取 CalDAV 配置
   * @returns {Promise<object>}
   */
  async getConfig() {
    const getSettingValue = async (key, defaultValue = '') => {
      const setting = await this.settingDAO.get(key);
      return setting ? setting.value : defaultValue;
    };

    const rawPassword = await getSettingValue('caldav_password', '');
    const password = decryptValue(rawPassword);
    if (isEncryptedValue(rawPassword) && !password) {
      await this.settingDAO.set('caldav_password', '');
    }

    const config = {
      enabled: (await getSettingValue('caldav_enabled', '0')) === '1',
      serverUrl: await getSettingValue('caldav_server_url', ''),
      username: await getSettingValue('caldav_username', ''),
      password,
      calendarUrl: await getSettingValue('caldav_calendar_url', ''),
      syncInterval: await getSettingValue('caldav_sync_interval', '30'),
      syncDirection: await getSettingValue('caldav_sync_direction', 'bidirectional'),
    };

    return config;
  }

  /**
   * 初始化 DAV 客户端
   */
  async initClient() {
    if (this.davClient) {
      return this.davClient;
    }

    const config = await this.getConfig();

    if (!config.enabled || !config.serverUrl) {
      throw new Error(tr('CalDAV 未配置或未启用'));
    }

    this.davClient = await createDAVClient({
      serverUrl: config.serverUrl,
      credentials: {
        username: config.username,
        password: config.password,
      },
      authMethod: 'Basic',
      defaultAccountType: 'caldav',
    });

    return this.davClient;
  }

  /**
   * 立即执行同步。只处理上次同步后改过的一边；两边都改过时以本机为准。
   */
  async syncNow() {
    if (this.syncInProgress) {
      throw new Error(tr('同步正在进行中'));
    }
    this.syncInProgress = true;

    const result = { timestamp: new Date().toISOString(), localToRemote: 0, remoteToLocal: 0, conflicts: 0, errors: [] as string[] };
    try {
      const config = await this.getConfig();
      const client = await this.initClient();
      const upload = config.syncDirection !== 'download';
      const download = config.syncDirection !== 'upload';
      const attempt = async (run: () => unknown) => {
        try { await run(); }
        catch (error) {
          console.error('[CalDAV] 单条同步失败:', error.message);
          result.errors.push(error.message);
        }
      };

      const remotes = await this.fetchRemoteTodos(client, config.calendarUrl);
      const mappedUids = new Set(this.syncMappings.values());

      for (const todo of this.todoDAO.findAll({ includeCompleted: true })) {
        await attempt(async () => {
          const key = `todo_${todo.id}`;
          const uid = this.syncMappings.get(key);
          const remote = uid && remotes.get(uid);
          const known = this.syncBase[key];
          const local = signature(this.localFields(todo));
          const localChanged = local !== known?.local;

          if (upload && (!uid || localChanged)) {
            await this.pushTodo(client, config.calendarUrl, todo, uid, remote);
            result.localToRemote++;
          } else if (download && remote && signature(remote.fields) !== known?.remote) {
            if (this.pullTodo(todo, remote.fields)) result.remoteToLocal++;
          }
        });
      }

      if (download) {
        for (const [uid, remote] of remotes) {
          // 别的设备上的 Flota 传上来的待办走云同步，不从日历再建一份；早就做完的也不导入
          if (mappedUids.has(uid) || uid.endsWith(UID_SUFFIX) || remote.fields.completed || !remote.fields.content) continue;
          await attempt(() => {
            const { content, description, due, important, urgent } = remote.fields;
            const todo = this.todoDAO.create({ content, description, due_date: due, is_important: Number(important), is_urgent: Number(urgent) });
            this.syncMappings.set(`todo_${todo.id}`, uid);
            this.rememberSynced(todo, remote.fields);
            result.remoteToLocal++;
          });
        }
      }

      this.lastSyncTime = new Date();
      await this.settingDAO.set('caldav_last_sync', this.lastSyncTime.toISOString());
      return result;
    } finally {
      this._saveSyncMappings();
      this.syncInProgress = false;
      if (result.remoteToLocal) this.onTodosChanged?.();
    }
  }

  /** 日历里的全部待办，按 UID 索引 */
  async fetchRemoteTodos(client: Record<string, any>, calendarUrl: string) {
    const objects = await client.fetchCalendarObjects({
      calendar: { url: calendarUrl },
      filters: [{ 'comp-filter': { _attributes: { name: 'VCALENDAR' }, 'comp-filter': { _attributes: { name: 'VTODO' } } } }],
      urlFilter: Boolean,
    });
    const remotes = new Map<string, RemoteTodo>();
    for (const { url, etag, data } of objects) {
      try {
        const calendar = new ICAL.Component(ICAL.parse(data));
        const vtodo = calendar.getFirstSubcomponent('vtodo');
        const uid = vtodo?.getFirstPropertyValue('uid');
        if (uid) remotes.set(String(uid), { url, etag, calendar, fields: remoteFields(vtodo) });
      } catch (error) {
        console.error('[CalDAV] 无法解析日历条目:', url, error.message);
      }
    }
    return remotes;
  }

  localFields(todo: Record<string, any>): TodoFields {
    const due = todo.due_date;
    return {
      content: todo.content,
      description: redactTodoDescription(todo.description, this.todoDAO) || '',
      due: !due ? null : /\d:\d/.test(due) ? new Date(due).toISOString() : due.slice(0, 10),
      completed: Boolean(todo.is_completed),
      important: Boolean(todo.is_important),
      urgent: Boolean(todo.is_urgent),
    };
  }

  /** 本机 → 日历。在原条目上改，保留其他客户端写的提醒等内容 */
  async pushTodo(client: Record<string, any>, calendarUrl: string, todo: Record<string, any>, knownUid?: string, remote?: RemoteTodo) {
    const uid = knownUid || `Flota-todo-${todo.id}-${Date.now()}${UID_SUFFIX}`;
    const fields = this.localFields(todo);
    const calendar = remote?.calendar || newCalendar(uid);
    writeFields(calendar.getFirstSubcomponent('vtodo'), fields);

    const response = remote
      ? await client.updateCalendarObject({ calendarObject: { url: remote.url, etag: remote.etag, data: calendar.toString() } })
      : await client.createCalendarObject({ calendar: { url: calendarUrl }, filename: `${uid}.ics`, iCalString: calendar.toString() });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    this.syncMappings.set(`todo_${todo.id}`, uid);
    this.rememberSynced(todo, fields);
  }

  /** 日历 → 本机，返回有没有改动。重复待办的完成按天记录，不受日历状态影响 */
  pullTodo(todo: Record<string, any>, remote: TodoFields) {
    const local = this.localFields(todo);
    const patch: Record<string, any> = {};
    if (remote.content && remote.content !== local.content) patch.content = remote.content;
    // 说明里有加锁笔记的链接时，日历上的是隐去链接的版本，不能写回来
    if (remote.description !== local.description && local.description === (todo.description || '')) patch.description = remote.description;
    if (remote.due !== local.due) patch.due_date = remote.due;
    if (remote.completed !== local.completed && (todo.repeat_type || 'none') === 'none') patch.is_completed = Number(remote.completed);
    if (remote.important !== local.important) patch.is_important = Number(remote.important);
    if (remote.urgent !== local.urgent) patch.is_urgent = Number(remote.urgent);

    const changed = Object.keys(patch).length > 0;
    this.rememberSynced(changed ? this.todoDAO.update(todo.id, patch) : todo, remote);
    return changed;
  }

  rememberSynced(todo: Record<string, any>, remote: TodoFields) {
    this.syncBase[`todo_${todo.id}`] = { local: signature(this.localFields(todo)), remote: signature(remote) };
  }

  /**
   * 开始自动同步
   * @param {number} interval - 同步间隔 (毫秒)
   */
  startAutoSync(interval: number) {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
    }

    console.log(`[CalDAV] 启动自动同步,间隔: ${interval / 60000} 分钟`);

    this.syncTimer = setInterval(async () => {
      try {
        await this.syncNow();
      } catch (error) {
        console.error('[CalDAV] 自动同步失败:', error);
      }
    }, interval);
  }

  /**
   * 停止自动同步
   */
  stopAutoSync() {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
      console.log('[CalDAV] 停止自动同步');
    }
  }

  /**
   * 获取同步状态
   * @returns {Promise<object>}
   */
  async getSyncStatus() {
    const config = await this.getConfig();

    return {
      enabled: config.enabled,
      syncing: this.syncInProgress,
      lastSync: this.lastSyncTime ? this.lastSyncTime.toISOString() : null,
      mappingCount: this.syncMappings.size,
      calendarUrl: config.calendarUrl,
    };
  }
}

export = CalDAVSyncService;
