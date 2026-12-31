import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.mjs'
import { loadConfig } from './config.mjs'

let config
try { config = loadConfig() } catch (error) {
  console.error(error.message)
  process.exit(1)
}
const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
const { server } = await createApp(config, { webDir })
server.listen(config.port, config.host, () => {
  console.log(`Flota 在线笔记已启动：http://${config.host}:${config.port}`)
  console.log(`同步地址：<你的域名>/dav　用户名：${config.user}　目录：/${config.folder}/`)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
