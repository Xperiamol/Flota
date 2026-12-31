// 在服务器上启动电脑版的后台，交给 server/src 的 HTTP 层调用
import Module from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { hasSafeArguments, isAllowed } from './channels.ts'
import { pack, unpack } from './codec.ts'
import { createElectron } from './electron.ts'

export function startDesktop({ dataDir, root }: { dataDir: string; root: string }) {
  fs.mkdirSync(dataDir, { recursive: true })
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const host = createElectron({ dataDir, version, root })
  const load = (Module as any)._load
  ;(Module as any)._load = function (request: string, ...rest: unknown[]) {
    if (request === 'electron') return host.electron
    // 欢迎笔记由电脑版创建；这里再建一份，同步后就重复了
    if (request.endsWith('/welcomeNotes')) return { createWelcomeNotes: async () => false }
    return load.call(this, request, ...rest)
  }
  Object.defineProperty(process, 'resourcesPath', { value: root, configurable: true })
  const require = Module.createRequire(path.join(root, 'package.json'))
  require('./electron/main.js')

  const ready = (async () => { while (!host.handlers.has('app:open-view')) await new Promise((done) => setTimeout(done, 50)) })()

  // 完整版自己的数据库和同步目录之间也走同步：电脑、手机、轻量版看到的是同一份
  let sync: any = null
  let timer: NodeJS.Timeout | undefined
  const syncSoon = (delay = 3000) => {
    if (!sync) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (sync.isSyncing) return syncSoon()
      sync.sync().catch((error: Error) => console.error('[Sync]', error.message))
    }, delay)
    timer.unref()
  }
  host.events.on('send', (channel: string) => { if (!sync?.isSyncing && /^(?:note:|todo:changed|ai:notes-changed|setting:changed)/.test(channel)) syncSoon() })

  return {
    async connectSync({ baseUrl, username, password, rootPath }: Record<string, string>) {
      await ready
      const service = require('./electron/services/sync/V3SyncService').getInstance()
      await service.saveConnectionConfig({ baseUrl, username, password, rootPath, autoSync: true })
      await service.enable()
      sync = service
      syncSoon(0)
    },
    /** 别的设备刚往同步目录写了东西 */
    changed() { if (!sync?.isSyncing) syncSoon(1000) },
    async invoke(channel: string, args: unknown[]) {
      const values = unpack(args) as unknown[]
      if (!hasSafeArguments(channel, values)) throw Object.assign(new Error('参数不合法'), { status: 400 })
      const handler = isAllowed(channel) ? host.handlers.get(channel) : undefined
      if (handler) return pack(await handler(host.sender(), ...values))
      if (isAllowed(channel) && host.electron.ipcMain.emit(channel, host.sender(), ...values)) return null
      throw Object.assign(new Error(`网页版没有这个功能：${channel}`), { status: 403 })
    },
    subscribe(listener: (message: string) => void) {
      const send = (channel: string, args: unknown[]) => listener(JSON.stringify([channel, pack(args)]))
      host.events.on('send', send)
      return () => { host.events.off('send', send) }
    },
    /** app:// 资源：图片、录音、壁纸 */
    async asset(address: string, headers: Record<string, string>) {
      const handler = host.protocols.get('app')
      return handler ? handler({ url: `app://${address}`, headers: new Headers(headers) } as Request) : new Response('Starting', { status: 503 })
    },
  }
}
