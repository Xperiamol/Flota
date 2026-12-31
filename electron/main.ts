import saveWindowsModule = require('./utils/saveWindows')
const { saveAllWindows, saveWindow } = saveWindowsModule
import windowReleaserModule = require('./services/windowReleaser')
const { WindowReleaser } = windowReleaserModule
import electronModule = require('electron')
const { app, BrowserWindow, Notification, shell, Tray, Menu, nativeImage, protocol, nativeTheme, net, session, ipcMain } = electronModule
import path = require('path')

// 加载环境变量
// 在打包环境中，.env 文件位于 resources 目录
// 在开发环境中，.env 文件位于项目根目录
// 注意：process.resourcesPath 在打包后指向 resources 目录，开发模式下指向 node_modules/electron/dist/resources
const isEnvPackaged = app.isPackaged

if (isEnvPackaged) {
  require('dotenv').config({ path: path.join(process.resourcesPath, '.env') })
} else {
  require('dotenv').config()
}

import fs = require('fs')
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

// ── 文件日志系统 ────────────────────────────────────────────────────────────────
// 生产环境将 error/warn 写入文件，让用户可以把日志文件发给开发者排查
const _pendingLogs: string[] = []
let _logFilePath: string | null = null

function _fileLog(level: string, args: unknown[]) {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map(a => {
    if (a instanceof Error) return `${a.message}\n${a.stack}`
    if (typeof a === 'object' && a !== null) { try { return JSON.stringify(a) } catch { return String(a) } }
    return String(a)
  }).join(' ')}\n`
  if (_logFilePath) {
    try { fs.appendFileSync(_logFilePath, line, 'utf8') } catch {}
  } else {
    _pendingLogs.push(line)
  }
}

function setupFileLogging() {
  try {
    const logDir = app.getPath('userData')
    _logFilePath = path.join(logDir, 'flota.log')
    // 超过 5MB 自动轮转
    if (fs.existsSync(_logFilePath) && fs.statSync(_logFilePath).size > 5 * 1024 * 1024) {
      const oldPath = _logFilePath + '.old'
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath)
      fs.renameSync(_logFilePath, oldPath)
    }
    fs.appendFileSync(_logFilePath, `\n=== Flota 启动 ${new Date().toISOString()} (isDev=${isDev}) ===\n`, 'utf8')
    _pendingLogs.forEach(line => { try { fs.appendFileSync(_logFilePath, line, 'utf8') } catch {} })
    _pendingLogs.length = 0
  } catch {}
}

// 将 console.error / console.warn 同时写入文件（仅生产环境）
if (!isDev) {
  const _origError = console.error.bind(console)
  const _origWarn = console.warn.bind(console)
  console.error = (...args) => { _origError(...args); _fileLog('ERROR', args) }
  console.warn = (...args) => { _origWarn(...args); _fileLog('WARN', args) }
}
// ────────────────────────────────────────────────────────────────────────────────

// 生产环境：禁用 console.log/info/debug，减少 I/O 开销
if (!isDev) {
  const noop = () => {}
  console.log = noop
  console.info = noop
  console.debug = noop
}

// 设置 Windows 通知的应用标识符（必须在 app.whenReady 之前）
if (process.platform === 'win32') {
  app.setAppUserModelId('com.flota.app')
}

// macOS 必须始终以普通前台应用运行，否则 Dock 可能只保留固定图标，
// 却不把当前进程标记为正在运行。窗口从托盘或快捷键恢复时也再次确认。
if (process.platform === 'darwin') {
  app.setActivationPolicy('regular')
}

async function ensureMacDockVisible() {
  if (process.platform !== 'darwin') return

  try {
    if (app.isReady() && app.dock) {
      await app.dock.show()
    }
  } catch (error) {
    console.error('[Main] 恢复 macOS Dock 图标失败:', error)
  }
}

// 注册自定义协议（必须在 app.whenReady 之前）
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      // standard=true 才会被 Chromium 视为“标准协议”，从而支持对 app:// 进行 CORS/fetch。
      // 否则会出现：Cross origin requests are only supported for protocol schemes: ... (不含 app)
      standard: true,
      secure: true,
      corsEnabled: true,
      supportFetchAPI: true,
      stream: true
    }
  }
])

// 导入服务
import DatabaseManager = require('./dao/DatabaseManager')
import NoteService = require('./services/NoteService')
import SettingsService = require('./services/SettingsService')
import TodoService = require('./services/TodoService')
import TagService = require('./services/TagService')
import ConversationService = require('./services/ConversationService')
import WindowManager = require('./services/WindowManager')
import DataImportService = require('./services/DataImportService')
import BackupService = require('./services/BackupService')
import CloudBackupService = require('./services/CloudBackupService')
import ShortcutService = require('./services/ShortcutService')
import NotificationService = require('./services/NotificationService')
import ImageService = require('./services/ImageService')
import PluginManager = require('./services/PluginManager')
import AIService = require('./services/AIService')
import AIChatService = require('./services/aichat')
import WebSearchService = require('./services/websearch')
import WidgetService = require('./services/widgets/WidgetService')
import ClipService = require('./services/clipper/ClipService')
import IngressService = require('./services/clipper/IngressService')
import widgetRuntime = require('./services/widgets/runtime')
import MCPDownloader = require('./services/MCPDownloader')
import mcpHandlersModule = require('./ipc/mcpHandlers')
const { setupMCPHandlers } = mcpHandlersModule
import STTService = require('./services/STTService')
import Mem0Service = require('./services/Mem0Service')
import HistoricalDataMigrationService = require('./services/HistoricalDataMigrationService')
import CalDAVSyncService = require('./services/CalDAVSyncService')
import GoogleCalendarService = require('./services/GoogleCalendarService')
import ProxyService = require('./services/ProxyService')
import syncIPCHandlerModule = require('./ipc/SyncIPCHandler')
const { getInstance: getSyncIPCHandler } = syncIPCHandlerModule
import networkServiceModule = require('./services/NetworkService')
const { getInstance: getNetworkService } = networkServiceModule
import offlineSyncQueueModule = require('./services/OfflineSyncQueue')
const { getInstance: getOfflineSyncQueue } = offlineSyncQueueModule
import loggerServiceModule = require('./services/LoggerService')
const { getInstance: getLogger } = loggerServiceModule
import externalFileServiceModule = require('./services/ExternalFileService')
const { ExternalFileService, extractFilesFromArgv } = externalFileServiceModule
import externalFileHandlersModule = require('./ipc/externalFileHandlers')
const { registerExternalFileHandlers } = externalFileHandlersModule
import appMenuModule = require('./utils/appMenu')
const { installAppMenu } = appMenuModule
import mainTrModule = require('./utils/mainTr')
const { tr, setMainLanguage } = mainTrModule
declare global {
  namespace Electron {
    interface App { isQuiting?: boolean }
  }
}
import type EditorDraftService = require('./services/EditorDraftService')
import type NoteDAO = require('./dao/NoteDAO')
import type TodoDAO = require('./dao/TodoDAO')
import type SettingDAO = require('./dao/SettingDAO')
import type retrievalModule = require('./services/retrieval/service')
import type TrashRetention = require('./services/TrashRetention')
import type AutomationScheduler = require('./services/aichat/AutomationScheduler')
import type DesktopWidgets = require('./services/widgets/DesktopWidgets')


/** initializeServices() 逐个挂上的服务 */
interface MainServices {
  editorDraftService: EditorDraftService
  dbManager: ReturnType<typeof DatabaseManager.getInstance>
  noteService: NoteService
  settingsService: SettingsService
  todoService: TodoService
  tagService: TagService
  conversationService: ConversationService
  imageService: ImageService
  dataImportService: DataImportService
  backupService: BackupService
  cloudBackupService: CloudBackupService
  noteDAO: NoteDAO
  todoDAO: TodoDAO
  retrieval?: ReturnType<typeof retrievalModule.createRetrievalService>
  trashRetention: TrashRetention
  aiService: AIService
  sttService: STTService
  webSearchService: WebSearchService
  widgetService: WidgetService
  clipService: ClipService
  clipSettingDAO: SettingDAO
  ingressService: IngressService
  aiChatService: AIChatService | null
  mem0Service: Mem0Service
  migrationService: HistoricalDataMigrationService
  conversationSessions?: ConversationSessions
  automationScheduler?: AutomationScheduler
  notificationService: NotificationService
  syncIPCHandler: ReturnType<typeof getSyncIPCHandler>
  calDAVSyncService: CalDAVSyncService
  googleCalendarService: GoogleCalendarService
  proxyService: ProxyService
  networkService: ReturnType<typeof getNetworkService>
  offlineSyncQueue: ReturnType<typeof getOfflineSyncQueue>
  mcpDownloader: MCPDownloader
  desktopWidgets?: DesktopWidgets
  shortcutService: ShortcutService
  pluginManager: PluginManager
}

// 保持对窗口对象的全局引用，如果不这样做，当JavaScript对象被垃圾回收时，窗口将自动关闭
let mainWindow: Electron.BrowserWindow | null
let retrievalStartTimer: NodeJS.Timeout | undefined
let services = {} as MainServices
let windowManager: WindowManager
let shortcutService: ShortcutService
let tray: Electron.Tray | null = null
let pluginManager: PluginManager
let cspConfigured = false

// 布尔设置在启动早期、窗口事件里同步读取
function readSettingFlag(key: string, fallback = true) {
  try {
    const SettingDAO = require('./dao/SettingDAO')
    const row = new SettingDAO().get(key)
    if (row && row.value !== undefined) return row.value !== false && row.value !== 'false'
  } catch {}
  return fallback
}

// 隐藏到托盘一段时间后释放主窗口（见 services/windowReleaser.js）
const windowReleaser = new WindowReleaser({
  getWindow: () => mainWindow,
  isEnabled: () => !app.isQuiting && readSettingFlag('release_hidden_window'),
  isBusy: () => Boolean(services.conversationSessions?.runs.size),
  flush: (win) => saveWindow(win),
  destroy: (win) => {
    console.log('[Main] 主窗口隐藏已久，释放界面进程')
    mainWindow = null
    win.destroy()
  },
  delayMs: Number(process.env.FLOTA_RELEASE_DELAY_MS) || undefined
})

// 当前主窗口的界面挂载完成后兑现；发给界面的消息太早会丢
let mainWindowReady = Promise.resolve(null)

function presentWindow(win: Electron.BrowserWindow) {
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

/**
 * 把主窗口叫到前面（已释放则先重建），然后执行要做的事。
 * @returns {boolean} 主窗口不可用（正在启动或退出）时返回 false
 */
function showMainWindow(then?: (win: Electron.BrowserWindow) => void) {
  if (mainWindow && !mainWindow.isDestroyed()) presentWindow(mainWindow)
  else if (windowReleaser.released && !app.isQuiting) createWindow() // 加载好后自己显示
  else return false
  if (then) mainWindowReady.then((win) => { if (win && !win.isDestroyed()) then(win) })
  return true
}

// 外部文件（双击 .md / .excalidraw、拖到 Dock、「打开方式」）
const externalFileService = new ExternalFileService()
// 每个文件在自己的独立窗口中打开；窗口管理器就绪前的文件先排队
externalFileService.attach((filePath) => {
  if (!windowManager) return false
  windowManager.createExternalFileWindow(filePath).catch((error) => {
    console.error('[ExternalFile] 打开文件窗口失败:', error)
  })
  return true
})

// macOS 通过 open-file 事件传入文件；必须在 ready 之前注册，才能接住冷启动时的文件
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  externalFileService.open(filePath)
})

function setupContentSecurityPolicy() {
  if (cspConfigured) return
  cspConfigured = true

  const scriptSrc = isDev
    ? "'self' 'unsafe-eval' app: http://localhost:5174"
    : "'self' app:"
  const connectSrc = isDev
    ? "'self' app: https: http://localhost:* ws://localhost:*"
    : "'self' app: https:"
  const csp = [
    "default-src 'self' app:",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' app: data: blob: https: http:",
    "font-src 'self' data:",
    "media-src 'self' app: data: blob: https: http:",
    `connect-src ${connectSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'"
  ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    // 开发模式下主窗口加载 Vite dev server（http://localhost:5174），
    // Vite/react 会注入 inline script 作为 preamble；如果我们强行覆盖 CSP，会导致
    // “@vitejs/plugin-react can't detect preamble” 以及 inline script 被拦截。
    if (isDev && typeof details.url === 'string' && details.url.startsWith('http://localhost:5174')) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    // 组件文档自带更严格的 CSP（见 widgets/runtime.js），且需要被主窗口以 iframe 嵌入
    if (typeof details.url === 'string' && (details.url.startsWith('app://widget/') || details.url.startsWith('app://widget-runtime/'))) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp]
      }
    })
  })
}

