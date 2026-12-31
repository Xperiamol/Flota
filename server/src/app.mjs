import { createServer } from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { gzipSync } from 'node:zlib'
import { Auth } from './auth.mjs'
import { Dav } from './dav.mjs'
import { Files, HttpError, etagOf, parseRange, resolveInside, stat } from './files.mjs'
import { Notebook } from './notebook.mjs'

const JSON_LIMIT = 20 * 1024 * 1024
const IMAGE_LIMIT = 30 * 1024 * 1024
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.avif': 'image/avif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.webm': 'audio/webm',
}
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.webmanifest', '.json', '.svg'])
// 笔记里的文件可能来自任何地方：只有图片和录音直接打开，其余一律下载
const INLINE = /^(?:image\/(?!svg)|audio\/)/
const NOTE_FILES = /^\/files\/((?:images|audio|attachments)\/.+)$/

const PAGE_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
}

async function loadServerFile(dataDir) {
  const file = path.join(dataDir, 'server.json')
  try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const created = { secret: Auth.newSecret(), deviceId: `web-${Auth.newSecret().slice(0, 12)}` }
  await fs.writeFile(file, JSON.stringify(created), { mode: 0o600 })
  return created
}

async function readJson(req, limit = JSON_LIMIT) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, 'Too large')
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch { /* 下面统一报错 */ }
  throw new HttpError(400, 'Bad JSON')
}

