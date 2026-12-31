// 行为与坚果云一致的 WebDAV 服务器，数据存在本地目录里。标准服务器测不出的差异都在这里：
// - 上级目录不存在时，任何请求都返回 409 AncestorsNotFound，不是 404
// - MOVE 不肯覆盖已有文件：409 DuplicateName
// - PUT 忽略 If-None-Match，会直接覆盖；If-Match 有效，目标不存在时返回 409
// - 目录每页只列一部分（线上是 750 项），下一页放在 Link 响应头里，路径会被多转义一次
// - ETag 不带引号
// 用法：node nutstore-server.mts <目录> [每页条数]，就绪后输出地址
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'

const [root, size = '750'] = process.argv.slice(2)
const pageSize = Number(size)
const etagOf = (file: string) => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')

const server = http.createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const url = new URL(req.url!, 'http://x')
  const locate = (pathname: string) => {
    const relative = decodeURIComponent(pathname).replace(/^\/dav/, '').replace(/\/+/g, '/').replace(/\/$/, '') || '/'
    return { relative, file: path.join(root, relative) }
  }
  const fail = (status: number, code: string, message: string) => {
    res.writeHead(status, { 'Content-Type': 'application/xml' })
    res.end(`<?xml version="1.0" encoding="UTF-8" standalone="no"?><d:error xmlns:d="DAV:" xmlns:s="http://ns.jianguoyun.com"><s:exception>${code}</s:exception><s:message>${message}</s:message></d:error>`)
  }
  const { relative, file } = locate(url.pathname)
  const exists = fs.existsSync(file)
  if (!fs.existsSync(path.dirname(file))) return fail(409, 'AncestorsNotFound', 'The ancestors of this location does not found')

  switch (req.method) {
    case 'MKCOL':
      if (exists) return fail(405, 'DuplicateName', `The object on path ${relative} existed`)
      fs.mkdirSync(file)
      res.writeHead(201).end()
      return
    case 'PUT':
      if (req.headers['if-match']) {
        if (!exists) return fail(409, 'ObjectNotFound', 'The file does not exist')
        if (req.headers['if-match'] !== etagOf(file)) return fail(412, 'PreconditionFailed', 'ETag mismatch')
      }
      fs.writeFileSync(file, Buffer.concat(chunks))
      res.writeHead(exists ? 204 : 201, { ETag: etagOf(file) }).end()
      return
    case 'MOVE': {
      const target = locate(new URL(req.headers.destination as string).pathname)
      if (!exists) return fail(404, 'ObjectNotFound', 'The file does not exist')
      if (fs.existsSync(target.file)) return fail(409, 'DuplicateName', `The object on path ${target.relative} existed`)
      if (!fs.existsSync(path.dirname(target.file))) return fail(409, 'AncestorsNotFound', 'The ancestors of this location does not found')
      fs.renameSync(file, target.file)
      res.writeHead(201).end()
      return
    }
  }
  if (!exists) return fail(404, 'ObjectNotFound', 'The object does not exist')
  if (req.method === 'DELETE') {
    fs.rmSync(file, { recursive: true })
    res.writeHead(204).end()
  } else if (req.method === 'GET') {
    res.writeHead(200, { ETag: etagOf(file) }).end(fs.readFileSync(file))
  } else if (req.method === 'PROPFIND') {
    const directory = fs.statSync(file).isDirectory()
    const href = (name: string) => encodeURI(path.posix.join('/dav', relative, name)).replace(/&/g, '&amp;')
    const start = Number(url.searchParams.get('mk') || 0)
    const names = directory && req.headers.depth === '1' ? fs.readdirSync(file).sort() : []
    const items = names.slice(start, start + pageSize).map((name) => href(name) + (fs.statSync(path.join(file, name)).isDirectory() ? '/' : ''))
    if (start + pageSize < names.length) {
      const again = encodeURI(url.pathname)
      res.setHeader('Link', `<http://${req.headers.host}${again}?mk=${start + pageSize}>; rel="next"`)
    }
    res.writeHead(207, { 'Content-Type': 'application/xml' })
    res.end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${[href('') + (directory ? '/' : ''), ...items].map((item) => `<d:response><d:href>${item.replace(/\/+$/, '/')}</d:href></d:response>`).join('')}</d:multistatus>`)
  } else fail(405, 'MethodNotAllowed', 'Not allowed')
})
server.listen(Number(process.env.PORT || 0), '127.0.0.1', () => console.log(`http://127.0.0.1:${(server.address() as AddressInfo).port}/dav`))