function createWindow() {
  setupContentSecurityPolicy()

  // 加载保存的窗口状态
  const windowStatePath = path.join(app.getPath('userData'), 'window-state.json')
  let windowState = {
    width: 1400,  // 默认更宽的窗口
    height: 900,
    x: undefined,
    y: undefined,
    isMaximized: false
  }

  // 尝试读取保存的窗口状态
  try {
    if (fs.existsSync(windowStatePath)) {
      const savedState = JSON.parse(fs.readFileSync(windowStatePath, 'utf8'))
      // 验证保存的状态是否有效
      if (savedState.width && savedState.height) {
        windowState = { ...windowState, ...savedState }
        console.log('[Main] 已加载保存的窗口状态:', windowState)
      }
    }
  } catch (error) {
    console.error('[Main] 加载窗口状态失败:', error)
  }

  // 创建浏览器窗口
  const winIconPath = isDev
    ? path.join(__dirname, '../build/logo.ico')
    : path.join(process.resourcesPath, 'build/logo.ico')

  mainWindow = new BrowserWindow({
    width: windowState.width,
    height: windowState.height,
    x: windowState.x,
    y: windowState.y,
    minWidth: 800,
    minHeight: 600,
    icon: fs.existsSync(winIconPath) ? winIconPath : undefined,
    webPreferences: {
      nodeIntegration: false, // 安全考虑，禁用node集成
      contextIsolation: true, // 启用上下文隔离
      enableRemoteModule: false, // 禁用remote模块
      devTools: true, // 允许开发者工具（通过7次点击头像启用）
      preload: path.join(__dirname, 'preload.js') // 预加载脚本
    } as Electron.WebPreferences,
    titleBarStyle: 'hidden', // 隐藏默认标题栏，使用自定义标题栏
    // 顶部那一行高 46，红绿灯直径 14：中线对齐
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 16 } : undefined,
    frame: false, // 完全隐藏窗口边框
    show: false // 先不显示窗口，等加载完成后再显示
  })

  const createdWindow = mainWindow
  windowReleaser.released = false
  windowReleaser.attach(createdWindow)
  mainWindowReady = new Promise((resolve) => {
    const onReady = (event) => {
      if (createdWindow.isDestroyed() || event.sender !== createdWindow.webContents) return
      ipcMain.off('window:renderer-ready', onReady)
      resolve(createdWindow)
    }
    ipcMain.on('window:renderer-ready', onReady)
  })

  // 所有显示路径（启动、托盘、全局快捷键、第二实例）最终都会触发 show。
  // 在这里统一恢复 Dock 状态，避免某条路径遗漏。
  mainWindow.on('show', () => {
    void ensureMacDockVisible()
  })

  // 如果之前是最大化状态，恢复最大化
  if (windowState.isMaximized) {
    mainWindow.maximize()
  }

  // 保存窗口状态的函数
  const saveWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return

    try {
      const isMaximized = mainWindow.isMaximized()
      const bounds = mainWindow.getBounds()

      // 只在非最大化时保存位置和大小
      const stateToSave = {
        isMaximized,
        ...(isMaximized ? {} : bounds)
      }

      // 如果之前有保存的非最大化状态，保留它
      if (isMaximized && fs.existsSync(windowStatePath)) {
        const existingState = JSON.parse(fs.readFileSync(windowStatePath, 'utf8'))
        stateToSave.width = existingState.width || bounds.width
        stateToSave.height = existingState.height || bounds.height
        stateToSave.x = existingState.x
        stateToSave.y = existingState.y
      } else if (!isMaximized) {
        stateToSave.width = bounds.width
        stateToSave.height = bounds.height
        stateToSave.x = bounds.x
        stateToSave.y = bounds.y
      }

      fs.writeFileSync(windowStatePath, JSON.stringify(stateToSave, null, 2))
    } catch (error) {
      console.error('[Main] 保存窗口状态失败:', error)
    }
  }

  // 监听窗口状态变化
  mainWindow.on('resize', saveWindowState)
  mainWindow.on('move', saveWindowState)
  mainWindow.on('maximize', saveWindowState)
  mainWindow.on('unmaximize', saveWindowState)

  // 监听窗口失去焦点（进入后台20秒后触发迁移）
  mainWindow.on('blur', () => {
    if (services.migrationService) {
      services.migrationService.triggerMigrationOnBackground();
    }
  })

  // 监听窗口获得焦点（取消后台迁移）
  mainWindow.on('focus', () => {
    if (services.migrationService) {
      services.migrationService.cancelBackgroundMigration();
    }
  })

  // 处理新窗口打开请求（阻止外部链接在新窗口中打开）
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    console.log('[Main] 拦截新窗口请求:', url)

    // 如果是 Excalidraw 素材库相关的 URL，在默认浏览器中打开
    if (url.includes('excalidraw.com') || url.includes('libraries.excalidraw.com')) {
      console.log('[Main] 在外部浏览器中打开 Excalidraw 链接')
      shell.openExternal(url)
      return { action: 'deny' }
    }

    // 其他外部链接也在浏览器中打开
    if (url.startsWith('http://') || url.startsWith('https://')) {
      console.log('[Main] 在外部浏览器中打开链接:', url)
      shell.openExternal(url)
      return { action: 'deny' }
    }

    // 阻止所有其他新窗口
    return { action: 'deny' }
  })

  // 拦截当前 webContents 的内部导航（例如 a[href] 直点、location.href、SSO 重定向），
  // 任何离开 app 自己的 origin 的 http(s) 跳转都改用系统浏览器打开。
  // 仅 setWindowOpenHandler 不够：内部导航不会触发新窗口。
  const isInternalUrl = (url) => {
    if (!url) return true
    if (url.startsWith('app:')) return true
    if (url.startsWith('file://')) return true
    if (isDev && url.startsWith('http://localhost:5174')) return true
    return false
  }

  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (isInternalUrl(navigationUrl)) return
    if (navigationUrl.startsWith('http://') || navigationUrl.startsWith('https://')) {
      event.preventDefault()
      console.log('[Main] 拦截内部导航至外部链接:', navigationUrl)
      shell.openExternal(navigationUrl)
    }
  })

  mainWindow.webContents.on('will-redirect', (event, navigationUrl) => {
    if (isInternalUrl(navigationUrl)) return
    if (navigationUrl.startsWith('http://') || navigationUrl.startsWith('https://')) {
      event.preventDefault()
      console.log('[Main] 拦截重定向至外部链接:', navigationUrl)
      shell.openExternal(navigationUrl)
    }
  })

  // 加载应用
  if (isDev) {
    mainWindow.loadURL('http://localhost:5174')
    // 开发模式下打开开发者工具
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  // 当窗口准备好显示时显示窗口
  mainWindow.once('ready-to-show', () => {
    mainWindow.show()

    // 生产模式下禁用开发者工具快捷键和右键菜单
    if (!isDev) {
      // 阻止开发者工具快捷键（Ctrl+Shift+I, F12等）
      mainWindow.webContents.on('before-input-event', (event, input) => {
        // 阻止 Ctrl+Shift+I
        if (input.control && input.shift && input.key.toLowerCase() === 'i') {
          event.preventDefault()
          console.log('[Main] 已阻止开发者工具快捷键 Ctrl+Shift+I')
        }
        // 阻止 F12
        if (input.key === 'F12') {
          event.preventDefault()
          console.log('[Main] 已阻止开发者工具快捷键 F12')
        }
        // 阻止 Ctrl+Shift+C (检查元素)
        if (input.control && input.shift && input.key.toLowerCase() === 'c') {
          event.preventDefault()
          console.log('[Main] 已阻止开发者工具快捷键 Ctrl+Shift+C')
        }
      })

      // 正式版应用内禁用 Electron 原生右键菜单（统一由前端自定义菜单处理）
      mainWindow.webContents.on('context-menu', (event) => {
        event.preventDefault()
      })
    }

    // 同步事件转发已由 SyncIPCHandler 自动处理
  })

  // 当窗口关闭时触发 - 最小化到托盘而不是退出
  mainWindow.on('close', (event) => {
    // 设置 → 通用 → 关闭主窗口时：隐藏到托盘（默认）或直接退出
    if (!app.isQuiting) {
      let closeToTray = true
      try {
        const SettingDAO = require('./dao/SettingDAO')
        const row = new SettingDAO().get('close_to_tray')
        if (row && row.value === false) closeToTray = false
      } catch {}
      if (!closeToTray) {
        event.preventDefault()
        app.isQuiting = true
        setImmediate(() => app.quit())
        return
      }
    }
    if (!app.isQuiting) {
      event.preventDefault()
      mainWindow.hide()

      // 首次最小化到托盘时显示提示
      if (!global.hasShownTrayNotification) {
        const iconPath = isDev
          ? path.join(__dirname, '../logo.png')
          : path.join(process.resourcesPath, 'logo.png')

        new Notification({
          title: 'Flota',
          body: tr('应用已最小化到系统托盘，双击托盘图标可重新打开窗口'),
          icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined
        }).show()
        global.hasShownTrayNotification = true
      }
    }
  })

  mainWindow.on('closed', () => {
    // 取消引用window对象，如果你的应用支持多窗口，
    // 通常会把多个window对象存放在一个数组里，
    // 与此同时，你应该删除相应的元素。
    if (mainWindow === createdWindow) mainWindow = null
  })
}

