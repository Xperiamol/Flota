// 让电脑版主进程的代码在服务器上原样运行：提供它用到的那部分 Electron 接口。
// 窗口只有一个“网页”，发给它的消息转给所有打开的浏览器；桌面专有的能力一律什么也不做。
import { EventEmitter } from 'node:events'
import path from 'node:path'

export interface HostOptions { dataDir: string; version: string; root: string }

export function createElectron({ dataDir, version, root }: HostOptions) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const protocols = new Map<string, (request: Request) => Promise<Response>>()
  const events = new EventEmitter().setMaxListeners(0)
  const windows: BrowserWindow[] = []

  /** 没有实现的方法都可以安全调用，返回 undefined */
  const inert = <T extends object>(target: T): T => new Proxy(target, {
    get: (object, key) => {
      if (key in object || typeof key === 'symbol' || key === 'then') return Reflect.get(object, key)
      return () => undefined
    },
  })

  class BrowserWindow extends EventEmitter {
    static getAllWindows = () => windows.slice(0, 1)
    static getFocusedWindow = () => null
    static fromWebContents = () => windows[0] ?? null
    id = windows.length + 1
    webContents = inert(Object.assign(new EventEmitter(), {
      id: this.id,
      send: (channel: string, ...args: unknown[]) => { if (windows[0] === proxy(this)) events.emit('send', channel, args) },
      executeJavaScript: async () => null,
      isDestroyed: () => false,
      isLoading: () => false,
    }))

    constructor() {
      super()
      const self = inert(this)
      proxies.set(this, self)
      windows.push(self)
      return self
    }

    isDestroyed() { return false }
    isMinimized() { return false }
    isMaximized() { return false }
    isVisible() { return true }
    isFocused() { return true }
    getBounds() { return { x: 0, y: 0, width: 1280, height: 800 } }
    getPosition() { return [0, 0] }
    getSize() { return [1280, 800] }
    async loadURL() {}
    async loadFile() {}
  }
  const proxies = new WeakMap<object, BrowserWindow>()
  const proxy = (window: object) => proxies.get(window)

  const app = inert(Object.assign(new EventEmitter(), {
    isPackaged: true,
    isQuiting: false,
    getPath: (name: string) => (name === 'userData' ? dataDir : path.join(dataDir, name)),
    getAppPath: () => root,
    getVersion: () => version,
    getName: () => 'Flota',
    getLocale: () => 'zh-CN',
    getPreferredSystemLanguages: () => ['zh-CN'],
    isReady: () => true,
    whenReady: () => Promise.resolve(),
    requestSingleInstanceLock: () => true,
    getLoginItemSettings: () => ({ openAtLogin: false }),
    quit: () => { events.emit('quit') },
  }))
  class Notification extends EventEmitter {
    static isSupported = () => false
    show() {}
  }
  const display = { id: 1, scaleFactor: 1, bounds: { x: 0, y: 0, width: 1280, height: 800 }, workArea: { x: 0, y: 0, width: 1280, height: 800 } }
  const ipcMain = Object.assign(new EventEmitter().setMaxListeners(0), {
    handle: (channel: string, handler: any) => { handlers.set(channel, handler) },
    removeHandler: (channel: string) => { handlers.delete(channel) },
  })
  const image = inert({ isEmpty: () => true, resize: () => image, toPNG: () => Buffer.alloc(0), getSize: () => ({ width: 0, height: 0 }) })

  const electron = {
    app, BrowserWindow, Notification, ipcMain,
    Tray: class { constructor() { return inert(new EventEmitter()) } },
    Menu: { buildFromTemplate: () => inert({}), setApplicationMenu: () => {} },
    nativeImage: { createFromPath: () => image, createEmpty: () => image, createFromBuffer: () => image, createFromDataURL: () => image },
    nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false, themeSource: 'system' }),
    protocol: { registerSchemesAsPrivileged: () => {}, handle: (scheme: string, handler: any) => { protocols.set(scheme, handler) } },
    net: { fetch: (...args: Parameters<typeof fetch>) => fetch(...args), isOnline: () => true },
    session: { defaultSession: inert({ webRequest: inert({}), setProxy: async () => {} }) },
    shell: { openExternal: async () => {}, openPath: async () => '', showItemInFolder: () => {} },
    dialog: {
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      showSaveDialog: async () => ({ canceled: true }),
      showMessageBox: async () => ({ response: 0 }),
      showErrorBox: (title: string, text: string) => console.error(title, text),
    },
    clipboard: inert({ readText: () => '' }),
    screen: Object.assign(new EventEmitter(), {
      getPrimaryDisplay: () => display, getAllDisplays: () => [display], getDisplayMatching: () => display,
      getDisplayNearestPoint: () => display, getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    }),
    globalShortcut: { register: () => true, unregister: () => {}, unregisterAll: () => {}, isRegistered: () => false },
    powerMonitor: new EventEmitter(),
    safeStorage: null,
  }
  return { electron, handlers, protocols, events, sender: () => ({ sender: windows[0]?.webContents }) }
}
