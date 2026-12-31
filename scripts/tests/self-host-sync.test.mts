// 自部署服务的端到端：两台真实桌面设备（SQLite + SyncEngine + WebDAV 客户端）和网页端，经同一个服务器互相修改。
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import { createRequire } from 'node:module'
import { createApp } from '../../server/src/app.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const electron = path.join(root, 'node_modules/.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron')
const PASSWORD = 'correct horse battery'

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-self-host-'))
  const dataDir = path.join(dir, 'server')
  const { server } = await createApp({ user: 'flota', password: PASSWORD, dataDir, folder: 'Flota', trustProxy: false, maxUploadBytes: 1e8, sessionDays: 90 })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }) })

  const run = (device: string, ...ops: any[]) => new Promise<any[]>((resolve, reject) => {
    const home = path.join(dir, device)
    fs.mkdirSync(home, { recursive: true })
    const child = spawn(electron, [path.join(root, 'scripts/tests/sync-device.cts'), path.join(dataDir, 'files'), JSON.stringify(ops)], {
      env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, ELECTRON_RUN_AS_NODE: '1', SYNC_TEST_URL: `${base}/dav`, SYNC_TEST_USER: 'flota', SYNC_TEST_PASSWORD: PASSWORD },
    })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    child.on('close', () => {
      const line = output.split('\n').find(text => text.startsWith('RESULT '))
      if (!line) return reject(new Error(`设备 ${device} 运行失败:\n${output}`))
      const results = JSON.parse(line.slice(7))
      for (const result of results) if (result?.errors) return reject(new Error(JSON.stringify(result)))
      resolve(results)
    })
  })
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'X-Flota': '1' }, body: JSON.stringify({ password: PASSWORD }) })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const api = async (method: string, url: string, body?: any): Promise<any> => {
    const res = await fetch(base + url, { method, headers: { 'X-Flota': '1', cookie }, body: body && JSON.stringify(body) })
    const value = await res.json()
    assert.equal(res.status, 200, JSON.stringify(value))
    return value
  }
  const web = async title => (await api('GET', '/api/state')).notes.find(note => note.title === title)
  const sync = { op: 'sync' }
  const last = results => results.at(-1)
  return { run, api, web, sync, last }
}
const later = { op: 'sleep', ms: 1100 }

test('网页先用起来，电脑再连上：双方内容都在', async (t) => {
  const { run, api, web, sync, last } = await setup(t)
  await api('PUT', '/api/notes/web-1', { title: '网页写的', content: '来自网页', tags: '网页' })
  await api('PUT', '/api/todos/todo-web', { content: '网页待办', due_date: '2026-12-31', is_urgent: 1 })
  await run('A', { op: 'create', title: '电脑写的', content: '来自电脑' }, { op: 'createTodo', content: '电脑待办' }, sync, sync)
  const { notes } = last(await run('A', { op: 'dump' }))
  assert.equal(notes.find(note => note.title === '网页写的').content, '来自网页')
  assert.equal(notes.find(note => note.title === '网页写的').tags, '网页')
  const { todos } = last(await run('A', { op: 'dumpTodoFields' }))
  assert.deepEqual(todos.map(todo => todo.content).sort(), ['电脑待办', '网页待办'].sort())
  assert.deepEqual([todos.find(todo => todo.content === '网页待办').due_date, todos.find(todo => todo.content === '网页待办').is_urgent], ['2026-12-31', 1])
  assert.ok(await web('电脑写的'))
  assert.equal((await api('GET', '/api/state')).todos.length, 2)
})

test('电脑先初始化，网页改正文、标题、标签、置顶、删除、恢复，电脑都跟上；再同步一次没有多余改动', async (t) => {
  const { run, api, web, sync, last } = await setup(t)
  await run('A', { op: 'create', title: '一', content: '旧正文' }, { op: 'create', title: '二', content: '留着' }, sync)
  await run('B', sync)
  const one = await api('GET', `/api/notes/${(await web('一')).id}`)
  await new Promise(resolve => setTimeout(resolve, 1100))
  await api('PUT', `/api/notes/${one.id}`, { title: '一（改）', content: '网页新正文', base: one.hash, tags: '甲,乙' })
  const two = await web('二')
  await api('PUT', `/api/notes/${two.id}`, { pinned: true })
  for (const device of ['A', 'B']) {
    const { notes } = last(await run(device, sync, { op: 'dump' }))
    const changed = notes.find(note => note.title === '一（改）')
    assert.deepEqual([changed?.content, changed?.tags], ['网页新正文', '甲,乙'], device)
    assert.equal(!!notes.find(note => note.title === '二').is_pinned, true, device)
  }
  const [again] = await run('A', sync)
  assert.deepEqual([again.uploaded, again.downloaded, again.deleted], [0, 0, 0])

  await api('PUT', `/api/notes/${two.id}`, { deleted: true })
  await run('A', sync)
  const gone = last(await run('A', { op: 'dump' })).notes.find(note => note.title === '二')
  assert.ok(!gone || gone.is_deleted)
  await api('PUT', `/api/notes/${two.id}`, { deleted: false })
  await run('A', sync)
  const back = last(await run('A', { op: 'dump' })).notes.find(note => note.title === '二')
  assert.ok(back && !back.is_deleted)
  assert.equal(back.content, '留着')
})

test('电脑改正文后网页看到新内容；电脑勾掉、网页勾掉的待办两边一致', async (t) => {
  const { run, api, web, sync, last } = await setup(t)
  await run('A', { op: 'create', title: '一', content: '第一版' }, { op: 'createTodo', content: '待办甲' }, sync)
  await run('A', later, { op: 'edit', title: '一', content: '第二版' }, sync)
  assert.equal((await api('GET', `/api/notes/${(await web('一')).id}`)).content, '第二版')
  const [todo] = (await api('GET', '/api/state')).todos
  await api('PUT', `/api/todos/${todo.id}`, { done: true })
  const { todos } = last(await run('A', sync, { op: 'dumpTodoFields' }))
  assert.equal(todos[0].is_completed, 1)
  await run('A', later, { op: 'deleteTodo', content: '待办甲' }, sync)
  assert.equal((await api('GET', '/api/state')).todos.length, 0)
})

test('网页的重复待办日期算法与桌面端 Rust 完全一致', async () => {
  const { default: web } = await import('../../server/web/src/repeat.js' as string)
  const native = createRequire(import.meta.url)('../../electron/utils/repeatUtils')
  for (const date of ['2026-12-31T09:30:00', '2024-02-29T00:00:00', '2027-01-31', '2026-03-29T23:59:59', '2026-12-27T08:00:00']) {
    for (const type of ['daily', 'weekly', 'monthly', 'yearly', 'custom', 'none']) {
      for (const interval of [1, 2, 13]) for (const days of ['', '1,3,5', '7', '6,7']) {
        assert.equal(web.calculateNextDueDate(date, type, interval, days), native.calculateNextDueDate(date, type, interval, days), `${date} ${type} ${interval} ${days}`)
      }
    }
  }
})