// 构建托盘菜单（语言切换时重建）
function buildTrayMenuTemplate(): Electron.MenuItemConstructorOptions[] {
  return [
    {
      label: tr('显示主窗口'),
      click: () => { showMainWindow() }
    },
    {
      label: tr('隐藏窗口'),
      click: () => {
        if (mainWindow) {
          mainWindow.hide()
        }
      }
    },
    { type: 'separator' },
    {
      label: tr('新建笔记'),
      accelerator: 'CmdOrCtrl+N',
      click: () => {
        showMainWindow((win) => win.webContents.send('create-new-note'))
      }
    },
    {
      label: tr('快速输入'),
      accelerator: 'CmdOrCtrl+Shift+N',
      click: async () => {
        try {
          // 创建空白笔记
          const result = await services.noteService.createNote({
            title: '',
            content: '',
            category: '',
            tags: []
          });

          if (result.success && result.data) {
            // 在独立窗口打开
            await windowManager.createNoteWindow(result.data.id, { discardIfBlank: true });
          }
        } catch (error) {
          console.error('快速输入失败:', error);
        }
      }
    },
    { type: 'separator' },
    {
      label: tr('设置'),
      click: () => {
        showMainWindow((win) => win.webContents.send('open-settings'))
      }
    },
    { type: 'separator' },
    {
      label: tr('退出应用'),
      accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Ctrl+Q',
      click: () => {
        app.quit()
      }
    }
  ]
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenuTemplate()))
}

// 创建系统托盘
function createTray() {
  try {
    // 根据是否打包选择路径
    const icoPath = isDev
      ? path.join(__dirname, '../build/logo.ico')
      : path.join(process.resourcesPath, 'build/logo.ico')
    const pngPath = isDev
      ? path.join(__dirname, '../logo.png')
      : path.join(process.resourcesPath, 'logo.png')
    const macTemplatePngPath = isDev
      ? path.join(__dirname, '../logomac.png')
      : path.join(process.resourcesPath, 'logomac.png')

    let trayIcon = null

    // macOS: 使用 template image（单色，跟随系统深浅色），并使用更合适的 16px 托盘尺寸
    if (process.platform === 'darwin') {
      if (fs.existsSync(macTemplatePngPath)) {
        const raw = nativeImage.createFromPath(macTemplatePngPath)
        if (!raw.isEmpty()) {
          // 关键点：
          // - macOS 菜单栏托盘图标“外圈阴影/占位”跟最终图标尺寸强相关
          // - 用户希望“图形更大”但“占位/阴影不变”，因此不能简单把最终尺寸放大
          // - 方案：按 alpha 通道自动裁掉透明留白，再等比缩放到 16px 以内
          //   (不强行裁成正方形，避免把左右图形截断)
          let img = raw
          try {
            const { width, height } = raw.getSize()
            const buf = raw.toBitmap()
            if (buf && buf.length >= width * height * 4) {
              // Heuristic alpha threshold; ignore near-transparent pixels.
              const alphaThreshold = 16
              let minX = width,
                minY = height,
                maxX = -1,
                maxY = -1

              for (let y = 0; y < height; y++) {
                const row = y * width * 4
                for (let x = 0; x < width; x++) {
                  const a = buf[row + x * 4 + 3]
                  if (a > alphaThreshold) {
                    if (x < minX) minX = x
                    if (y < minY) minY = y
                    if (x > maxX) maxX = x
                    if (y > maxY) maxY = y
                  }
                }
              }

              if (maxX >= 0 && maxY >= 0) {
                // Add a tiny padding so strokes don't touch the edge after resize.
                const pad = Math.max(1, Math.round(Math.min(width, height) * 0.01))
                const x0 = Math.max(0, minX - pad)
                const y0 = Math.max(0, minY - pad)
                const x1 = Math.min(width - 1, maxX + pad)
                const y1 = Math.min(height - 1, maxY + pad)
                const cropW = Math.max(1, x1 - x0 + 1)
                const cropH = Math.max(1, y1 - y0 + 1)
                img = raw.crop({ x: x0, y: y0, width: cropW, height: cropH })
              }
            }
          } catch (_) {
            // If pixel scanning/crop fails, fall back to original image.
            img = raw
          }

          // Fit into 16x16 while preserving aspect ratio (avoid distortion/clipping).
          try {
            const s = img.getSize()
            const scale = Math.min(16 / s.width, 16 / s.height)
            const w = Math.max(1, Math.round(s.width * scale))
            const h = Math.max(1, Math.round(s.height * scale))
            trayIcon = img.resize({ width: w, height: h })
          } catch (_) {
            trayIcon = img.resize({ width: 16, height: 16 })
          }
          trayIcon.setTemplateImage(true)
        }
      }
    }

    // 优先使用多尺寸 ICO（含 16/32/48 等标准 Windows 尺寸）
    if (!trayIcon && fs.existsSync(icoPath)) {
      trayIcon = nativeImage.createFromPath(icoPath)
    }
    // ICO 加载失败则用 PNG 缩放到 32x32
    if (!trayIcon || trayIcon.isEmpty()) {
      if (fs.existsSync(pngPath)) {
        const raw = nativeImage.createFromPath(pngPath)
        if (!raw.isEmpty()) {
          const size = process.platform === 'darwin' ? 16 : 32
          trayIcon = raw.resize({ width: size, height: size })
          if (process.platform === 'darwin') trayIcon.setTemplateImage(true)
        }
      }
    }
    // 两者都失败 → 不创建托盘，避免透明空图标
    if (!trayIcon || trayIcon.isEmpty()) {
      console.error('[Tray] 图标文件无法加载，系统托盘不可用')
      return
    }

    tray = new Tray(trayIcon)
    tray.setToolTip('Flota')

    // 创建托盘菜单
    updateTrayMenu()

    // 双击托盘图标显示/隐藏主窗口
    tray.on('double-click', () => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mainWindow.hide()
      else showMainWindow()
    })

    console.log('系统托盘创建成功')
  } catch (error) {
    console.error('创建系统托盘失败:', error)
  }
}

