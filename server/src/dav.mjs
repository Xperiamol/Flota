import fs from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { HttpError, etagOf, resolveInside, stat } from './files.mjs'

const xml = text => text.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c])
const SEEN_LIMIT = 5000

/** 只实现 Flota 同步用到的 WebDAV：列目录、读、写、删、建目录、改名。 */
export class Dav {
  constructor({ files, prefix = '/dav', maxUploadBytes, onChange = () => {} }) {
    Object.assign(this, { files, prefix, maxUploadBytes, onChange })
    // 客户端 + 路径 → 它最后一次读到的版本
    this.seen = new Map()
  }

  remember(client, file, etag) {
    const key = `${client}\n${file}`
    this.seen.delete(key)
    this.seen.set(key, etag)
    if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.keys().next().value)
  }

  async handle(req, res, urlPath, client) {
    const target = resolveInside(this.files.root, urlPath)
    const method = `do${req.method}`
    if (typeof this[method] !== 'function') {
      res.writeHead(405, { Allow: 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, MKCOL, MOVE' }).end()
      return
    }
    await this[method](req, res, target, client)
  }

  async doOPTIONS(_req, res) {
    res.writeHead(200, { DAV: '1', Allow: 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, MKCOL, MOVE' }).end()
  }

  async doGET(req, res, target, client) {
    const info = await stat(target)
    if (!info) {
      this.remember(client, target, null)
      throw new HttpError(404, 'Not found')
    }
    if (info.isDirectory()) throw new HttpError(405, 'Is a directory')
    // 打开后再取版本号：期间文件被换掉也不会把新版本号配给旧内容
    const handle = await fs.open(target)
    try {
      const opened = await handle.stat({ bigint: true })
      const etag = etagOf(opened)
      this.remember(client, target, etag)
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(opened.size),
        'Last-Modified': opened.mtime.toUTCString(),
        ETag: etag,
      })
      if (req.method === 'HEAD') res.end()
      else await pipeline(handle.createReadStream({ autoClose: false }), res)
    } finally { await handle.close() }
  }

  doHEAD(req, res, target, client) { return this.doGET(req, res, target, client) }

  async checkConditions(req, target) {
    const info = await stat(target)
    const etag = info && !info.isDirectory() ? etagOf(info) : null
    const match = req.headers['if-match']
    const none = req.headers['if-none-match']
    const lists = (header) => header.split(',').map(item => item.trim())
    if (match && !(etag && (match.trim() === '*' || lists(match).includes(etag)))) throw new HttpError(412, 'Changed')
    if (none && info && (none.trim() === '*' || lists(none).includes(etag))) throw new HttpError(412, 'Exists')
    return info
  }

  async doPUT(req, res, target, client) {
    const temp = await this.files.receive(req, this.maxUploadBytes)
    try {
      await this.files.queue.run(async () => {
        const existing = await this.checkConditions(req, target)
        if (existing?.isDirectory()) throw new HttpError(405, 'Is a directory')
        if (!(await stat(path.dirname(target)))?.isDirectory()) throw new HttpError(409, 'Parent missing')
        await fs.rename(temp, target)
        const etag = etagOf(await stat(target))
        this.remember(client, target, etag)
        this.onChange(target)
        res.writeHead(existing ? 204 : 201, { ETag: etag }).end()
      })
    } finally { await fs.rm(temp, { force: true }) }
  }

  async doDELETE(req, res, target) {
    if (target === this.files.root) throw new HttpError(403, 'Forbidden')
    await this.files.queue.run(async () => {
      if (!await this.checkConditions(req, target)) throw new HttpError(404, 'Not found')
      await fs.rm(target, { recursive: true })
      this.onChange(target)
      res.writeHead(204).end()
    })
  }

  async doMKCOL(_req, res, target) {
    await this.files.queue.run(async () => {
      if (await stat(target)) throw new HttpError(405, 'Exists')
      if (!(await stat(path.dirname(target)))?.isDirectory()) throw new HttpError(409, 'Parent missing')
      await fs.mkdir(target)
      res.writeHead(201).end()
    })
  }

  async doMOVE(req, res, source, client) {
    let url
    try { url = new URL(req.headers.destination, 'http://local') } catch { throw new HttpError(400, 'Bad destination') }
    // 反向代理可能去掉了前缀，也可能没有：两种写法都认
    const pathname = url.pathname.startsWith(`${this.prefix}/`) ? url.pathname.slice(this.prefix.length) : url.pathname
    const target = resolveInside(this.files.root, pathname)
    if (source === this.files.root || target === this.files.root || target.startsWith(source + path.sep)) throw new HttpError(403, 'Forbidden')
    await this.files.queue.run(async () => {
      if (!await stat(source)) throw new HttpError(404, 'Not found')
      const existing = await stat(target)
      if (existing && req.headers.overwrite === 'F') throw new HttpError(412, 'Exists')
      if (existing?.isDirectory()) throw new HttpError(409, 'Is a directory')
      if (!(await stat(path.dirname(target)))?.isDirectory()) throw new HttpError(409, 'Parent missing')
      // 同步端先读索引、再用 MOVE 覆盖它，MOVE 本身不带条件。
      // 如果它读过之后别人（比如网页）又改了，在这里拦下，让它重新合并。
      const key = `${client}\n${target}`
      const current = existing ? etagOf(existing) : null
      if (this.seen.has(key) && this.seen.get(key) !== current) throw new HttpError(412, 'Changed')
      await fs.rename(source, target)
      const etag = etagOf(await stat(target))
      this.remember(client, target, etag)
      this.onChange(target)
      res.writeHead(existing ? 204 : 201, { ETag: etag }).end()
    })
  }

  async doPROPFIND(req, res, target) {
    req.resume()
    const info = await stat(target)
    if (!info) throw new HttpError(404, 'Not found')
    const entries = [[target, info]]
    if (info.isDirectory() && req.headers.depth !== '0') {
      for (const name of (await fs.readdir(target)).sort()) {
        const child = path.join(target, name)
        const childInfo = await stat(child)
        if (childInfo) entries.push([child, childInfo])
      }
    }
    const body = entries.map(([file, item]) => {
      const relative = path.relative(this.files.root, file).split(path.sep).filter(Boolean).map(encodeURIComponent).join('/')
      const folder = item.isDirectory()
      const href = `${this.prefix}/${relative}${folder && relative ? '/' : ''}`
      return `<D:response><D:href>${xml(href)}</D:href><D:propstat><D:prop>`
        + `<D:resourcetype>${folder ? '<D:collection/>' : ''}</D:resourcetype>`
        + (folder ? '' : `<D:getcontentlength>${item.size}</D:getcontentlength><D:getetag>${xml(etagOf(item))}</D:getetag>`)
        + `<D:getlastmodified>${item.mtime.toUTCString()}</D:getlastmodified>`
        + '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>'
    }).join('')
    res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' })
      .end(`<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${body}</D:multistatus>`)
  }
}
