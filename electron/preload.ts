import electronModule = require('electron')
const { contextBridge, ipcRenderer, webUtils } = electronModule

// ── IPC 桥工厂 ──
const inv = (ch) => (...args) => ipcRenderer.invoke(ch, ...args)
const listen = (ch) => (cb) => {
  const h = (_, d) => cb(d)
  ipcRenderer.on(ch, h)
  return () => ipcRenderer.removeListener(ch, h)
}

const INVOKE_ALLOWLIST = new Set([
  'todo:toggleComplete',
  'todo:setCompleted',
  'google-calendar:get-config',
  'google-calendar:get-status',
  'google-calendar:save-config',
  'google-calendar:list-calendars',
  'google-calendar:start-auth',
  'google-calendar:disconnect',
  'google-calendar:sync',
  'caldav:get-config',
  'caldav:get-status',
  'caldav:save-config',
  'caldav:test-connection',
  'caldav:sync',
  'proxy:get-config',
  'proxy:save-config',
  'proxy:test',
  'mem0:is-available',
  'mem0:stats',
  'mem0:get',
  'mem0:search',
  'mem0:delete',
  'mem0:clear',
  'mem0:cleanup',
  'mem0:migrate-historical',
  'data:import-obsidian-vault',
  'data:export-to-obsidian',
  'data:get-importer-config',
  'data:update-importer-config',
  'data:get-exporter-config',
  'data:update-exporter-config',
  'data:get-available-importers-exporters'
])

// 允许旧的 src/api/* 通过 electronAPI.invoke 访问的低风险业务前缀（避免逐条枚举）。
// 注意：这里刻意不包含 system:/db:/window:/plugin-store: 等高风险通道。
const INVOKE_ALLOWED_PREFIXES = [
  'note:',
  'conversation:',
  'tag:',
  'tags:',
  'todo:',
  'setting:',
  'sync:',
  'data:',
  'proxy:',
  'mem0:',
  'caldav:',
  'google-calendar:',
]

const isAllowedInvokeChannel = (channel) => (
  typeof channel === 'string' &&
  (INVOKE_ALLOWLIST.has(channel) || INVOKE_ALLOWED_PREFIXES.some((p) => channel.startsWith(p)))
)

const isAllowedEventChannel = (channel) => (
  typeof channel === 'string' &&
  (/^obsidian-[a-z-]+$/.test(channel) ||
    ['create-new-note', 'create-new-todo', 'open-settings', 'quick-input', 'todo:focus', 'todo:changed', 'system-theme-changed'].includes(channel))
)

