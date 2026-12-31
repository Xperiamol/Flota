import path from 'node:path'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.mjs'
import { loadConfig } from './config.mjs'

let config
try { config = loadConfig() } catch (error) {
  console.error(error.message)
  process.exit(1)
}
const here = path.dirname(fileURLToPath(import.meta.url))
const webDir = path.resolve(here, '../dist')
const desktopDir = path.resolve(here, '../dist-desktop')
// 启动后主进程会关掉 console.log，先留一份给这里用
const say = console.log.bind(console)
// 完整版：没打包，或内存小的服务器设 FLOTA_FULL=0 时，只提供轻量版和同步
const desktop = config.full && existsSync(desktopDir)
  ? (await import('../desktop/host.js')).startDesktop({ dataDir: path.join(config.dataDir, 'desktop'), root: path.resolve(here, '../..') })
  : undefined
const { server } = await createApp(config, { webDir, desktop, desktopDir })
server.listen(config.port, config.host, () => {
  say(`Flota 在线笔记已启动：http://${config.host}:${config.port}`)
  say(`同步地址：<你的域名>/dav　用户名：${config.user}　目录：/${config.folder}/`)
  desktop?.connectSync({ baseUrl: `http://${config.host === '0.0.0.0' ? '127.0.0.1' : config.host}:${config.port}/dav`, username: config.user, password: config.password, rootPath: `/${config.folder}/` })
    .catch(error => console.error('完整版没有连上同步目录', error))
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
