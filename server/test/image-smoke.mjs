// 启动刚打好的镜像，走一遍真实用法：node server/test/image-smoke.mjs <镜像>
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const base = 'http://127.0.0.1:8787'
const password = 'smoke test password'
const id = docker('run', '-d', '-p', '127.0.0.1:8787:8787', '-e', `FLOTA_PASSWORD=${password}`, process.argv[2])

const up = async () => {
  for (let i = 0; i < 60; i++) {
    if ((await fetch(`${base}/healthz`).catch(() => null))?.ok) return
    await sleep(1000)
  }
  throw new Error('服务没有启动')
}
const login = async () => {
  const res = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'X-Flota': '1' }, body: JSON.stringify({ password }) })
  assert.equal(res.status, 200)
  return res.headers.get('set-cookie').split(';')[0]
}
const invoke = async (cookie, channel, ...args) => {
  const res = await fetch(`${base}/api/app/invoke`, { method: 'POST', headers: { 'X-Flota': '1', cookie }, body: JSON.stringify({ channel, args }) })
  const body = await res.json()
  assert.equal(res.status, 200, JSON.stringify(body))
  return body.value
}

try {
  await up()
  let cookie = await login()
  const page = await fetch(`${base}/full/`, { headers: { cookie } })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /bridge\.js/)
  const created = await invoke(cookie, 'note:create', { title: '镜像自检', content: '重启后还在' })
  assert.equal(created.success, true, JSON.stringify(created))
  docker('exec', id, 'test', '-f', '/usr/share/zoneinfo/Asia/Shanghai')

  docker('restart', id)
  await up()
  cookie = await login()
  assert.match(JSON.stringify(await invoke(cookie, 'note:get-all', {})), /镜像自检/)
  console.log('镜像可用', docker('stats', '--no-stream', '--format', '{{.MemUsage}}', id))
} catch (error) {
  console.error(docker('logs', '--tail', '80', id))
  throw error
} finally {
  docker('rm', '-f', '-v', id)
}