// 初始化服务
async function initializeServices() {
  try {
    // 初始化数据库
    const dbManager = DatabaseManager.getInstance()
    await dbManager.initialize()
    services.editorDraftService = new (require('./services/EditorDraftService'))(dbManager)
    const recoveredDrafts = services.editorDraftService.recover()
    if (recoveredDrafts) console.log(`[Drafts] 已恢复 ${recoveredDrafts} 篇草稿副本`)

    // 将 dbManager 加入 services，供 PluginManager 等使用
    services.dbManager = dbManager

    // 初始化服务
    services.noteService = new NoteService()
    services.settingsService = new SettingsService()
    services.todoService = new TodoService()
    for (const event of ['todo-created', 'todo-updated', 'todo-deleted', 'todos-batch-updated', 'todos-batch-deleted', 'todos-batch-completed', 'todos-imported']) {
      services.todoService.on(event, () => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('todo:changed')
        }
      })
    }
    services.tagService = new TagService()
    services.conversationService = new ConversationService()
    services.imageService = new ImageService()
    // 导入 Obsidian 时把笔记图片存进 images/ 目录（以前传的是从未赋值的 imageStorageService，图片全部丢失）
    services.dataImportService = new DataImportService(services.noteService, services.settingsService, services.imageService, services.todoService)
    services.backupService = new BackupService()
    services.cloudBackupService = new CloudBackupService(services.backupService)
    services.cloudBackupService.start()

    // 暴露 DAO 供插件使用
    const NoteDAO = require('./dao/NoteDAO')
    const TodoDAO = require('./dao/TodoDAO')
    services.noteDAO = new NoteDAO()
    services.todoDAO = new TodoDAO()

    // 并行初始化AI/STT/Mem0服务，减少启动时间
    const SettingDAO = require('./dao/SettingDAO')
    const settingDAO = new SettingDAO()
    // 启动时读取界面语言，菜单与对话框依此选择中英文
    setMainLanguage(settingDAO.get('language')?.value)
    try {
      const { createRetrievalService } = require('./services/retrieval/service')
      services.retrieval = createRetrievalService({
        getDb: () => dbManager.getDatabase(),
        recordings: require('./services/recordings').store(),
        embedder: () => services.mem0Service?.noteEmbedder?.() ?? null,
        isEnabled: () => settingDAO.get('retrieval_index_enabled')?.value !== false
      })
    } catch {
      console.warn('[Main] Could not create retrieval service')
    }

    // macOS：设置里旧的钥匙串密文迁移到本机密钥（只在存在旧密文时访问一次钥匙串），要在各服务读取设置之前完成
    try {
      const { migrateLegacySettingSecrets } = require('./services/SecretMigration')
      migrateLegacySettingSecrets(require('./dao/DatabaseManager').getInstance().getDatabase())
    } catch (error) {
      console.warn('[Main] 迁移本机机密失败:', error.message)
    }

    // 回收站自动清理：启动时清一次，之后每 6 小时检查
    // 设置里启用的可打开文件类型
    try {
      const { FILE_TYPES_SETTING_KEY, FILE_TYPES_KNOWN_KEY, LEGACY_KNOWN_TYPES, setEnabledFileTypes } = require('./services/ExternalFileService')
      const saved = settingDAO.get(FILE_TYPES_SETTING_KEY)?.value
      if (saved !== undefined && saved !== null) setEnabledFileTypes(saved, settingDAO.get(FILE_TYPES_KNOWN_KEY)?.value ?? LEGACY_KNOWN_TYPES)
    } catch (error) {
      console.warn('[Main] 读取可打开文件类型失败:', error.message)
    }

    const TrashRetention = require('./services/TrashRetention')
    services.trashRetention = new TrashRetention({ settingDAO, noteService: services.noteService })
    services.trashRetention.start()
    
    services.aiService = new AIService(settingDAO)
    services.sttService = new STTService(settingDAO)
    services.webSearchService = new WebSearchService(services.aiService)
    services.widgetService = new WidgetService({
      noteService: services.noteService,
      todoService: services.todoService,
      aiService: services.aiService,
      getStoreDir: () => (app.isPackaged
        ? path.join(process.resourcesPath, 'plugins', 'widgets')
        : path.join(__dirname, '..', 'plugins', 'widgets')),
      broadcast: (channel, data) => {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (win && !win.isDestroyed()) win.webContents.send(channel, data)
        })
      },
      // 组件通知与定时提醒：点击后打开主窗口里的这个组件实例
      showNotification: ({ title, body, widgetId, instanceId }) => {
        if (!Notification.isSupported()) return
        const notification = new Notification({ title, body, silent: false })
        notification.on('click', () => {
          showMainWindow((win) => win.webContents.send('widget:open-instance', { widgetId, instanceId }))
        })
        notification.show()
      }
    } as ConstructorParameters<typeof WidgetService>[0])
    services.widgetService.startScheduler()
    services.clipService = new ClipService({
      getDefaults: () => require('./ipc/clipperHandlers').readClipperSettings(settingDAO),
      noteService: services.noteService,
      imageService: services.imageService,
      todoService: services.todoService,
      getChatService: () => services.aiChatService,
      aiService: services.aiService,
      broadcast: (channel, data) => {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (win && !win.isDestroyed()) win.webContents.send(channel, data)
        })
      }
    })
    services.clipSettingDAO = settingDAO
    let httpMcpServer = null
    services.ingressService = new IngressService({
      version: app.getVersion(),
      // 应用内 HTTP MCP：与 stdio 版共用工具定义，额外提供剪藏与组件工具
      createMcpServer: () => {
        if (!httpMcpServer) {
          const MCPServer = require('./services/MCPServer')
          httpMcpServer = new MCPServer({
            noteService: services.noteService,
            todoService: services.todoService,
            tagService: services.tagService,
            aiService: services.aiService,
            mem0Service: services.mem0Service,
            clipService: services.clipService,
            widgetService: services.widgetService
          })
        }
        return httpMcpServer.createServer()
      },
      // 外部消息交给声明了 ingress 能力的插件处理（剪藏由“网页剪藏”插件接管）
      resolveHandler: (kind) => {
        const handler = pluginManager?.resolveIngressHandler?.(kind)
        if (!handler) return null
        return async (payload, context) => {
          const result = (await handler(payload, context)) as { error?: string; [key: string]: unknown } | null | undefined
          if (result && result.error) throw Object.assign(new Error(result.error), { status: 400, code: 'HANDLER_ERROR' })
          return result
        }
      },
      getTargets: () => {
        const db = dbManager.getDatabase()
        const { readClipperSettings } = require('./ipc/clipperHandlers')
        return {
          // 剪藏用标签归类：扩展弹窗预填默认标签，并用常用标签做补全
          defaultTags: readClipperSettings(settingDAO).defaultTags,
          tags: db.prepare('SELECT name FROM tags WHERE usage_count > 0 ORDER BY usage_count DESC LIMIT 50').all().map((row) => row.name)
        }
      }
    })
    // AI Chat 助手服务（需在 mem0Service 初始化后设置）
    services.aiChatService = null // 延迟到后面初始化
    
    const dbPath = path.join(app.getPath('userData'), 'database', 'flota.db')
    const appDataPath = app.getPath('userData')
    services.mem0Service = new Mem0Service(dbPath, appDataPath, { autoReindex: true })
    services.migrationService = new HistoricalDataMigrationService(services.mem0Service, services.aiService)
    // 引擎状态（加载 / 失败 / 下载模型 / 重算向量进度）推给设置页
    services.mem0Service.on('status', (status) => {
      BrowserWindow.getAllWindows().forEach((win) => {
        if (win && !win.isDestroyed()) win.webContents.send('mem0:status-changed', status)
      })
    })

    // 并行初始化所有AI服务
    const logger = getLogger()
    Promise.all([
      services.aiService.initialize().catch(e => logger.error('Main', 'AI service init failed', e)),
      services.sttService.initialize().catch(e => logger.error('Main', 'STT service init failed', e)),
      services.mem0Service.initialize().then(result => {
        if (result.success) {
          logger.info('Main', 'Mem0 service initialized')
          services.migrationService.startAutoMigration('current_user')
        } else {
          logger.warn('Main', 'Mem0 service initialization failed: ' + result.error)
        }
      }).catch(e => logger.error('Main', 'Mem0 service error', e))
    ]).then(() => {
      logger.info('Main', '所有AI服务初始化完成')
      // 初始化 AI Chat 助手服务
      services.aiChatService = new AIChatService(
        services.aiService, services.noteDAO, services.todoDAO, services.mem0Service,
        services.webSearchService, services.retrieval
      )
      services.aiChatService.setActionJournalNoteService(services.noteService)
      services.aiChatService.setWidgetService(services.widgetService)
      // AI 会话由主进程持有：发送、流式进度、结果保存都在这里完成，再广播给所有窗口
      services.conversationSessions = new ConversationSessions({
        dao: services.conversationService.dao,
        aiChatService: services.aiChatService,
        aiService: services.aiService,
        logger,
        broadcast: (channel, payload) => {
          for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(channel, payload)
        },
      })
      // AI 定时任务：到点在任务自己的对话里跑一轮，跑完发通知，点击打开这条对话
      const AutomationScheduler = require('./services/aichat/AutomationScheduler')
      services.automationScheduler = new AutomationScheduler({
        settingDAO: services.aiService.settingDAO,
        logger,
        runTask: async (task) => {
          const config = ((await services.aiService.getConfig())?.data || {}) as { enabled?: boolean }
          if (!config.enabled) return { success: false, error: tr('AI 功能未开启') }
          const now = new Date().toLocaleString('zh-CN', { hour12: false })
          const text = `【定时任务「${task.title}」自动执行，现在是 ${now}】\n${task.prompt}\n\n（用户此刻不在对话里：直接把事情做完并给出结果，不要反问；需要写入的操作会生成确认卡，等用户回来确认。）`
          return services.conversationSessions.send({
            conversationId: task.id,
            meta: { title: `⏰ ${task.title}`, source: 'automation' },
            content: text,
            text,
            // 自动任务的对话标题固定为任务名，不用第一条消息
            options: { scene: 'automation', requestPrefix: 'auto', fixedTitle: `⏰ ${task.title}` },
          })
        },
        notify: (task, outcome) => {
          if (!Notification.isSupported()) return
          const firstLine = String(outcome.content || '').replace(/[#*>`_-]+/g, ' ').split('\n').map((line) => line.trim()).find(Boolean) || ''
          const body = outcome.success
            ? `${outcome.pendingCards ? tr('有 {0} 项等你确认 · ', outcome.pendingCards) : ''}${firstLine.slice(0, 80) || tr('已完成')}`
            : tr('没有完成：{0}', String(outcome.error || tr('未知原因')).slice(0, 80))
          const notification = new Notification({ title: `⏰ ${task.title}`, body, silent: false })
          notification.on('click', () => {
            showMainWindow((win) => win.webContents.send('ai:open-conversation', { conversationId: task.id }))
          })
          notification.show()
        },
      })
      services.aiChatService.setAutomationScheduler(services.automationScheduler)
      services.automationScheduler.start()
      services.aiChatService.setTodosChangedListener(() => {
        for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('todo:changed')
      })
      // AI 工具直接写库，不经过 NoteService 事件；这里补发通知，让打开中的笔记立即刷新
      services.aiChatService.setNotesChangedListener((notes) => {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (win && !win.isDestroyed()) win.webContents.send('ai:notes-changed', notes)
        })
      })
      // 画布提案的试渲染：在主窗口的渲染进程里用真实排版引擎渲染一次（见 src/utils/diagrams/canvasCheck.js）
      services.aiChatService.setCanvasChecker(async (payload) => {
        const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
        if (!win) return null
        const run = win.webContents.executeJavaScript(
          `window.__flotaCanvasCheck ? window.__flotaCanvasCheck(${JSON.stringify(payload)}) : null`
        )
        const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 60000))
        return Promise.race([run, timeout])
      })
      // 组件提案的预跑：在主窗口渲染进程的沙箱里按各尺寸运行草稿（见 src/utils/widgets/widgetCheck.js）
      services.aiChatService.setWidgetChecker(async (payload) => {
        const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
        if (!win) return null
        const run = win.webContents.executeJavaScript(
          `window.__flotaWidgetCheck ? window.__flotaWidgetCheck(${JSON.stringify(payload)}) : null`
        )
        const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 90000))
        return Promise.race([run, timeout])
      })
      services.aiChatService.setCurrentNoteGetter(async () => {
        // 通过 IPC 向渲染进程请求当前笔记ID，再从DAO获取
        try {
          // 主窗口里正在显示的笔记；不在笔记页时为 null（第一个窗口不一定是主窗口）
          const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
          if (!win) return null
          const noteId = await win.webContents.executeJavaScript(
            'window.__flotaVisibleNoteId ?? null'
          )
          if (!noteId) return null
          return services.noteDAO.findById(noteId)
        } catch (_) { return null }
      })
    })

    // 初始化通知服务
    services.notificationService = new NotificationService()

    // 初始化 SyncIPCHandler（集成 V3 同步服务）
    const syncIPCHandler = getSyncIPCHandler()
    await syncIPCHandler.initialize()
    services.syncIPCHandler = syncIPCHandler

    // 绑定离线同步队列到 V3 同步
    const offlineQueue = getOfflineSyncQueue()
    const v3Sync = require('./services/sync/V3SyncService').getInstance()
    offlineQueue.setSyncFunction(() => v3Sync.sync())

    // 初始化 CalDAV 日历同步服务
    services.calDAVSyncService = new CalDAVSyncService()
    await services.calDAVSyncService.initialize() // 恢复自动同步
    console.log('[Main] CalDAV sync service initialized')

    // 初始化 Google Calendar OAuth 同步服务
    services.googleCalendarService = new GoogleCalendarService()
    await services.googleCalendarService.initialize() // 恢复自动同步
    console.log('[Main] Google Calendar service initialized')

    // 初始化代理服务
    services.proxyService = new ProxyService()
    console.log('[Main] Proxy service initialized')

    // 初始化网络状态检测 & 离线同步队列
    services.networkService = getNetworkService()
    services.networkService.start()
    services.offlineSyncQueue = getOfflineSyncQueue()
    services.offlineSyncQueue.startAutoFlush()
    console.log('[Main] Network & OfflineSyncQueue initialized')

    // 初始化 MCP 下载服务
    services.mcpDownloader = new MCPDownloader()
    console.log('[Main] MCP Downloader initialized')

    // 将通知服务连接到TodoService
    services.todoService.setNotificationService(services.notificationService)

    // 监听通知点击事件，打开主窗口并聚焦到待办事项
    services.notificationService.on('notification-clicked', (todo) => {
      // 发送事件到渲染进程，让前端跳转到对应的待办事项
      showMainWindow((win) => win.webContents.send('todo:focus', todo.id))
    })

    // 初始化窗口管理器
    windowManager = new WindowManager(services.settingsService)
    await windowManager.initializeContentProtection()
    app.on('browser-window-created', (_event, window) => {
      windowManager.applyContentProtection(window)
    })
    services.notificationService.setWindowManager(windowManager)
    externalFileService.setReady()

    // 固定在桌面的组件：记住位置、尺寸、置顶，启动时按设置恢复（见 createWindow 之后的 restoreAll）
    const DesktopWidgets = require('./services/widgets/DesktopWidgets')
    services.desktopWidgets = new DesktopWidgets({
      settingDAO: services.aiService.settingDAO,
      windowManager,
      widgetService: services.widgetService,
      screen: require('electron').screen,
      logger: console,
    })

    // windowManager 就绪后再注册依赖它的 IPC 处理器，避免闭包捕获 undefined
    const { registerWindowHandlers } = require('./ipc/windowHandlers')
    registerWindowHandlers(windowManager)

    windowManager.on('todo-reminder-action', ({ type, todo, minutes }) => {
      try {
        if (type === 'complete') {
          const updatedTodo = services.todoService.toggleTodoComplete(todo.id)
          services.todoService.emit('todo-updated', updatedTodo)
        } else if (type === 'snooze') {
          services.notificationService.snoozeTodo(todo.id, minutes || 10)
        } else if (type === 'open') {
          services.notificationService.emit('notification-clicked', todo)
        }
      } catch (error) {
        console.error('处理待办提醒操作失败:', error)
      }
    })

    // 窗口管理器就绪后启动提醒，确保首次检查也使用应用内窗口
    services.notificationService.start()

    // 初始化快捷键服务
    shortcutService = new ShortcutService()
    services.shortcutService = shortcutService

    // 转发 NoteService 事件到所有渲染进程
    const broadcastToAll = (channel, data) => {
      try {
        BrowserWindow.getAllWindows().forEach(win => {
          if (win && !win.isDestroyed()) {
            win.webContents.send(channel, data)
          }
        })
      } catch (err) {
        console.error(`广播事件失败: ${channel}`, err)
      }
    }

    if (services && services.noteService) {
      services.noteService.on('note-created', (note) => {
        broadcastToAll('note:created', note)
      })
      services.noteService.on('note-updated', (note) => {
        broadcastToAll('note:updated', note)
      })
      services.noteService.on('note-deleted', (payload) => {
        broadcastToAll('note:deleted', payload)
      })
      windowManager.on('quick-note-closed', (noteId) => {
        // 全局快捷键建的笔记走的是另一个服务实例，主窗口还不知道它：留下来的话在这里补广播
        services.noteService.discardIfBlank(noteId)
          .then(async (discarded) => {
            if (discarded) return
            const { data } = await services.noteService.getNoteById(noteId)
            if (data && !data.is_deleted) broadcastToAll('note:created', data)
          })
          .catch((error) => console.error('处理快速笔记失败:', error))
      })
    }

    // 转发 SettingsService 的设置变更事件到所有渲染进程
    if (services && services.settingsService) {
      const syncMainLanguage = (language) => {
        setMainLanguage(language)
        installAppMenu({ showMainWindow, isDev })
        updateTrayMenu()
      }
      services.settingsService.on('setting-changed', (data) => {
        if (data?.key === 'hiddenMode') {
          windowManager.setContentProtection(data.value)
        }
        if (data?.key === 'language') {
          syncMainLanguage(data.value)
        }
        broadcastToAll('setting:changed', data)
      })
      services.settingsService.on('settings-reset', () => {
        syncMainLanguage(services.settingsService.getCachedSetting('language'))
      })
      services.settingsService.on('settings-imported', () => {
        syncMainLanguage(services.settingsService.getCachedSetting('language'))
      })
    }

    // 监听 DataImportService 的 Obsidian 事件并转发到渲染进程
    if (services && services.dataImportService) {
      const events = [
        'obsidian-import-started', 'obsidian-import-file-processing', 'obsidian-import-phase-changed',
        'obsidian-import-completed', 'obsidian-import-error',
        'obsidian-export-started', 'obsidian-export-note-processing', 
        'obsidian-export-completed', 'obsidian-export-error',
        'obsidian-import-warning', 'obsidian-export-warning'
      ];
      
      events.forEach(event => {
        services.dataImportService.on(event, (data) => broadcastToAll(event, data));
      });

      console.log('[Main] DataImportService 事件监听器已设置');
    }

    pluginManager = new PluginManager({
      app,
      services,
      shortcutService,
      windowAccessor: () => BrowserWindow.getAllWindows(),
      mainWindowAccessor: () => mainWindow,
      logger: console,
      isPackaged: app.isPackaged
    })

    services.pluginManager = pluginManager

    if (shortcutService && typeof shortcutService.setPluginManager === 'function') {
      shortcutService.setPluginManager(pluginManager)
    }

    // 延迟插件初始化，不阻塞窗口显示
    pluginManager.on('store-event', (event) => {
      broadcastToAll('plugin-store:event', event)
    })

    // 在窗口创建后异步初始化插件
    setTimeout(async () => {
      try {
        console.log('[Main] 开始异步初始化插件...')
        await pluginManager.initialize()
        console.log('[Main] 插件初始化完成')
        // 插件就绪后再开放本地接收通道（处理方由插件提供）
        services.ingressService?.start().catch((error) => console.error('[Main] 本地接收服务启动失败:', error))
      } catch (error) {
        console.error('[Main] 插件初始化失败:', error)
      }
    }, 500)

    pluginManager.on('store-event', (event) => {
      if (event?.type === 'ready') {
        console.log(`插件已就绪: ${event.plugin?.manifest?.name || event.pluginId}`)
      }
    })

    // 首次启动（还没有任何笔记）时创建示例笔记
    try {
      const { createWelcomeNotes } = require('./services/welcomeNotes')
      if (await createWelcomeNotes(services.noteService)) console.log('示例笔记创建成功')
    } catch (error) {
      console.error('创建示例笔记失败:', error)
    }

    console.log('所有服务初始化完成')
  } catch (error) {
    console.error('服务初始化失败:', error)
    app.quit()
  }
}

