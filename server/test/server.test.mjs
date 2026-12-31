import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../src/app.mjs'
import { LoginLimiter } from '../src/auth.mjs'
import { loadConfig } from '../src/config.mjs'
import { hasSafeArguments, isAllowed } from '../desktop/channels.ts'
import { excerptOf } from '../src/excerpt.mjs'
import { markdownHash } from '../src/notebook.mjs'
import hashes from '../../electron/services/sync/utils/hash.js'

const PASSWORD = 'correct horse battery'

async function start(t, extra = {}, options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-server-'))
  const app = await createApp({ user: 'flota', password: PASSWORD, dataDir, folder: 'Flota', trustProxy: false, maxUploadBytes: 1024 * 1024, sessionDays: 90, ...extra }, { log: { error() {} }, ...options })
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${app.server.address().port}`
  t.after(() => { app.server.closeAllConnections(); app.server.close(); fs.rmSync(dataDir, { recursive: true, force: true }) })
  let cookie = ''
  const api = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { 'X-Flota': '1', cookie, ...headers }, body: body && JSON.stringify(body) })
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) }
  }
  const dav = (method, url, { body, user = 'phone', ...headers } = {}) => fetch(`${base}/dav${url}`, {
    method, body, headers: { authorization: `Basic ${Buffer.from(`flota:${PASSWORD}`).toString('base64')}`, 'user-agent': user, ...headers },
  })
  const file = name => path.join(dataDir, 'files/Flota', name)
  const json = name => JSON.parse(fs.readFileSync(file(name), 'utf8'))
  const login = () => api('POST', '/api/login', { password: PASSWORD })
  return { base, api, dav, file, json, login, dataDir, logout: () => { cookie = '' } }
}

test('密码太短不启动', () => {
  assert.throws(() => loadConfig({ FLOTA_PASSWORD: 'short' }))
  assert.equal(loadConfig({ FLOTA_PASSWORD: PASSWORD }).folder, 'Flota')
})

test('没登录什么都读不到，密码不对会被限制', async (t) => {
  const { api, base, login, logout } = await start(t)
  for (const url of ['/api/state', '/api/notes/a', '/api/search?q=a']) assert.equal((await api('GET', url)).status, 401)
  assert.equal((await fetch(`${base}/files/images/a.png`)).status, 401)
  assert.equal((await fetch(`${base}/dav/Flota/manifest.json`)).status, 401)
  assert.equal((await login()).status, 200)
  assert.equal((await api('GET', '/api/state')).status, 200)
  // 别的网站发来的请求带不上自定义头
  assert.equal((await api('PUT', '/api/notes/a', { content: 'x' }, { 'X-Flota': '' })).status, 403)
  logout()
  for (let i = 0; i < 10; i++) assert.equal((await api('POST', '/api/login', { password: 'wrong' })).status, 401)
  assert.equal((await login()).status, 429)
})

test('登录限制按地址计算，到期恢复', () => {
  let now = 0
  const limiter = new LoginLimiter({ limit: 2, windowMs: 100, now: () => now })
  limiter.fail('a'); limiter.fail('a')
  assert.equal(limiter.blocked('a'), true)
  assert.equal(limiter.blocked('b'), false)
  now = 101
  assert.equal(limiter.blocked('a'), false)
})

test('没登录时只收很小的正文；IPv6 换尾号不能绕过限制', async (t) => {
  const { api } = await start(t)
  assert.equal((await api('POST', '/api/login', { password: 'x'.repeat(100_000) })).status, 413)
  const limiter = new LoginLimiter({ limit: 2 })
  limiter.fail('2001:db8:1:2:aaaa::1')
  limiter.fail('2001:db8:1:2:bbbb::9')
  assert.equal(limiter.blocked('2001:db8:1:2::77'), true)
  assert.equal(limiter.blocked('2001:db8:1:3::77'), false)
  limiter.fail('::ffff:10.0.0.1')
  limiter.fail('::ffff:10.0.0.1')
  assert.equal(limiter.blocked('::ffff:10.0.0.2'), false)
})

test('索引里的扩展名不能把读取带出笔记目录；奇怪的网址不算服务器出错', async (t) => {
  const { api, base, file, json, login, dataDir } = await start(t)
  await login()
  await api('PUT', '/api/notes/n1', { title: '一', content: '正文' })
  const manifest = json('manifest.json')
  fs.mkdirSync(file('notes/n1'), { recursive: true })
  manifest.files.n1.ext = '/../../../../server.json'
  fs.writeFileSync(file('manifest.json'), JSON.stringify(manifest))
  assert.ok(fs.existsSync(path.join(dataDir, 'server.json')))
  assert.equal((await api('GET', '/api/notes/n1')).status, 404)
  assert.equal((await api('GET', '/api/state')).body.notes.length, 0)
  const { hostname, port } = new URL(base)
  const status = await new Promise((resolve, reject) => http.get({ hostname, port, path: '//' }, res => { res.resume(); resolve(res.statusCode) }).on('error', reject))
  assert.equal(status, 400)
})

test('伪造或改过密码的登录凭证无效', async (t) => {
  const { login, api, base } = await start(t)
  await login()
  const forged = await fetch(`${base}/api/state`, { headers: { cookie: 'flota_session=9999999999999.AAAA' } })
  assert.equal(forged.status, 401)
  assert.equal((await api('GET', '/api/state')).status, 200)
})

test('路径不能跳出数据目录', async (t) => {
  const { login, base, dav, dataDir } = await start(t)
  await login()
  assert.ok(fs.existsSync(path.join(dataDir, 'server.json')))
  for (const url of ['/%2e%2e/server.json', '/Flota/..%2f..%2f..%2fserver.json', '/Flota/%5c..%5cserver.json']) {
    const res = await dav('GET', url)
    assert.ok([400, 404].includes(res.status), `${url} ${res.status}`)
  }
  const { port } = new URL(base)
  const { request } = await import('node:http')
  const status = await new Promise(resolve => request({ port, path: '/dav/../server.json', headers: { authorization: `Basic ${Buffer.from(`flota:${PASSWORD}`).toString('base64')}` } }, res => { res.resume(); resolve(res.statusCode) }).end())
  assert.notEqual(status, 200)
  assert.equal((await dav('MOVE', '/Flota', { destination: '/dav/Flota%2f..%2f..%2f..%2fx' })).status, 400)
})

test('网页新建的笔记写成同步格式，指纹和桌面端一致', async (t) => {
  const { login, api, json, file } = await start(t)
  await login()
  const saved = await api('PUT', '/api/notes/n1', { title: '标题', content: '# 标题\n正文 **重点**', tags: '工作,想法' })
  assert.equal(saved.status, 200)
  const entry = json('manifest.json').files.n1
  assert.equal(fs.readFileSync(file('notes/n1.md'), 'utf8'), '# 标题\n正文 **重点**')
  assert.equal(entry.h, hashes.calculateHash('# 标题\n正文 **重点**'))
  assert.deepEqual([entry.d, entry.ext, entry.meta.title, entry.meta.tags, entry.meta.note_type], [0, '.md', '标题', '工作,想法', 'markdown'])
  const { body } = await api('GET', '/api/state')
  assert.equal(body.notes[0].excerpt, '正文 重点')
  assert.deepEqual((await api('GET', `/api/search?q=${encodeURIComponent('重点 想法')}`)).body.ids, ['n1'])
})

test('frontmatter 里的 updated_at 不算改动', () => {
  assert.equal(markdownHash('---\na: 1\nupdated_at: 1\n---\nx'), markdownHash('---\na: 1\nupdated_at: 2\n---\nx'))
  assert.equal(markdownHash('---\na: 1\nupdated_at: 1\n---\nx'), hashes.calculateHash('---\na: 1\n---\nx'))
})

test('别处改过的笔记不会被网页盖掉', async (t) => {
  const { login, api, file } = await start(t)
  await login()
  const { body: { hash } } = await api('PUT', '/api/notes/n1', { title: 'a', content: '第一版' })
  fs.writeFileSync(file('notes/n1.md'), '手机改的')
  assert.equal((await api('PUT', '/api/notes/n1', { content: '网页改的', base: hash })).status, 409)
  assert.equal(fs.readFileSync(file('notes/n1.md'), 'utf8'), '手机改的')
  const current = (await api('GET', '/api/notes/n1')).body
  assert.equal(current.content, '手机改的')
  assert.equal((await api('PUT', '/api/notes/n1', { content: '合并后', base: current.hash })).status, 200)
  // 上次其实存进去了、只是没收到回复，之后又接着写：不算冲突
  assert.equal((await api('PUT', '/api/notes/n1', { content: '合并后，又写了几句', base: current.hash, attempt: '合并后' })).status, 200)
  assert.equal((await api('PUT', '/api/notes/n1', { content: '合并后', base: 'old', attempt: '合并后，又写了几句' })).status, 200)
  // 同样的内容重复保存（断网重试）不算冲突
  assert.equal((await api('PUT', '/api/notes/n1', { content: '合并后', base: 'old' })).status, 200)
})

test('锁定的笔记只给密文，不进摘要和搜索，也不能被明文覆盖', async (t) => {
  const { login, api } = await start(t)
  await login()
  const { body: { hash } } = await api('PUT', '/api/notes/n1', { title: '锁', content: 'FLOTA-LOCK-1:c2VjcmV0' })
  const [note] = (await api('GET', '/api/state')).body.notes
  assert.deepEqual([note.locked, note.excerpt], [true, ''])
  assert.deepEqual((await api('GET', '/api/search?q=c2vj')).body.ids, [])
  assert.equal((await api('PUT', '/api/notes/n1', { content: '明文', base: hash })).status, 400)
})

test('删除写墓碑、保留正文，可以恢复', async (t) => {
  const { login, api, json, file } = await start(t)
  await login()
  await api('PUT', '/api/notes/n1', { title: 'a', content: 'x' })
  await api('PUT', '/api/notes/n1', { deleted: true })
  const deleted = json('manifest.json').files.n1
  assert.equal(deleted.d, 1)
  assert.ok(fs.existsSync(file('notes/n1.md')))
  assert.equal((await api('GET', '/api/state')).body.notes.length, 0)
  assert.equal((await api('PUT', '/api/notes/n1', { title: '晚到的保存' })).status, 410)
  await api('PUT', '/api/notes/n1', { deleted: false })
  const restored = json('manifest.json').files.n1
  assert.equal(restored.d, 0)
  assert.ok(restored.t > deleted.t)
})

test('待办按字段修改，保留不认识的字段', async (t) => {
  const { login, api, json, file } = await start(t)
  await login()
  assert.equal((await api('PUT', '/api/todos/t1', { content: '交水电费', due_date: '2026-12-31', is_urgent: 1 })).status, 200)
  const todos = json('todos.json')
  todos[0].future_field = 'keep'
  fs.writeFileSync(file('todos.json'), JSON.stringify(todos))
  const before = json('manifest.json').files.global_todos
  await api('PUT', '/api/todos/t1', { done: true })
  const [todo] = json('todos.json')
  assert.deepEqual([todo.done, todo.future_field, todo.content, todo.is_urgent], [true, 'keep', '交水电费', 1])
  assert.ok(todo.completed_at)
  const after = json('manifest.json').files.global_todos
  assert.ok(after.t > before.t)
  assert.equal(after.h, hashes.calculateTodosHash(json('todos.json')))
  assert.equal((await api('PUT', '/api/todos/t1', { due_date: 'nonsense' })).status, 400)
  assert.equal((await api('PUT', '/api/todos/t2', { done: true })).status, 400)
})

test('索引损坏时停手，不覆盖', async (t) => {
  const { login, api, file } = await start(t)
  await login()
  await api('PUT', '/api/notes/n1', { title: 'a', content: 'x' })
  fs.writeFileSync(file('manifest.json'), '{broken')
  assert.equal((await api('PUT', '/api/notes/n2', { title: 'b', content: 'y' })).status, 500)
  assert.equal(fs.readFileSync(file('manifest.json'), 'utf8'), '{broken')
})

test('同时保存多篇不会丢索引', async (t) => {
  const { login, api, json } = await start(t)
  await login()
  await Promise.all(Array.from({ length: 30 }, (_, i) => api('PUT', `/api/notes/n${i}`, { title: `${i}`, content: `${i}` })))
  assert.equal(Object.keys(json('manifest.json').files).length, 30)
})

test('WebDAV：建目录、条件写入、列目录、改名、删除', async (t) => {
  const { dav } = await start(t)
  assert.equal((await dav('PUT', '/Flota/a.txt', { body: 'x' })).status, 409)
  assert.equal((await dav('MKCOL', '/Flota')).status, 201)
  assert.equal((await dav('MKCOL', '/Flota')).status, 405)
  const created = await dav('PUT', '/Flota/a%20b.txt', { body: '一', 'if-none-match': '*' })
  assert.equal(created.status, 201)
  const etag = created.headers.get('etag')
  assert.match(etag, /^"[^"]+"$/)
  assert.equal((await dav('PUT', '/Flota/a%20b.txt', { body: '二', 'if-none-match': '*' })).status, 412)
  assert.equal((await dav('PUT', '/Flota/a%20b.txt', { body: '二', 'if-match': '"other"' })).status, 412)
  assert.equal((await dav('PUT', '/Flota/a%20b.txt', { body: '二', 'if-match': etag })).status, 204)
  assert.equal(await (await dav('GET', '/Flota/a%20b.txt')).text(), '二')
  const listing = await dav('PROPFIND', '/Flota/', { depth: '1' })
  assert.equal(listing.status, 207)
  assert.deepEqual([...(await listing.text()).matchAll(/<D:href>([^<]+)/g)].map(m => m[1]), ['/dav/Flota/', '/dav/Flota/a%20b.txt'])
  assert.equal((await dav('MOVE', '/Flota/a%20b.txt', { destination: 'https://notes.example/dav/Flota/c.txt' })).status, 201)
  assert.equal((await dav('DELETE', '/Flota/c.txt')).status, 204)
  assert.equal((await dav('PROPFIND', '/Flota/c.txt', { depth: '0' })).status, 404)
  assert.equal((await dav('LOCK', '/Flota/')).status, 405)
  assert.equal((await dav('PUT', '/Flota/big', { body: Buffer.alloc(1024 * 1024 + 1) })).status, 413)
})

test('设备读过索引之后网页又改了，设备的覆盖会被拦下', async (t) => {
  const { login, api, dav, json } = await start(t)
  await login()
  await api('PUT', '/api/notes/n1', { title: 'a', content: 'x' })
  const read = () => dav('GET', '/Flota/manifest.json').then(res => res.text())
  const publish = async (body) => {
    await dav('PUT', '/Flota/manifest.json.tmp', { body })
    return (await dav('MOVE', '/Flota/manifest.json.tmp', { destination: '/dav/Flota/manifest.json' })).status
  }
  const stale = await read()
  await api('PUT', '/api/notes/n2', { title: 'b', content: 'y' })
  assert.equal(await publish(stale), 412)
  assert.ok(json('manifest.json').files.n2)
  assert.equal(await publish(await read()), 204)
})

test('图片：上传、读取、分段；网页文件不会被当成页面打开', async (t) => {
  const { login, base, api, file } = await start(t)
  await login()
  const cookie = (await login()).headers.get('set-cookie').split(';')[0]
  const up = await fetch(`${base}/api/images`, { method: 'POST', headers: { cookie, 'X-Flota': '1', 'content-type': 'image/png' }, body: Buffer.from('0123456789') })
  const { path: image } = await up.json()
  assert.match(image, /^images\/\d+_[0-9a-f]{32}\.png$/)
  const part = await fetch(`${base}/files/${image}`, { headers: { cookie, range: 'bytes=2-4' } })
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234'])
  assert.equal((await fetch(`${base}/api/images`, { method: 'POST', headers: { cookie, 'X-Flota': '1', 'content-type': 'image/svg+xml' }, body: 'x' })).status, 415)
  fs.mkdirSync(file('attachments'), { recursive: true })
  fs.writeFileSync(file('attachments/evil.html'), '<script>1</script>')
  const page = await fetch(`${base}/files/attachments/evil.html`, { headers: { cookie } })
  assert.match(page.headers.get('content-disposition'), /^attachment/)
  assert.equal(page.headers.get('content-type'), 'application/octet-stream')
  // 索引和正文不走这个入口
  assert.notEqual((await fetch(`${base}/files/images/../manifest.json`, { headers: { cookie } })).headers.get('content-type'), 'application/json')
  void api
})

test('完整版：没登录什么都拿不到，文件地址跳不出图片目录', async (t) => {
  const seen = []
  const desktop = {
    invoke: async (channel, args) => ({ channel, args }),
    subscribe: () => () => {},
    changed() {},
    asset: async (address) => { seen.push(address); return new Response('x', { headers: { 'Content-Type': 'image/svg+xml' } }) },
  }
  const { base, api, login } = await start(t, {}, { desktop, desktopDir: os.tmpdir() })
  for (const url of ['/api/app/events', '/full/assets/a.js', '/app/images/a.png']) assert.equal((await fetch(base + url)).status, 401, url)
  assert.equal((await fetch(`${base}/full/`, { redirect: 'manual' })).status, 302)
  assert.equal((await api('POST', '/api/app/invoke', { channel: 'note:get-all', args: [] })).status, 401)
  assert.equal((await api('GET', '/api/state')).body?.full, undefined)

  const cookie = (await login()).headers.get('set-cookie').split(';')[0]
  assert.equal((await api('GET', '/api/state')).body.full, true)
  assert.equal((await fetch(`${base}/api/app/invoke`, { method: 'POST', headers: { cookie }, body: '{"channel":"note:get-all","args":[]}' })).status, 403)
  for (const url of ['/app/images/..%2fdatabase%2fflota.db', '/app/images/..%5cdatabase%5cflota.db', '/app/database/flota.db']) {
    assert.equal((await fetch(base + url, { headers: { cookie } })).status, 404, url)
  }
  assert.deepEqual(seen, [])
  const image = await fetch(`${base}/app/images/a.svg`, { headers: { cookie } })
  assert.equal(image.headers.get('content-disposition'), 'attachment')
  assert.match(image.headers.get('content-security-policy'), /sandbox/)
})

test('完整版：只开放列出来的接口，参数里的路径要在图片目录里', () => {
  for (const channel of ['note:get-all', 'ai:chat', 'todo:update']) assert.ok(isAllowed(channel), channel)
  for (const channel of ['system:open-path', 'system:read-text', 'system:write-text', 'image:save-from-path', 'attachments:save-from-path', 'plugin-store:install', 'external-file:read', 'backup:restore', 'note:export', 'sync:save-config', 'widget:rpc', 'vault:open', 'setting:reset-all', 'mem0:retry-init', 'caldav:save-config', 'todo:something-new', 'note:']) assert.ok(!isAllowed(channel), channel)
  assert.ok(hasSafeArguments('image:get-base64', ['images/a.png']))
  for (const file of ['../secret', 'images/../../secret', '/etc/hosts', null]) assert.ok(!hasSafeArguments('image:get-base64', [file]), String(file))
  assert.ok(hasSafeArguments('whiteboard:load-images', [{ a: { fileName: 'ab12.png' }, b: { dataURL: 'data:image/png;base64,aGk=' } }]))
  for (const fileName of ['../../database/flota.db', '..\\x', '/etc/hosts', undefined]) assert.ok(!hasSafeArguments('whiteboard:load-images', [{ a: { fileName } }]), String(fileName))
  assert.ok(!hasSafeArguments('image:save-from-buffer', ['x', '../a.png']))
  assert.ok(!hasSafeArguments('whiteboard:save-preview', [{ syncId: '../../x' }]))
  assert.ok(!hasSafeArguments('whiteboard:save-preview', []))
})

test('摘要去掉表格的线，留下格子里的字', () => {
  assert.equal(excerptOf('# 预算\n\n| 项目 | 金额 |\n| --- | ---: |\n| 房租 | 3000 |\n\n后面一段', '预算'), '项目 金额 房租 3000 后面一段')
  assert.equal(excerptOf('买菜 | 做饭 -- 收拾'), '买菜 | 做饭 -- 收拾')
})