export async function createApp(config, { webDir, desktop, desktopDir, log = console } = {}) {
  await fs.mkdir(config.dataDir, { recursive: true })
  const files = new Files(config.dataDir)
  await files.open()
  const { secret, deviceId } = await loadServerFile(config.dataDir)
  const auth = new Auth({ ...config, secret })
  const notebook = new Notebook({ files, folder: config.folder, deviceId })
  const dav = new Dav({ files, maxUploadBytes: config.maxUploadBytes })
  const staticCache = new Map()

  const addressOf = (req) => {
    // 反向代理会把真实来源追加在最后；前面的内容访问者可以随便写
    const forwarded = config.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()
    return forwarded || req.socket.remoteAddress || ''
  }
  const isSecure = req => config.trustProxy && req.headers['x-forwarded-proto'] === 'https'

  function send(req, res, value, status = 200) {
    let body = Buffer.from(JSON.stringify(value))
    const etag = `"${createHash('sha1').update(body).digest('base64url')}"`
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ETag: etag }
    if (status === 200 && req.method === 'GET' && req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers).end()
      return
    }
    if (body.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      body = gzipSync(body)
      headers['Content-Encoding'] = 'gzip'
    }
    res.writeHead(status, { ...headers, Vary: 'Accept-Encoding', 'Content-Length': body.length }).end(body)
  }

  async function serveNoteFile(req, res, relative) {
    const file = resolveInside(notebook.root, relative)
    const info = await stat(file)
    if (!info || info.isDirectory()) throw new HttpError(404, 'Not found')
    const size = Number(info.size)
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream'
    const inline = INLINE.test(type)
    const etag = etagOf(info)
    const headers = {
      'Content-Type': inline ? type : 'application/octet-stream',
      'Content-Disposition': inline ? 'inline' : `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=604800',
      'Accept-Ranges': 'bytes',
      ETag: etag,
    }
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers).end()
      return
    }
    const range = parseRange(req.headers.range, size)
    if (range === 'invalid') {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
      return
    }
    if (range) res.writeHead(206, { ...headers, 'Content-Range': `bytes ${range.start}-${range.end}/${size}`, 'Content-Length': range.end - range.start + 1 })
    else res.writeHead(200, { ...headers, 'Content-Length': size })
    if (req.method === 'HEAD') res.end()
    else await pipeline(files.read(file, range || {}), res)
  }

  /** 网页本身：打包时就固定下来的几个文件，压缩后留在内存里 */
  async function servePage(req, res, pathname, dir = webDir, pageHeaders = PAGE_HEADERS) {
    if (!dir) throw new HttpError(404, 'Web app is not built')
    let file = resolveInside(dir, pathname)
    let info = await stat(file)
    if (!info || info.isDirectory()) {
      if (path.extname(pathname)) throw new HttpError(404, 'Not found')
      file = path.join(dir, 'index.html')
      info = await stat(file)
      if (!info) throw new HttpError(404, 'Web app is not built')
    }
    const extension = path.extname(file)
    let entry = staticCache.get(file)
    if (entry?.etag !== etagOf(info)) {
      const body = await fs.readFile(file)
      entry = { etag: etagOf(info), body, zipped: COMPRESSIBLE.has(extension) ? gzipSync(body, { level: 9 }) : null }
      staticCache.set(file, entry)
    }
    const hashed = pathname.startsWith('/assets/')
    const headers = {
      ...pageHeaders,
      'Content-Type': TYPES[extension] || 'application/octet-stream',
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      Vary: 'Accept-Encoding',
      ETag: entry.etag,
    }
    if (req.headers['if-none-match'] === entry.etag) {
      res.writeHead(304, headers).end()
      return
    }
    const zipped = entry.zipped && /\bgzip\b/.test(req.headers['accept-encoding'] || '')
    const body = zipped ? entry.zipped : entry.body
    if (zipped) headers['Content-Encoding'] = 'gzip'
    res.writeHead(200, { ...headers, 'Content-Length': body.length })
    res.end(req.method === 'HEAD' ? undefined : body)
  }

  async function login(req, res) {
    const address = addressOf(req)
    if (auth.limiter.blocked(address)) throw new HttpError(429, '输错次数太多，请 15 分钟后再试')
    const { password } = await readJson(req, 4096)
    if (!auth.checkPassword(password)) {
      auth.limiter.fail(address)
      throw new HttpError(401, '密码不对')
    }
    auth.limiter.succeed(address)
    res.setHeader('Set-Cookie', auth.cookie(auth.issue(), isSecure(req)))
    send(req, res, { ok: true })
  }

  async function api(req, res, url) {
    const route = `${req.method} ${url.pathname}`
    // 跨站页面发不出这个头，配合 SameSite 防止别的网站借登录状态写数据
    if (req.method !== 'GET' && req.headers['x-flota'] !== '1') throw new HttpError(403, 'Forbidden')
    if (route === 'POST /api/login') return login(req, res)
    const left = auth.remaining(auth.readCookie(req.headers.cookie))
    if (!left) throw new HttpError(401, '请先登录')
    // 常用的设备不会突然掉线：过了一半就续期
    if (left < config.sessionDays * 12 * 3600 * 1000) res.setHeader('Set-Cookie', auth.cookie(auth.issue(), isSecure(req)))

    if (route === 'POST /api/logout') {
      res.setHeader('Set-Cookie', auth.cookie('', isSecure(req)))
      return send(req, res, { ok: true })
    }
    if (route === 'GET /api/state') return send(req, res, { ...await notebook.state(), dav: { user: config.user, folder: `/${config.folder}/` }, full: !!desktop })
    if (route === 'GET /api/search') return send(req, res, { ids: await notebook.search(url.searchParams.get('q') || '') })
    if (route === 'POST /api/images') {
      const temp = await files.receive(req, IMAGE_LIMIT)
      try { return send(req, res, { path: await notebook.saveImage(temp, req.headers['content-type']) }) }
      finally { await fs.rm(temp, { force: true }) }
    }
    if (desktop && route === 'POST /api/app/invoke') {
      const { channel, args } = await readJson(req, IMAGE_LIMIT * 2)
      if (typeof channel !== 'string' || !Array.isArray(args)) throw new HttpError(400, 'Bad request')
      return send(req, res, { value: await desktop.invoke(channel, args) })
    }
    if (desktop && route === 'GET /api/app/events') return streamEvents(req, res, url.searchParams.get('tz'))
    const item = /^\/api\/(notes|todos)\/([^/]+)$/.exec(url.pathname)
    if (item?.[1] === 'notes' && req.method === 'GET') return send(req, res, await notebook.note(item[2]))
    if (item && req.method === 'PUT') {
      const patch = await readJson(req)
      const saved = await (item[1] === 'notes' ? notebook.saveNote(item[2], patch) : notebook.saveTodo(item[2], patch))
      desktop?.changed()
      return send(req, res, saved)
    }
    throw new HttpError(404, 'Not found')
  }

  /** 后台的变化推给打开着的网页 */
  function streamEvents(req, res, zone) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' })
    res.write(':ok\n\n')
    const stop = desktop.subscribe(message => res.write(`data: ${message}\n\n`), zone)
    const beat = setInterval(() => res.write(':\n\n'), 25000)
    res.on('close', () => { clearInterval(beat); stop() })
  }

  /** 完整版里的图片和录音 */
  async function serveAsset(req, res, address) {
    // 解码之后再看：%2f 和 .. 拼起来能跳到数据库所在的目录
    if (!/^(?:images|audio|wallpaper|attachments)\//.test(address) || address.split(/[\\/]/).includes('..')) throw new HttpError(404, 'Not found')
    const response = await desktop.asset(address, req.headers.range ? { range: req.headers.range } : {})
    const type = response.headers.get('content-type') || 'application/octet-stream'
    res.writeHead(response.status, {
      ...Object.fromEntries(response.headers), 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", ...(INLINE.test(type) ? {} : { 'Content-Disposition': 'attachment' }),
    })
    res.end(Buffer.from(await response.arrayBuffer()))
  }

  async function handleDav(req, res, url) {
    const address = addressOf(req)
    if (auth.limiter.blocked(address)) throw new HttpError(429, 'Too many attempts')
    if (!auth.checkBasic(req.headers.authorization)) {
      // 没带密码的第一次探测不算输错
      if (req.headers.authorization) auth.limiter.fail(address)
      res.setHeader('WWW-Authenticate', 'Basic realm="Flota", charset="UTF-8"')
      throw new HttpError(401, 'Unauthorized')
    }
    auth.limiter.succeed(address)
    await dav.handle(req, res, url.pathname.slice('/dav'.length), `${address} ${req.headers['user-agent'] || ''}`)
    if (req.method !== 'GET' && req.method !== 'PROPFIND') desktop?.changed()
  }

  async function route(req, res) {
    if (!URL.canParse(req.url, 'http://local')) throw new HttpError(400, 'Bad URL')
    const url = new URL(req.url, 'http://local')
    if (url.pathname === '/healthz') return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok')
    if (url.pathname === '/dav' || url.pathname.startsWith('/dav/')) return handleDav(req, res, url)
    if (url.pathname.startsWith('/api/')) return api(req, res, url)
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed')
    const noteFile = NOTE_FILES.exec(url.pathname)
    if (noteFile) {
      if (!auth.remaining(auth.readCookie(req.headers.cookie))) throw new HttpError(401, 'Unauthorized')
      return serveNoteFile(req, res, noteFile[1])
    }
    if (desktop && (url.pathname.startsWith('/full/') || url.pathname.startsWith('/app/'))) {
      if (!auth.remaining(auth.readCookie(req.headers.cookie))) {
        if (url.pathname === '/full/') return void res.writeHead(302, { Location: '/' }).end()
        throw new HttpError(401, 'Unauthorized')
      }
      if (url.pathname.startsWith('/app/')) return serveAsset(req, res, decodeURIComponent(url.pathname.slice('/app/'.length)))
      return servePage(req, res, url.pathname.slice('/full'.length), desktopDir)
    }
    return servePage(req, res, url.pathname)
  }

  const server = createServer((req, res) => {
    route(req, res).catch((error) => {
      const status = error.status || (error.code === 'ENOSPC' ? 507 : 500)
      if (status >= 500) log.error(`${req.method} ${req.url.split('?')[0]}`, error)
      if (res.headersSent) return void res.destroy()
      // 没读完的正文不再接收，否则连接会一直占着
      if (!req.complete) res.setHeader('Connection', 'close')
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
        .end(JSON.stringify({ message: status === 500 && !error.status ? '服务器出错了' : error.message }))
    })
  })
  // 默认 5 分钟收不完就断开，慢网络传大录音会一直失败
  server.requestTimeout = 60 * 60 * 1000
  return { server, notebook, auth, files }
}