// 处理多实例问题 - 确保只有一个应用实例运行
const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  // 如果获取锁失败，说明已有实例在运行，退出当前实例
  console.log('应用已在运行，退出当前实例')
  app.quit()
} else {
  // 当第二个实例尝试启动时，聚焦到第一个实例的窗口
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    console.log('检测到第二个实例启动，聚焦到主窗口')
    // Windows / Linux：应用已运行时双击文件，文件路径在第二个实例的命令行里
    extractFilesFromArgv(commandLine).forEach((filePath) => externalFileService.open(filePath))
    showMainWindow()
  })

  // Electron初始化完成，创建窗口
  app.whenReady().then(async () => {
    // 初始化文件日志（仅生产环境）
    if (!isDev) setupFileLogging()

    // 注册 app:// 协议处理器
    protocol.handle('app', async (request) => {
      try {
        const url = request.url
        // app://images/abc.png -> images/abc.png
        // app://audio/abc.m4a -> audio/abc.m4a
        // app://wallpaper/current.jpg?t=123 -> wallpaper/current.jpg
        // app://plugin/<pluginId>/<relPath> -> 插件目录下的资源
        let relativePath = url.replace('app://', '')
        // 去除查询参数
        const qIdx = relativePath.indexOf('?')
        if (qIdx !== -1) relativePath = relativePath.slice(0, qIdx)

        // 安全校验：禁止路径遍历
        const normalized = path.normalize(relativePath)
        if (normalized.startsWith('..') || path.isAbsolute(normalized)) {
          return new Response('Forbidden', { status: 403 })
        }

        // 组件运行时资源：app://widget-runtime/<sdk.js|base.css|lib/x.js>
        // Windows 上 path.normalize 会把 / 换成 \，先统一成 / 再匹配路由
        const posixPath = normalized.split(path.sep).join('/')
        if (posixPath.startsWith('widget-runtime/')) {
          const asset = widgetRuntime.readRuntimeAsset(posixPath.slice('widget-runtime/'.length))
          if (!asset) return new Response('Not found', { status: 404 })
          return new Response(asset.body, {
            headers: { 'Content-Type': asset.type, 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' }
          })
        }

        // 组件文档：app://widget/<widgetId>/index.html?size=&theme=...
        if (normalized.startsWith('widget/') || normalized.startsWith('widget' + path.sep)) {
          const widgetId = decodeURIComponent(normalized.slice('widget/'.length).split(/[\\/]/)[0] || '')
          const code = services.widgetService?.getCodeForRuntime(widgetId)
          if (!code) return new Response('Widget not found', { status: 404 })
          const searchParams = new URL(url).searchParams
          const html = widgetRuntime.buildWidgetDocument(code, searchParams)
          return new Response(html, {
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Security-Policy': widgetRuntime.WIDGET_CSP,
              'Cache-Control': 'no-store'
            }
          })
        }


        // 插件资源分支：app://plugin/<pluginId>/<relPath>
        if (normalized.startsWith('plugin/') || normalized.startsWith('plugin' + path.sep)) {
          const rest = normalized.slice('plugin/'.length).split(/[\\/]/)
          const pluginId = rest.shift()
          const subPath = rest.join('/')
          if (!pluginId || !subPath) {
            return new Response('Bad Request', { status: 400 })
          }
          if (!pluginManager) {
            return new Response('Plugin manager not ready', { status: 503 })
          }
          const snapshot = pluginManager.getPluginStateSnapshot(pluginId)
          if (!snapshot || !snapshot.enabled) {
            return new Response('Plugin disabled', { status: 404 })
          }
          const pluginPath = pluginManager.getPluginPath(pluginId)
          if (!pluginPath) {
            return new Response('Plugin not found', { status: 404 })
          }
          const fullPluginPath = path.resolve(pluginPath)
          const resolved = path.resolve(path.join(fullPluginPath, subPath))
          if (!resolved.startsWith(fullPluginPath + path.sep) && resolved !== fullPluginPath) {
            return new Response('Forbidden', { status: 403 })
          }
          if (!fs.existsSync(resolved)) {
            return new Response('File not found', { status: 404 })
          }
          const ext = path.extname(resolved).toLowerCase()
          const pluginMime = {
            '.js': 'text/javascript; charset=utf-8',
            '.mjs': 'text/javascript; charset=utf-8',
            '.jsx': 'text/javascript; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.svg': 'image/svg+xml',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.html': 'text/html; charset=utf-8',
            '.txt': 'text/plain; charset=utf-8'
          }[ext] || 'application/octet-stream'
          // 异步读取：协议请求跑在主进程，同步读文件会卡住所有 IPC 和窗口响应
          const data = await fs.promises.readFile(resolved)
          const headers = {
            'Content-Type': pluginMime,
            'Cache-Control': 'no-cache'
          }
          const origin = request?.headers?.get?.('origin') || ''
          if (isDev && (origin === 'http://localhost:5174' || origin === 'http://127.0.0.1:5174')) {
            headers['Access-Control-Allow-Origin'] = origin
            headers['Vary'] = 'Origin'
          }
          return new Response(data, { headers })
        }

        // 获取完整路径
        // 音频文件存储在 userData/audio/，壁纸在 userData/wallpaper/，图片在 userData/images/
        let fullPath
        if (relativePath.startsWith('audio/')) {
          fullPath = path.join(app.getPath('userData'), relativePath)
        } else if (relativePath.startsWith('wallpaper/')) {
          fullPath = path.join(app.getPath('userData'), relativePath)
        } else {
          fullPath = services.imageService.getImagePath(relativePath)
        }

        // 检查文件是否存在
        if (!fs.existsSync(fullPath)) {
          console.error('[Protocol] 文件不存在:', fullPath)
          return new Response('File not found', { status: 404 })
        }

        // 确定 MIME 类型
        const ext = path.extname(fullPath).toLowerCase()
        const mimeTypes = {
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.png': 'image/png',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
          // 音频格式
          '.m4a': 'audio/mp4',
          '.mp3': 'audio/mpeg',
          '.ogg': 'audio/ogg',
          '.wav': 'audio/wav',
          '.aac': 'audio/aac',
          '.opus': 'audio/ogg; codecs=opus',
          '.flac': 'audio/flac',
          '.webm': 'audio/webm'
        }
        const mimeType = mimeTypes[ext] || 'application/octet-stream'

        // 开发环境下，渲染层来自 Vite dev server（http://localhost:5174），
        // fetch(app://images/...) 会走 CORS；这里仅对 dev origin 放行。
        const origin = request?.headers?.get?.('origin') || ''
        const allowDevOrigin =
          isDev && (origin === 'http://localhost:5174' || origin === 'http://127.0.0.1:5174')

        // 音频文件：用 net.fetch 代理本地文件，自动处理 Range/Content-Length/streaming
        if (mimeType.startsWith('audio/')) {
          const fileUrl = 'file://' + fullPath.replace(/\\/g, '/')
          return net.fetch(fileUrl, { headers: request.headers })
        }

        // 异步读取：协议请求跑在主进程，同步读大图会卡住所有 IPC 和窗口响应
        const data = await fs.promises.readFile(fullPath)

        const isWallpaper = relativePath.startsWith('wallpaper/')
        const headers = {
          'Content-Type': mimeType,
          'Accept-Ranges': 'bytes',
          'Cache-Control': isWallpaper ? 'no-cache' : 'public, max-age=31536000'
        }

        if (allowDevOrigin) {
          headers['Access-Control-Allow-Origin'] = origin
          headers['Vary'] = 'Origin'
        }

        return new Response(data, {
          headers
        })
      } catch (error) {
        console.error('[Protocol] 处理请求失败:', error)
        return new Response('Internal Server Error', { status: 500 })
      }
    })

    await initializeServices()
    // 数据库迁移已在 DatabaseManager.initialize() 中自动执行

    // 加载并应用代理配置
    try {
      const proxyConfig = services.proxyService.getConfig();
      services.proxyService.applyConfig(proxyConfig);
    } catch (error) {
      console.error('[启动] 加载代理配置失败:', error)
    }

    ipcMain.handle('window:take-restore-state', () => windowReleaser.takeSnapshot())
    createWindow()
    if (services.retrieval) retrievalStartTimer = setTimeout(() => services.retrieval.start(), 3000)
    createTray()
    // 桌面卡片点击：把主窗口拿到前面并打开对应页面（{ view, filterBy?, pluginStore? }）
    ipcMain.handle('app:open-view', (_event, target) => {
      const send = target && typeof target === 'object' ? (win) => win.webContents.send('app:open-view', target) : undefined
      return showMainWindow(send) ? { success: true } : { success: false, error: tr('主窗口不可用') }
    })
    // 恢复固定在桌面的组件（不阻塞启动）
    services.desktopWidgets?.restoreAll().catch((error) => console.warn('[DesktopWidgets] 恢复失败', error?.message))
    installAppMenu({ showMainWindow, isDev })

    // Windows / Linux 冷启动时双击文件，路径在 argv 里
    extractFilesFromArgv(process.argv).forEach((filePath) => externalFileService.open(filePath))

    // 设置 MCP 相关 IPC 处理器（在窗口创建后）
    setupMCPHandlers(services.mcpDownloader, () => mainWindow)

    // 监听系统主题变化
    nativeTheme.on('updated', () => {
      console.log('[Main] 系统主题变化，当前主题:', nativeTheme.shouldUseDarkColors ? 'dark' : 'light')

      // 通知所有窗口主题变化
      BrowserWindow.getAllWindows().forEach(win => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('system-theme-changed', {
            shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
            themeSource: nativeTheme.themeSource
          })
        }
      })
    })

    // 初始化开机自启状态
    try {
      const loginItemSettings = app.getLoginItemSettings()
      const savedAutoLaunch = await services.settingsService.getSetting('autoLaunch')

      // 如果系统状态与保存的设置不一致，以系统状态为准
      if (savedAutoLaunch.success && savedAutoLaunch.data !== loginItemSettings.openAtLogin) {
        await services.settingsService.setSetting('autoLaunch', loginItemSettings.openAtLogin, 'boolean', '开机自启')
        console.log('同步开机自启状态:', loginItemSettings.openAtLogin)
      }
    } catch (error) {
      console.error('初始化开机自启状态失败:', error)
    }

    // 设置快捷键服务的主窗口和窗口管理器引用
    if (shortcutService) {
      shortcutService.setMainWindow({ get: () => mainWindow, show: showMainWindow })
      shortcutService.setWindowManager(windowManager)

      // 加载并注册快捷键
      try {
        const { DEFAULT_SHORTCUTS } = require('./utils/shortcutUtils')
        const shortcutsResult = await services.settingsService.getSetting('shortcuts')
        let shortcuts = shortcutsResult.success ? shortcutsResult.data : null

        // 检查配置数据是否有效
        const isValidConfig = shortcuts &&
          typeof shortcuts === 'object' &&
          !Array.isArray(shortcuts) &&
          Object.keys(shortcuts).some(key => key.includes('.')) && // 检查是否有正确的快捷键ID格式
          Object.values(shortcuts as Record<string, { type?: string; currentKey?: string }>).some(config => config && config.type && config.currentKey)

        let registrationStats

        if (isValidConfig) {
          console.log('使用已保存的快捷键配置')
          registrationStats = await shortcutService.registerAllShortcuts(shortcuts)
        } else {
          console.log('快捷键配置无效或不存在，重置为默认配置')
          // 强制重置为默认配置
          await services.settingsService.setSetting('shortcuts', DEFAULT_SHORTCUTS)
          registrationStats = await shortcutService.registerAllShortcuts(DEFAULT_SHORTCUTS)
        }

        // 输出注册统计信息
        if (registrationStats) {
          console.log('快捷键注册统计:', {
            总数: registrationStats.total,
            成功: registrationStats.registered,
            跳过: registrationStats.skipped,
            失败: registrationStats.failed
          })

          if (registrationStats.failed > 0) {
            console.warn('部分快捷键注册失败，可能被其他应用占用')
          }
        }
      } catch (error) {
        console.error('初始化快捷键失败:', error)
        // 使用默认快捷键配置
        try {
          const { DEFAULT_SHORTCUTS } = require('./utils/shortcutUtils')
          await services.settingsService.setSetting('shortcuts', DEFAULT_SHORTCUTS)
          const fallbackStats = await shortcutService.registerAllShortcuts(DEFAULT_SHORTCUTS)
          console.log('使用默认快捷键配置，注册统计:', fallbackStats)
        } catch (fallbackError) {
          console.error('使用默认快捷键配置也失败:', fallbackError)
        }
      }
    }
  })
}

