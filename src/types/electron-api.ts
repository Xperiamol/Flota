// preload 暴露给界面的接口，与 electron/preload 一一对应
type Invoke = (...args: any[]) => Promise<any>
type Subscribe = (callback: (payload: any) => void) => () => void

export interface ElectronAPI {
  /** 自部署的网页完整版 */
  isWeb?: boolean
  notes: {
    getRevision: Invoke
    stageDraft: Invoke
    clearDraft: Invoke
    create: Invoke
    getById: Invoke
    getAll: Invoke
    getPinned: Invoke
    getDeleted: Invoke
    getRecentlyModified: Invoke
    update: Invoke
    versions: Invoke
    version: Invoke
    restoreVersion: Invoke
    autoSave: Invoke
    delete: Invoke
    restore: Invoke
    permanentDelete: Invoke
    togglePin: Invoke
    search: Invoke
    related: Invoke
    batchUpdate: Invoke
    batchDelete: Invoke
    batchRestore: Invoke
    batchPermanentDelete: Invoke
    emptyTrash: Invoke
    getTrashPolicy: Invoke
    setTrashRetention: Invoke
    batchSetTags: Invoke
    getStats: Invoke
    getActivityHeatmap: Invoke
    export: Invoke
    exportDocument: Invoke
    shareImage: Invoke
    sharePrivateTargets: Invoke
    import: Invoke
    onNoteCreated: Subscribe
    onNoteUpdated: Subscribe
    onNoteDeleted: Subscribe
  }
  conversations: {
    getAll: Invoke
    save: Invoke
    delete: Invoke
    deleteMany: Invoke
  }
  tags: {
    getAll: Invoke
    getPopular: Invoke
    search: Invoke
    getSuggestions: Invoke
    getStats: Invoke
    delete: Invoke
    cleanup: Invoke
    recalculateUsage: Invoke
    batchDelete: Invoke
  }
  todos: {
    onChanged: Subscribe
    create: Invoke
    getAll: Invoke
    getByQuadrant: Invoke
    getDueToday: Invoke
    getByDate: Invoke
    getOverdue: Invoke
    update: Invoke
    toggleComplete: Invoke
    setCompleted: Invoke
    delete: Invoke
    search: Invoke
    getByPriority: Invoke
    getByDueDate: Invoke
    getByCreatedAt: Invoke
    batchUpdate: Invoke
    batchDelete: Invoke
    batchComplete: Invoke
    getStats: Invoke
    getPriorityStats: Invoke
    getTodoTagStats: Invoke
    getTagSuggestions: Invoke
    searchTags: Invoke
  }
  settings: {
    get: Invoke
    getMultiple: Invoke
    getAll: Invoke
    getByType: Invoke
    getThemeSettings: Invoke
    getWindowSettings: Invoke
    getEditorSettings: Invoke
    set: Invoke
    setMultiple: Invoke
    delete: Invoke
    deleteMultiple: Invoke
    resetAll: Invoke
    search: Invoke
    getStats: Invoke
    export: Invoke
    import: Invoke
    selectWallpaper: Invoke
    setAutoLaunch: Invoke
    getAutoLaunch: Invoke
    onSettingChanged: Subscribe
  }
  proxy: {
    getConfig: Invoke
    saveConfig: Invoke
    test: Invoke
  }
  backup: {
    cloudConfig: Invoke
    saveCloud: Invoke
    removeCloud: Invoke
    runCloud: Invoke
    downloadCloud: Invoke
    create: Invoke
    restore: Invoke
  }
  dataImport: {
    selectFile: Invoke
    exportNotes: Invoke
    exportSettings: Invoke
    importNotes: Invoke
    importSettings: Invoke
    importFolder: Invoke
    getSupportedFormats: Invoke
    getStats: Invoke
    onNotesExported: Subscribe
    onNotesImported: Subscribe
    onSettingsExported: Subscribe
    onSettingsImported: Subscribe
    onFolderImported: Subscribe
  }
  createNoteWindow: Invoke
  createWidgetWindow: Invoke
  isNoteOpenInWindow: Invoke
  createTodoWindow: Invoke
  focusWindow: {
    start: Invoke
    update: Invoke
    end: Invoke
    action: Invoke
    onUpdate: Subscribe
    onAction: Subscribe
  }
  window: {
    minimize: Invoke
    maximize: Invoke
    close: Invoke
    hide: Invoke
    show: Invoke
    focus: Invoke
    toggleAlwaysOnTop: Invoke
    isAlwaysOnTop: Invoke
    toggleDevTools: Invoke
    isMaximized: Invoke
    isMinimized: Invoke
    isVisible: Invoke
    isFocused: Invoke
    getBounds: Invoke
    setBounds: Invoke
    getSize: Invoke
    setSize: Invoke
    fitHeight: Invoke
    getPosition: Invoke
    setPosition: Invoke
    getAllWindows: Invoke
    getWindowById: Invoke
    closeWindow: Invoke
    windowReady: Invoke
    rendererReady: () => void
    takeRestoreState: Invoke
    getInitData: Invoke
    onWindowStateChanged: Subscribe
    onWindowCreated: Subscribe
    onWindowClosed: Subscribe
    onWindowClosing: Subscribe
    onAlwaysOnTopChanged: Subscribe
    removeWindowClosingListener: (callback: any) => void
  }
  todoReminder: {
    action: Invoke
    onUpdate: Subscribe
  }
  system: {
    getPlatform: Invoke
    getVersion: Invoke
    checkForUpdates: Invoke
    updateStatus: Invoke
    downloadUpdate: Invoke
    cancelUpdate: Invoke
    installUpdate: Invoke
    onUpdateStatus: Subscribe
    getDistribution: Invoke
    openSystemPage: Invoke
    getPath: Invoke
    getStorageUsage: Invoke
    showOpenDialog: Invoke
    showSaveDialog: Invoke
    showMessageBox: Invoke
    openDataFolder: Invoke
    readImageAsBase64: Invoke
    writeText: Invoke
    readText: Invoke
    showNotification: Invoke
    openExternal: Invoke
    openPath: Invoke
    getPathForFile: (file: any) => string
  }
  db: {
    getInfo: Invoke
    repair: Invoke
  }
  log: {
    openDir: Invoke
  }
  shortcuts: {
    update: Invoke
    reset: Invoke
    resetAll: Invoke
    getAll: Invoke
  }
  images: {
    saveFromBuffer: Invoke
    offlineOcr?: Invoke
    saveFromPath: Invoke
    selectFile: Invoke
    getPath: Invoke
    getBase64: Invoke
    delete: Invoke
  }
  whiteboard: {
    saveImages: Invoke
    loadImages: Invoke
    loadImage: Invoke
    deleteImages: Invoke
    getStorageStats: Invoke
    savePreview: (syncId: any, pngBase64: any) => Promise<any>
  }
  widgets: {
    list: Invoke
    get: Invoke
    setPinned: Invoke
    delete: Invoke
    versions: Invoke
    rollback: Invoke
    approve: Invoke
    approveNetwork: Invoke
    declineNetwork: Invoke
    aiUsage: Invoke
    instances: Invoke
    allInstances: Invoke
    getInstance: Invoke
    createInstance: Invoke
    renameInstance: Invoke
    deleteInstance: Invoke
    restoreInstance: Invoke
    dataOverview: Invoke
    rpc: Invoke
    saveDraft: Invoke
    discardDraft: Invoke
    ensureDraft: Invoke
    pinToDesktop: Invoke
    unpinFromDesktop: Invoke
    setDesktopSize: Invoke
    setDesktopLayer: Invoke
    openInMain: Invoke
    onOpenView: Subscribe
    listDesktop: Invoke
    getDesktopRestore: Invoke
    setDesktopRestore: Invoke
    getDesktopAppearance: Invoke
    setDesktopAppearance: Invoke
    onDesktopAppearance: Subscribe
    setDesktopMouseCapture: (capture: any) => void
    onDesktopPointer: Subscribe
    importFile: Invoke
    exportFile: Invoke
    storeList: Invoke
    storeInstall: Invoke
    storePreview: Invoke
    onDataChanged: Subscribe
    onEvent: Subscribe
    onOpenInstance: Subscribe
    onListChanged: Subscribe
  }
  clipper: {
    status: Invoke
    createPairingCode: Invoke
    revokeClient: Invoke
    issueToken: Invoke
    saveSettings: Invoke
    clipUrl: Invoke
    openExtensionFolder: Invoke
    listBrowsers: Invoke
    openBrowserExtensions: Invoke
    copyExtensionPath: Invoke
    onClipped: Subscribe
  }
  ai: {
    getConfig: Invoke
    dailyGreeting: Invoke
    saveConfig: Invoke
    testConnection: Invoke
    testWebSearch: Invoke
    getProviders: Invoke
    chat: Invoke
    cancelChat: Invoke
    cancelPendingAction: Invoke
    composeCanvas: Invoke
    listAutomations: Invoke
    removeAutomation: Invoke
    onOpenConversation: Subscribe
    autoAnnotate: Invoke
    executePendingAction: Invoke
    undoAction: Invoke
    consumePendingAction: Invoke
    onActionProgress: Subscribe
    session: {
      send: Invoke
      cancel: Invoke
      retry: Invoke
      activeStreams: Invoke
      beginAction: Invoke
      finishAction: Invoke
      dismissAction: Invoke
      restoreAction: Invoke
      markMemoryReverted: Invoke
      onConversation: Subscribe
      onStream: Subscribe
    }
    onNotesChanged: Subscribe
  }
  stt: {
    getConfig: Invoke
    saveConfig: Invoke
    testConnection: Invoke
    transcribe: (audioFile: any, options?: any) => Promise<any>
    prepareOffline: Invoke
    onModelProgress: Subscribe
  }
  audio: {
    saveFromBuffer: Invoke
    getTranscript: Invoke
    saveTranscript: Invoke
    resolveSource: Invoke
  }
  externalFiles: {
    stageDraft: Invoke
    clearDraft: Invoke
    read: Invoke
    convert: Invoke
    render: Invoke
    write: Invoke
    writeWhiteboard: Invoke
    showOpenDialog: Invoke
    getFileTypes: Invoke
    setFileTypes: Invoke
    reveal: Invoke
    showNote: Invoke
    copyText: Invoke
    readClipboard: Invoke
  }
  appMenu: {
    onCommand: Subscribe
  }
  attachments: {
    saveFromPath: Invoke
    saveFromBuffer: Invoke
    open: Invoke
    readAsDataURL: Invoke
  }
  pluginStore: {
    listAvailable: Invoke
    listInstalled: Invoke
    scanLocalPlugins: Invoke
    getDetails: Invoke
    install: Invoke
    uninstall: Invoke
    enable: Invoke
    disable: Invoke
    executeCommand: Invoke
    openPluginFolder: Invoke
    openPluginsDirectory: Invoke
    loadPluginFile: Invoke
    onEvent: Subscribe
    onUiRequest: Subscribe
    onOpenWindow: Subscribe
    onNotification: Subscribe
  }
  mem0: {
    add: Invoke
    search: Invoke
    get: Invoke
    delete: Invoke
    history: Invoke
    forgotten: Invoke
    restore: Invoke
    purge: Invoke
    forget: Invoke
    clear: Invoke
    stats: Invoke
    isAvailable: Invoke
    cleanup: Invoke
    migrateHistorical: Invoke
    update: Invoke
    status: Invoke
    retryInit: Invoke
    downloadModel: Invoke
    cancelDownload: Invoke
    setModel: Invoke
    setSetting: Invoke
    revertChanges: Invoke
    onStatusChanged: Subscribe
    onAutoUpdated: Subscribe
  }
  retrieval: {
    getEnabled: Invoke
    setEnabled: Invoke
  }
  network: {
    isOnline: Invoke
    getOfflineQueueLength: Invoke
    onStatusChanged: Subscribe
  }
  sync: {
    getConfig: Invoke
    getStatus: Invoke
    saveConfig: Invoke
    testConnection: Invoke
    switchService: Invoke
    disable: Invoke
    disconnect: Invoke
    enableCategory: Invoke
    disableCategory: Invoke
    manualSync: Invoke
    resolveConflict: Invoke
    forceFullSync: Invoke
    toggleAutoSync: Invoke
    setAutoSyncInterval: Invoke
    clearAll: Invoke
    downloadImage: Invoke
    uploadImage: Invoke
    cleanupUnusedImages: Invoke
    getUnusedImagesStats: Invoke
    connectQr: Invoke
    connectOptions: Invoke
    phoneDownloadQr: Invoke
    onSyncStart: Subscribe
    onSyncProgress: Subscribe
    onSyncComplete: Subscribe
    onSyncError: Subscribe
    onConflictDetected: Subscribe
  }
  mcp: {
    getConfig: Invoke
    removeLegacy: Invoke
  }
  invoke: (channel: any, ...args: any[]) => Promise<any>
  on: (channel: any, callback: any) => void
  removeListener: (channel: any, callback: any) => void
  ipcRenderer: {
    on: (channel: any, callback: any) => void
    removeAllListeners: (channel: any) => void
  }
}
