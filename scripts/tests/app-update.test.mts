import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { downloadUpdate, pickUpdate, updateTarget } = require('../../electron/services/update/updateDownload.js')
const { canReplace, replaceAppImage } = require('../../electron/services/update/installUpdate.js')

const body = crypto.randomBytes(300_000)
const sha512 = crypto.createHash('sha512').update(body).digest('base64')

async function serve(t, handler) {
  const server = http.createServer(handler)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${(server.address() as any).port}/v1/Flota-9.9.9.dmg`
}
const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-update-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const ranged = (req, res) => {
  const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0)
  res.writeHead(from ? 206 : 200)
  res.end(body.subarray(from))
}

test('a download that stops halfway resumes where it stopped', async (t) => {
  const ranges: any[] = []
  const url = await serve(t, (req, res) => {
    ranges.push(req.headers.range)
    if (ranges.length > 1) return ranged(req, res)
    res.writeHead(200)
    res.write(body.subarray(0, 100_000), () => setTimeout(() => res.destroy(), 50))
  })
  const dir = tempDir(t)
  const file = { url, sha512, size: body.length }
  await assert.rejects(downloadUpdate({ file, dir, fetch }))
  const kept = fs.statSync(path.join(dir, 'Flota-9.9.9.dmg.part')).size
  assert.ok(kept > 0)
  let last = 0
  const result = await downloadUpdate({ file, dir, fetch, onProgress: (n) => { last = n } })
  assert.deepEqual(fs.readFileSync(result), body)
  assert.equal(last, body.length)
  assert.equal(ranges[1], `bytes=${kept}-`)
  // 已经下好的不再下
  await downloadUpdate({ file, dir, fetch })
  assert.equal(ranges.length, 2)
})

test('servers without range support start over, and older files are cleared', async (t) => {
  const url = await serve(t, (_req, res) => { res.writeHead(200); res.end(body) })
  const dir = tempDir(t)
  fs.writeFileSync(path.join(dir, 'Flota-9.9.9.dmg.part'), 'half')
  fs.writeFileSync(path.join(dir, 'Flota-9.9.8.dmg'), 'old')
  const result = await downloadUpdate({ file: { url, sha512, size: body.length }, dir, fetch })
  assert.deepEqual(fs.readFileSync(result), body)
  assert.deepEqual(fs.readdirSync(dir), ['Flota-9.9.9.dmg'])
})

test('a file that does not match its checksum is deleted', async (t) => {
  const url = await serve(t, (_req, res) => { res.writeHead(200); res.end(Buffer.alloc(body.length)) })
  const dir = tempDir(t)
  await assert.rejects(downloadUpdate({ file: { url, sha512, size: body.length }, dir, fetch }), /CHECKSUM/)
  assert.deepEqual(fs.readdirSync(dir), [])
  const larger = await serve(t, ranged)
  await assert.rejects(downloadUpdate({ file: { url: larger, sha512, size: 10 }, dir, fetch }))
})

test('only complete entries on the official host are accepted', () => {
  const file = { url: 'https://download.flota.cn/downloads/v9.9.9/Flota-9.9.9.dmg', sha512, size: 5 }
  const manifest = (change = {}, version = '9.9.9') => ({ version, files: { macosX64: { ...file, ...change } } })
  assert.equal(pickUpdate(manifest(), 'macosX64').version, '9.9.9')
  assert.equal(pickUpdate(manifest(), 'windows'), null)
  assert.equal(pickUpdate(manifest(), null), null)
  assert.equal(pickUpdate({ version: '4.11.1' }, 'macosX64'), null)
  for (const bad of [{ url: 'https://download.flota.cn.evil.com/a' }, { url: 'http://download.flota.cn/a' }, { sha512: 'x' }, { size: 0 }]) {
    assert.equal(pickUpdate(manifest(bad), 'macosX64'), null)
  }
  assert.equal(pickUpdate(manifest({}, '../../x'), 'macosX64'), null)
})

test('each system maps to its own package', () => {
  assert.equal(updateTarget({ platform: 'win32', arch: 'x64' }), 'windows')
  assert.equal(updateTarget({ platform: 'darwin', arch: 'arm64' }), 'macosArm64')
  assert.equal(updateTarget({ platform: 'darwin', arch: 'x64', translated: true }), 'macosArm64')
  assert.equal(updateTarget({ platform: 'darwin', arch: 'x64' }), 'macosX64')
  assert.equal(updateTarget({ platform: 'linux', arch: 'x64', appImage: '/a' }), 'linux')
  assert.equal(updateTarget({ platform: 'linux', arch: 'x64' }), null)
})

test('the AppImage is replaced in place and reopened after the old process exits', { skip: process.platform === 'win32' }, async (t) => {
  const dir = tempDir(t)
  const current = path.join(dir, 'My Flota.AppImage')
  const next = path.join(dir, 'new')
  const log = path.join(dir, 'log')
  fs.writeFileSync(current, 'old')
  // 新版一启动就看旧进程还在不在
  fs.writeFileSync(next, `#!/bin/sh\nif kill -0 $(cat "${dir}/pid") 2>/dev/null; then echo early; else echo "ok[$APPIMAGE]"; fi > "${log}"\n`)
  assert.equal(canReplace(current), true)
  assert.equal(canReplace(undefined), false)
  const script = `require('fs').writeFileSync(${JSON.stringify(path.join(dir, 'pid'))}, String(process.pid));
    require(${JSON.stringify(require.resolve('../../electron/services/update/installUpdate.js'))}).replaceAppImage(${JSON.stringify(next)}, ${JSON.stringify(current)});
    setTimeout(() => {}, 600)`
  spawnSync(process.execPath, ['-e', script], { env: { ...process.env, APPIMAGE: current } })
  for (let i = 0; i < 30 && !fs.existsSync(log); i++) await new Promise((done) => setTimeout(done, 100))
  await new Promise((done) => setTimeout(done, 100))
  assert.equal(fs.readFileSync(log, 'utf8').trim(), 'ok[]')
  assert.equal(typeof replaceAppImage, 'function')
})