// 当所有窗口关闭时的处理
app.on('window-all-closed', () => {
  // 检查主窗口是否还存在（可能只是隐藏到托盘）
  if ((mainWindow && !mainWindow.isDestroyed()) || windowReleaser.released) {
    // 主窗口存在（可能隐藏到托盘，或隐藏久了已释放），继续运行
    console.log('所有窗口已关闭，主窗口在托盘中，应用继续运行')
  } else {
    // 主窗口不存在，说明是独立窗口单独运行后关闭，退出应用
    console.log('所有窗口已关闭且主窗口不存在，退出应用')
    app.quit()
  }
})

// before-quit 由文件末尾统一处理（含 tray 清理、窗口保存、DB 关闭）

app.on('activate', () => {
  // macOS 点击 Dock 图标时恢复已隐藏的主窗口；窗口确实不存在才重建。
  if (!showMainWindow() && BrowserWindow.getAllWindows().length === 0) createWindow()
})

// 在这个文件中，你可以包含应用的其他主进程代码
// 你也可以将它们放在单独的文件中并在这里引入

// ============= IPC 处理程序 =============

import ipcValidatorModule = require('./utils/ipcValidator')
const { validateRelativePath } = ipcValidatorModule
import aiHandlersModule = require('./ipc/aiHandlers')
const { registerAIHandlers } = aiHandlersModule
import ConversationSessions = require('./services/aichat/sessions/ConversationSessions')
import mem0HandlersModule = require('./ipc/mem0Handlers')
const { registerMem0Handlers } = mem0HandlersModule
import retrievalHandlersModule = require('./ipc/retrievalHandlers')
const { registerRetrievalHandlers } = retrievalHandlersModule
import pluginStoreHandlersModule = require('./ipc/pluginStoreHandlers')
const { registerPluginStoreHandlers } = pluginStoreHandlersModule
import systemMiscHandlersModule = require('./ipc/systemMiscHandlers')
const { registerSystemMiscHandlers } = systemMiscHandlersModule
import systemHandlersModule = require('./ipc/systemHandlers')
const { registerSystemHandlers } = systemHandlersModule
import shortcutHandlersModule = require('./ipc/shortcutHandlers')
const { registerShortcutHandlers } = shortcutHandlersModule
import attachmentsHandlersModule = require('./ipc/attachmentsHandlers')
const { registerAttachmentsHandlers } = attachmentsHandlersModule
import mediaHandlersModule = require('./ipc/mediaHandlers')
const { registerMediaHandlers } = mediaHandlersModule
import whiteboardHandlersModule = require('./ipc/whiteboardHandlers')
const { registerWhiteboardHandlers } = whiteboardHandlersModule
import noteHandlersModule = require('./ipc/noteHandlers')
const { registerNoteHandlers } = noteHandlersModule
import exportHandlersModule = require('./ipc/exportHandlers')
const { registerExportHandlers } = exportHandlersModule
import conversationHandlersModule = require('./ipc/conversationHandlers')
const { registerConversationHandlers } = conversationHandlersModule
import settingHandlersModule = require('./ipc/settingHandlers')
const { registerSettingHandlers } = settingHandlersModule
import dataIOHandlersModule = require('./ipc/dataIOHandlers')
const { registerDataIOHandlers } = dataIOHandlersModule
import tagHandlersModule = require('./ipc/tagHandlers')
const { registerTagHandlers } = tagHandlersModule
import sttHandlersModule = require('./ipc/sttHandlers')
const { registerSttHandlers } = sttHandlersModule
import widgetHandlersModule = require('./ipc/widgetHandlers')
const { registerWidgetHandlers } = widgetHandlersModule
import clipperHandlersModule = require('./ipc/clipperHandlers')
const { registerClipperHandlers } = clipperHandlersModule