// 暴露受保护的方法给渲染进程
contextBridge.exposeInMainWorld('electronAPI', {
  // 应用信息
  // 笔记相关API
  notes: {
    getRevision: inv('note:get-revision'),
    stageDraft: inv('note:stage-draft'),
    clearDraft: inv('note:clear-draft'),
    create: inv('note:create'),
    getById: inv('note:get-by-id'),
    getAll: inv('note:get-all'),
    getPinned: inv('note:get-pinned'),
    getDeleted: inv('note:get-deleted'),
    getRecentlyModified: inv('note:get-recently-modified'),
    update: inv('note:update'),
    versions: inv('note:versions'),
    version: inv('note:version'),
    restoreVersion: inv('note:restore-version'),
    autoSave: inv('note:auto-save'),
    delete: inv('note:delete'),
    restore: inv('note:restore'),
    permanentDelete: inv('note:permanent-delete'),
    togglePin: inv('note:toggle-pin'),
    search: inv('note:search'),
    related: inv('note:related'),
    batchUpdate: inv('note:batch-update'),
    batchDelete: inv('note:batch-delete'),
    batchRestore: inv('note:batch-restore'),
    batchPermanentDelete: inv('note:batch-permanent-delete'),
    emptyTrash: inv('note:empty-trash'),
    getTrashPolicy: inv('note:get-trash-policy'),
    setTrashRetention: inv('note:set-trash-retention'),
    batchSetTags: inv('note:batch-set-tags'),
    getStats: inv('note:get-stats'),
    getActivityHeatmap: inv('note:get-activity-heatmap'),
    export: inv('note:export'),
    exportDocument: inv('note:export-document'),
    shareImage: inv('note:share-image'),
    sharePrivateTargets: inv('note:share-private-targets'),
    import: inv('note:import'),
    onNoteCreated: listen('note:created'),
    onNoteUpdated: listen('note:updated'),
    onNoteDeleted: listen('note:deleted'),
  },

  // AI 会话持久化 API（完整会话落 SQLite）
  conversations: {
    getAll: inv('conversation:get-all'),
    save: inv('conversation:save'),
    delete: inv('conversation:delete'),
    deleteMany: inv('conversation:delete-many'),
  },

  // 标签相关API
  tags: {
    getAll: inv('tag:get-all'),
    getPopular: inv('tags:getPopular'),
    search: inv('tag:search'),
    getSuggestions: inv('tag:get-suggestions'),
    getStats: inv('tag:get-stats'),
    delete: inv('tag:delete'),
    cleanup: inv('tag:cleanup'),
    recalculateUsage: inv('tag:recalculate-usage'),
    batchDelete: inv('tag:batch-delete'),
  },

  // 待办事项相关API
  todos: {
    // 待办在任何地方变化（本窗口、其他窗口、AI、组件）后的广播；返回取消订阅函数
    onChanged: listen('todo:changed'),
    create: inv('todo:create'),
    getAll: inv('todo:getAll'),
    getByQuadrant: inv('todo:getByQuadrant'),
    getDueToday: inv('todo:getDueToday'),
    getByDate: inv('todo:getByDate'),
    getOverdue: inv('todo:getOverdue'),
    update: inv('todo:update'),
    toggleComplete: inv('todo:toggleComplete'),
    setCompleted: inv('todo:setCompleted'),
    delete: inv('todo:delete'),
    search: inv('todo:search'),
    getByPriority: inv('todo:getByPriority'),
    getByDueDate: inv('todo:getByDueDate'),
    getByCreatedAt: inv('todo:getByCreatedAt'),
    batchUpdate: inv('todo:batchUpdate'),
    batchDelete: inv('todo:batchDelete'),
    batchComplete: inv('todo:batchComplete'),
    getStats: inv('todo:getStats'),
    getPriorityStats: inv('todo:getPriorityStats'),
    getTodoTagStats: inv('todo:getTodoTagStats'),
    getTagSuggestions: inv('todo:getTagSuggestions'),
    searchTags: inv('todo:searchTags'),
  },

  // 设置相关API
  settings: {
    get: inv('setting:get'),
    getMultiple: inv('setting:get-multiple'),
    getAll: inv('setting:get-all'),
    getByType: inv('setting:get-by-type'),
    getThemeSettings: inv('setting:get-theme'),
    getWindowSettings: inv('setting:get-window'),
    getEditorSettings: inv('setting:get-editor'),
    set: inv('setting:set'),
    setMultiple: inv('setting:set-multiple'),
    delete: inv('setting:delete'),
    deleteMultiple: inv('setting:delete-multiple'),
    resetAll: inv('setting:reset-all'),
    search: inv('setting:search'),
    getStats: inv('setting:get-stats'),
    export: inv('setting:export'),
    import: inv('setting:import'),
    selectWallpaper: inv('setting:select-wallpaper'),
    setAutoLaunch: inv('setting:set-auto-launch'),
    getAutoLaunch: inv('setting:get-auto-launch'),
    onSettingChanged: listen('setting:changed'),
  },

  // 代理配置API
  proxy: {
    getConfig: inv('proxy:get-config'),
    saveConfig: inv('proxy:save-config'),
    test: inv('proxy:test'),
  },

  // 本地备份/恢复
  backup: {
    cloudConfig: inv('cloud-backup:config'),
    saveCloud: inv('cloud-backup:save'),
    removeCloud: inv('cloud-backup:remove'),
    runCloud: inv('cloud-backup:run'),
    downloadCloud: inv('cloud-backup:download'),
    create: inv('backup:create'),
    restore: inv('backup:restore'),
  },

  // 数据导入导出API
  dataImport: {
    selectFile: inv('data:select-file'),
    exportNotes: inv('data:export-notes'),
    exportSettings: inv('data:export-settings'),
    importNotes: inv('data:import-notes'),
    importSettings: inv('data:import-settings'),
    importFolder: inv('data:import-folder'),
    getSupportedFormats: inv('data:get-supported-formats'),
    getStats: inv('data:get-stats'),
    onNotesExported: listen('data:notes-exported'),
    onNotesImported: listen('data:notes-imported'),
    onSettingsExported: listen('data:settings-exported'),
    onSettingsImported: listen('data:settings-imported'),
    onFolderImported: listen('data:folder-imported'),
  },

  // 独立窗口创建API（顶层方法）
  createNoteWindow: inv('window:create-note-window'),
  createWidgetWindow: inv('window:create-widget-window'),
  isNoteOpenInWindow: inv('window:is-note-open'),
  createTodoWindow: inv('window:create-todo-window'),

  // 专注伴随浮窗
  focusWindow: {
    start: inv('window:focus-session-start'),
    update: inv('window:focus-session-update'),
    end: inv('window:focus-session-end'),
    action: inv('window:focus-session-action'),
    onUpdate: listen('focus-session:update'),
    onAction: listen('focus-session:action'),
  },

  // 窗口管理API
  window: {
    minimize: inv('window:minimize'),
    maximize: inv('window:maximize'),
    close: inv('window:close'),
    hide: inv('window:hide'),
    show: inv('window:show'),
    focus: inv('window:focus'),
    toggleAlwaysOnTop: inv('window:toggle-always-on-top'),
    isAlwaysOnTop: inv('window:is-always-on-top'),
    toggleDevTools: inv('window:toggle-dev-tools'),
    isMaximized: inv('window:is-maximized'),
    isMinimized: inv('window:is-minimized'),
    isVisible: inv('window:is-visible'),
    isFocused: inv('window:is-focused'),
    getBounds: inv('window:get-bounds'),
    setBounds: inv('window:set-bounds'),
    getSize: inv('window:get-size'),
    setSize: inv('window:set-size'),
    fitHeight: inv('window:fit-height'),
    getPosition: inv('window:get-position'),
    setPosition: inv('window:set-position'),
    getAllWindows: inv('window:get-all'),
    getWindowById: inv('window:get-by-id'),
    closeWindow: inv('window:close-window'),
    windowReady: inv('window:ready'),
    // 主窗口被释放后重建：告诉主进程界面挂载好了，并取回之前所在的页面
    rendererReady: () => ipcRenderer.send('window:renderer-ready'),
    takeRestoreState: inv('window:take-restore-state'),
    getInitData: inv('window:get-init-data'),
    onWindowStateChanged: listen('window:state-changed'),
    onWindowCreated: listen('window:created'),
    onWindowClosed: listen('window:closed'),
    onWindowClosing: listen('window-closing'),
    onAlwaysOnTopChanged: listen('window:always-on-top-changed'),
    removeWindowClosingListener: (callback) => {
      ipcRenderer.removeListener('window-closing', callback)
    },
  },

  todoReminder: {
    action: inv('window:todo-reminder-action'),
    onUpdate: listen('todo-reminder:update'),
  },

  // 系统相关API
  system: {
    getPlatform: inv('system:get-platform'),
    getVersion: inv('system:get-version'),
    checkForUpdates: inv('system:check-for-updates'),
    updateStatus: inv('system:update-status'),
    downloadUpdate: inv('system:update-download'),
    cancelUpdate: inv('system:update-cancel'),
    installUpdate: inv('system:update-install'),
    onUpdateStatus: listen('app-update:status'),
    getDistribution: inv('system:get-distribution'),
    openSystemPage: inv('system:open-system-page'),
    getPath: inv('system:get-path'),
    getStorageUsage: inv('system:get-storage-usage'),
    showOpenDialog: inv('system:show-open-dialog'),
    showSaveDialog: inv('system:show-save-dialog'),
    showMessageBox: inv('system:show-message-box'),
    openDataFolder: inv('system:open-data-folder'),
    readImageAsBase64: inv('system:read-image-as-base64'),
    writeText: inv('system:write-text'),
    readText: inv('system:read-text'),
    showNotification: inv('system:show-notification'),
    openExternal: inv('system:open-external'),
    openPath: inv('system:open-path'),
    getPathForFile: (file) => webUtils.getPathForFile(file),
  },

  // 数据库调试
  db: { getInfo: inv('db:get-info'), repair: inv('db:repair') },
  // 日志
  log: { openDir: inv('log:open-dir') },

  // 快捷键相关API
  shortcuts: {
    update: inv('shortcut:update'),
    reset: inv('shortcut:reset'),
    resetAll: inv('shortcut:reset-all'),
    getAll: inv('shortcut:get-all'),
  },

  // 图片相关API
  images: {
    saveFromBuffer: inv('image:save-from-buffer'),
    offlineOcr: process.platform === 'darwin' ? inv('image:offline-ocr') : undefined,
    saveFromPath: inv('image:save-from-path'),
    selectFile: inv('image:select-file'),
    getPath: inv('image:get-path'),
    getBase64: inv('image:get-base64'),
    delete: inv('image:delete'),
  },

  // 画布图片存储API
  whiteboard: {
    saveImages: inv('whiteboard:save-images'),
    loadImages: inv('whiteboard:load-images'),
    loadImage: inv('whiteboard:load-image'),
    deleteImages: inv('whiteboard:delete-images'),
    getStorageStats: inv('whiteboard:get-storage-stats'),
    savePreview: (syncId, pngBase64) => ipcRenderer.invoke('whiteboard:save-preview', { syncId, pngBase64 }),
  },

  // 组件（AI 生成的小应用）：组件 → 实例 → 放置位置
  widgets: {
    list: inv('widget:list'),
    get: inv('widget:get'),
    setPinned: inv('widget:set-pinned'),
    delete: inv('widget:delete'),
    versions: inv('widget:versions'),
    rollback: inv('widget:rollback'),
    approve: inv('widget:approve'),
    approveNetwork: inv('widget:approve-network'),
    declineNetwork: inv('widget:decline-network'),
    aiUsage: inv('widget:ai-usage'),
    instances: inv('widget:instances'),
    allInstances: inv('widget:all-instances'),
    getInstance: inv('widget:instance-get'),
    createInstance: inv('widget:instance-create'),
    renameInstance: inv('widget:instance-rename'),
    deleteInstance: inv('widget:instance-delete'),
    restoreInstance: inv('widget:instance-restore'),
    dataOverview: inv('widget:data-overview'),
    rpc: inv('widget:rpc'),
    saveDraft: inv('widget:save-draft'),
    discardDraft: inv('widget:draft-discard'),
    ensureDraft: inv('widget:draft-ensure'),
    pinToDesktop: inv('widget:desktop-pin'),
    unpinFromDesktop: inv('widget:desktop-unpin'),
    setDesktopSize: inv('widget:desktop-set-size'),
    setDesktopLayer: inv('widget:desktop-set-layer'),
    // 桌面卡片点击后让主窗口打开对应页面
    openInMain: inv('app:open-view'),
    onOpenView: listen('app:open-view'),
    listDesktop: inv('widget:desktop-list'),
    getDesktopRestore: inv('widget:desktop-restore-get'),
    setDesktopRestore: inv('widget:desktop-restore-set'),
    // 桌面卡片外观（不透明度 / 模糊 / 缩放），改动推给每张卡片
    getDesktopAppearance: inv('widget:desktop-appearance-get'),
    setDesktopAppearance: inv('widget:desktop-appearance-set'),
    onDesktopAppearance: listen('widget:desktop-appearance'),
    setDesktopMouseCapture: (capture) => ipcRenderer.send('widget:desktop-mouse-capture', Boolean(capture)),
    // 点击穿透时主进程跟踪到的光标位置（卡片内坐标），页面据此判断那里能不能点
    onDesktopPointer: listen('widget:desktop-pointer'),
    importFile: inv('widget:import-file'),
    exportFile: inv('widget:export-file'),
    storeList: inv('widget:store-list'),
    storeInstall: inv('widget:store-install'),
    storePreview: inv('widget:store-preview'),
    onDataChanged: listen('widget:data-changed'),
    // 主进程推给组件的事件（定时提醒到点等）
    onEvent: listen('widget:event'),
    // 点击组件通知：打开对应实例
    onOpenInstance: listen('widget:open-instance'),
    onListChanged: listen('widget:list-changed'),
  },

  // 网页剪藏
  clipper: {
    status: inv('clipper:status'),
    createPairingCode: inv('clipper:create-pairing-code'),
    revokeClient: inv('clipper:revoke-client'),
    issueToken: inv('clipper:issue-token'),
    saveSettings: inv('clipper:save-settings'),
    clipUrl: inv('clipper:clip-url'),
    openExtensionFolder: inv('clipper:open-extension-folder'),
    listBrowsers: inv('clipper:list-browsers'),
    openBrowserExtensions: inv('clipper:open-browser-extensions'),
    copyExtensionPath: inv('clipper:copy-extension-path'),
    onClipped: listen('clipper:clipped'),
  },

  // AI 相关 API
  ai: {
    getConfig: inv('ai:get-config'),
    dailyGreeting: inv('ai:daily-greeting'),
    saveConfig: inv('ai:save-config'),
    testConnection: inv('ai:test-connection'),
    testWebSearch: inv('ai:test-web-search'),
    getProviders: inv('ai:get-providers'),
    chat: inv('ai:chat'),
    cancelChat: inv('ai:cancel-chat'),
    cancelPendingAction: inv('ai:cancel-pending-action'),
    composeCanvas: inv('ai:compose-canvas'),
    listAutomations: inv('ai:automations-list'),
    removeAutomation: inv('ai:automations-remove'),
    onOpenConversation: listen('ai:open-conversation'),
    autoAnnotate: inv('ai:auto-annotate'),
    executePendingAction: inv('ai:execute-pending-action'),
    undoAction: inv('ai:undo-action'),
    consumePendingAction: inv('ai:consume-pending-action'),
    onActionProgress: listen('ai:action-progress'),
    // 会话由主进程持有：发送 / 停止 / 重新生成 / 确认卡状态，结果通过下面两个事件广播给所有窗口
    session: {
      send: inv('ai:session-send'),
      cancel: inv('ai:session-cancel'),
      retry: inv('ai:session-retry'),
      activeStreams: inv('ai:session-active-streams'),
      beginAction: inv('ai:session-action-begin'),
      finishAction: inv('ai:session-action-finish'),
      dismissAction: inv('ai:session-action-dismiss'),
      restoreAction: inv('ai:session-action-restore'),
      markMemoryReverted: inv('ai:session-memory-reverted'),
      onConversation: listen('ai:session-conversation'),
      onStream: listen('ai:session-stream'),
    },
    onNotesChanged: listen('ai:notes-changed'),
  },

  // STT (Speech-to-Text) 相关 API
  stt: {
    getConfig: inv('stt:get-config'),
    saveConfig: inv('stt:save-config'),
    testConnection: inv('stt:test-connection'),
    transcribe: (audioFile, options) => ipcRenderer.invoke('stt:transcribe', { audioFile, options }),
    prepareOffline: inv('stt:prepare-offline'),
    onModelProgress: listen('stt:model-progress'),
  },

  // 音频相关 API
  audio: {
    saveFromBuffer: inv('audio:save-from-buffer'),
    getTranscript: inv('audio:transcript'),
    saveTranscript: inv('audio:save-transcript'),
    resolveSource: inv('audio:resolve-source')
  },

  // 通用附件 API（按 SHA-1 内容去重存到 attachments/）
  // 外部文件（系统双击 / 打开方式 / 打开文件…）：每个文件一个独立窗口，可预览、编辑写回、导入为笔记
  externalFiles: {
    stageDraft: inv('external-file:stage-draft'),
    clearDraft: inv('external-file:clear-draft'),
    read: inv('external-file:read'),
    convert: inv('external-file:convert'),
    render: inv('external-file:render'),
    write: inv('external-file:write'),
    writeWhiteboard: inv('external-file:write-whiteboard'),
    showOpenDialog: inv('external-file:show-open-dialog'),
    getFileTypes: inv('external-file:get-file-types'),
    setFileTypes: inv('external-file:set-file-types'),
    reveal: inv('external-file:reveal'),
    showNote: inv('external-file:show-note'),
    copyText: inv('external-file:copy-text'),
    readClipboard: inv('external-file:read-clipboard'),
  },

  // macOS 菜单栏命令
  appMenu: {
    onCommand: listen('app-menu:command'),
  },

  attachments: {
    saveFromPath: inv('attachments:save-from-path'),
    saveFromBuffer: inv('attachments:save-from-buffer'),
    open: inv('attachments:open'),
    readAsDataURL: inv('attachments:read-as-data-url'),
  },

  // 插件商店与插件运行时 API
  pluginStore: {
    listAvailable: inv('plugin-store:list-available'),
    listInstalled: inv('plugin-store:list-installed'),
    scanLocalPlugins: inv('plugin-store:scan-local'),
    getDetails: inv('plugin-store:get-details'),
    install: inv('plugin-store:install'),
    uninstall: inv('plugin-store:uninstall'),
    enable: inv('plugin-store:enable'),
    disable: inv('plugin-store:disable'),
    executeCommand: inv('plugin-store:execute-command'),
    openPluginFolder: inv('plugin-store:open-plugin-folder'),
    openPluginsDirectory: inv('plugin-store:open-plugins-directory'),
    loadPluginFile: inv('plugin-store:load-plugin-file'),
    onEvent: listen('plugin-store:event'),
    onUiRequest: listen('plugin:ui-open-note'),
    onOpenWindow: listen('plugin:ui-open-window'),
    onNotification: listen('plugin:notification'),
  },

  // Mem0 知识记忆 API
  mem0: {
    add: inv('mem0:add'),
    search: inv('mem0:search'),
    get: inv('mem0:get'),
    delete: inv('mem0:delete'),
    history: inv('mem0:history'),
    forgotten: inv('mem0:forgotten'),
    restore: inv('mem0:restore'),
    purge: inv('mem0:purge'),
    forget: inv('mem0:forget'),
    clear: inv('mem0:clear'),
    stats: inv('mem0:stats'),
    isAvailable: inv('mem0:is-available'),
    cleanup: inv('mem0:cleanup'),
    migrateHistorical: inv('mem0:migrate-historical'),
    update: inv('mem0:update'),
    status: inv('mem0:status'),
    retryInit: inv('mem0:retry-init'),
    downloadModel: inv('mem0:download-model'),
    cancelDownload: inv('mem0:cancel-download'),
    setModel: inv('mem0:set-model'),
    setSetting: inv('mem0:set-setting'),
    revertChanges: inv('mem0:revert-changes'),
    onStatusChanged: listen('mem0:status-changed'),
    onAutoUpdated: listen('mem0:auto-updated'),
  },

  retrieval: {
    getEnabled: inv('retrieval:get-enabled'),
    setEnabled: inv('retrieval:set-enabled'),
  },

  // 网络状态
  network: {
    isOnline: inv('network:is-online'),
    getOfflineQueueLength: inv('network:get-offline-queue-length'),
    onStatusChanged: listen('network:status-changed'),
  },

  // 云同步相关API
  sync: {
    getConfig: inv('sync:get-config'),
    getStatus: inv('sync:get-status'),
    saveConfig: inv('sync:save-config'),
    testConnection: inv('sync:test-connection'),
    switchService: inv('sync:switch-service'),
    disable: inv('sync:disable'),
    disconnect: inv('sync:disconnect'),
    enableCategory: inv('sync:enable-category'),
    disableCategory: inv('sync:disable-category'),
    manualSync: inv('sync:manual-sync'),
    resolveConflict: inv('sync:resolve-conflict'),
    forceFullSync: inv('sync:force-full-sync'),
    toggleAutoSync: inv('sync:toggle-auto-sync'),
    setAutoSyncInterval: inv('sync:set-auto-sync-interval'),
    clearAll: inv('sync:clear-all'),
    downloadImage: inv('sync:download-image'),
    uploadImage: inv('sync:upload-image'),
    cleanupUnusedImages: inv('sync:cleanup-unused-images'),
    getUnusedImagesStats: inv('sync:get-unused-images-stats'),
    // 连接手机：同步账号（可选 AI 设置）的二维码
    connectQr: inv('sync:connect-qr'),
    connectOptions: inv('sync:connect-options'),
    phoneDownloadQr: inv('sync:phone-download-qr'),
    onSyncStart: listen('sync:start'),
    onSyncProgress: listen('sync:progress'),
    onSyncComplete: listen('sync:complete'),
    onSyncError: listen('sync:error'),
    onConflictDetected: listen('sync:conflict'),
  },

  // MCP 相关 API
  mcp: {
    getConfig: inv('mcp:getConfig'),
    removeLegacy: inv('mcp:removeLegacy'),
  },

  // 兼容旧代码的受限通用方法，禁止渲染层调用任意 IPC。
  invoke: (channel, ...args) => {
    if (!isAllowedInvokeChannel(channel)) {
      return Promise.reject(new Error(`IPC channel not allowed: ${channel}`))
    }
    return ipcRenderer.invoke(channel, ...args)
  },
  on: (channel, callback) => {
    if (isAllowedEventChannel(channel)) {
      ipcRenderer.on(channel, callback)
    }
  },
  removeListener: (channel, callback) => {
    if (isAllowedEventChannel(channel)) {
      ipcRenderer.removeListener(channel, callback)
    }
  },

  // 兼容旧代码的受限 ipcRenderer
  ipcRenderer: {
    on: (channel, callback) => {
      const validChannels = ['create-new-note', 'create-new-todo', 'open-settings', 'quick-input', 'todo:focus', 'todo:changed', 'system-theme-changed']
      if (validChannels.includes(channel)) ipcRenderer.on(channel, callback)
    },
    removeAllListeners: (channel) => {
      const validChannels = ['create-new-note', 'create-new-todo', 'open-settings', 'quick-input', 'todo:focus', 'todo:changed', 'system-theme-changed']
      if (validChannels.includes(channel)) ipcRenderer.removeAllListeners(channel)
    },
  },
})