// 插件商店相关
const ensurePluginManager = () => {
  if (!pluginManager) {
    throw new Error(tr('插件管理器尚未初始化'))
  }
  return pluginManager
}

registerPluginStoreHandlers(ensurePluginManager, validateRelativePath)

// ==================== 云同步相关 IPC ====================
// 注意：这些旧的处理器已被删除，新的处理器在 SyncIPCHandler 中统一管理

// 数据库 / 日志 / 设置自启 / 代理 / 备份 / 网络
registerSystemMiscHandlers(services, getLogger)

// 笔记 / 设置 IPC
registerNoteHandlers(services)
registerExportHandlers()
registerConversationHandlers(services)
registerSettingHandlers(services)

// 开机自启 / 代理 已迁至 systemMiscHandlers

// 数据导入导出 / Obsidian IPC
registerDataIOHandlers(services)

// 本地备份/恢复 已迁至 systemMiscHandlers

// AI 相关 IPC 处理
registerAIHandlers(services)

// STT 相关 IPC
registerSttHandlers(services)
registerWidgetHandlers(() => services.widgetService, () => pluginManager, () => services.desktopWidgets)
registerClipperHandlers({
  getIngress: () => services.ingressService,
  getClipService: () => services.clipService,
  getPluginManager: () => pluginManager,
  getSettingDAO: () => services.clipSettingDAO
})

// 「连接手机」：同步不会带过去的设置（同步账号 / AI / 语音转文字）做成二维码，手机版扫码后确认即可填好
const connectPhoneParts = async () => {
  const sync = require('./services/sync/V3SyncService').getInstance().getConnectionSecrets()
  const unwrap = (result) => (result?.success === false ? null : (result?.data || result || null))
  const ai = unwrap(await services.aiService?.getConfig?.())
  const stt = unwrap(await services.sttService?.getConfig?.())
  return { sync, ai, stt }
}
// 每一项能不能带：界面据此显示勾选框是否可用、不可用的原因
ipcMain.handle('sync:connect-options', async () => {
  try {
    const { sync, ai, stt } = await connectPhoneParts()
    const { aiUnavailableReason, sttUnavailableReason } = require('./services/sync/connectPayload')
    return { success: true, data: {
      sync: sync ? { available: true, username: sync.username, baseUrl: sync.baseUrl } : { available: false, reason: tr('还没登录同步账号') },
      ai: aiUnavailableReason(ai) ? { available: false, reason: aiUnavailableReason(ai) } : { available: true, label: [({ openai: 'OpenAI', deepseek: 'DeepSeek', qwen: tr('通义千问'), custom: tr('自定义接口') })[ai.provider] || ai.provider, ai.model].filter(Boolean).join(' · ') },
      stt: sttUnavailableReason(stt) ? { available: false, reason: sttUnavailableReason(stt) } : { available: true, label: tr('火山引擎') },
    } }
  } catch (error) {
    return { success: false, error: error?.message || String(error) }
  }
})
ipcMain.handle('sync:connect-qr', async (_event, options: Record<string, any> = {}) => {
  try {
    const parts = await connectPhoneParts()
    const { buildConnectLink } = require('./services/sync/connectPayload')
    const result = buildConnectLink({
      sync: options.sync !== false ? parts.sync : null,
      ai: options.ai ? parts.ai : null,
      stt: options.stt ? parts.stt : null,
    }, (url) => services.aiService?.normalizeApiUrl?.(url) || url)
    if (!result.link) return { success: true, data: { qr: null, included: [], skipped: result.skipped } }
    const qr = await require('qrcode').toDataURL(result.link, { errorCorrectionLevel: 'M', margin: 1, width: 440 })
    return { success: true, data: { qr, included: result.included, skipped: result.skipped } }
  } catch (error) {
    return { success: false, error: error?.message || String(error) }
  }
})
// 手机版下载二维码（不含任何个人信息）
ipcMain.handle('sync:phone-download-qr', async () => {
  try {
    const { PHONE_DOWNLOAD_URL } = require('./services/sync/connectPayload')
    const qr = await require('qrcode').toDataURL(PHONE_DOWNLOAD_URL, { errorCorrectionLevel: 'M', margin: 1, width: 360 })
    return { success: true, data: { qr, url: PHONE_DOWNLOAD_URL } }
  } catch (error) {
    return { success: false, error: error?.message || String(error) }
  }
})

// Mem0 记忆管理相关 IPC 处理
registerMem0Handlers(services)
registerRetrievalHandlers(services)

// 窗口管理 / 开发者工具 / 网络状态 已迁至 windowHandlers + systemMiscHandlers
// 注意：registerWindowHandlers 在 app.whenReady 中 windowManager 创建后调用

// 应用更新检查 / 系统相关 IPC 已迁至 ipc/systemHandlers.js
registerSystemHandlers({ isDev })

// 标签相关 IPC
registerTagHandlers(services)

// 快捷键 / 图片 / 音频 / 附件 / 画布 已迁至独立 ipc 模块
registerShortcutHandlers(() => services.shortcutService)
registerMediaHandlers(services)
registerAttachmentsHandlers(services)
registerWhiteboardHandlers()
registerExternalFileHandlers({ externalFileService, showMainWindow })

// 应用退出时清理资源
let isQuittingApp = false;
let quitReady = false;
app.on('before-quit', async (event) => {
  app.isQuiting = true;
  // 退出时关闭的桌面组件下次还要恢复，不能当作用户移除
  services.desktopWidgets?.markQuitting();
  if (!quitReady) event.preventDefault();
  if (isQuittingApp) return;

  if (!isQuittingApp) {
    event.preventDefault();
    isQuittingApp = true;

    try {
      console.log('[App] 开始应用退出流程...');

      // 先完成保存屏障；失败时不销毁窗口，也不提前停掉后台服务。
      await saveAllWindows(BrowserWindow.getAllWindows());
      if (tray) { tray.destroy(); tray = null; }
      services.ingressService?.stop();
      services.migrationService?.stopAutoMigration();

      // 3. 强制销毁所有窗口（使用 destroy 而不是 close，避免 close 事件的 preventDefault 阻止关闭）
      const remainingWindows = BrowserWindow.getAllWindows();
      for (const window of remainingWindows) {
        if (!window.isDestroyed()) {
          console.log('[App] 强制销毁窗口');
          window.destroy();
        }
      }

      clearTimeout(retrievalStartTimer);
      services.retrieval?.stop();

      // 4. 关闭数据库连接
      const dbManager = DatabaseManager.getInstance();
      await dbManager.close();
      console.log('[App] 应用资源清理完成');

      // 5. 真正退出应用
      quitReady = true;
      app.quit();
    } catch (error) {
      console.error('[App] 应用退出清理失败:', error);
      isQuittingApp = false;
      app.isQuiting = false;
      require('electron').dialog.showErrorBox(tr('尚未退出 Flota'), tr('保存没有完成，请重试。\n{0}', error.message));
    }
  }
});
