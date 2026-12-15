import test from 'node:test'
import assert from 'node:assert/strict'
import { sealNote, openNote } from '../../src/utils/noteVault.mjs'
import WebSearchService from '../../electron/services/websearch/index.js'

test('vault supports UTF-8, randomized encryption, authentication and long documents', async () => {
  const note = { title: '标题', tags: '日记,今天', content: '今日\n'.repeat(4000) }
  const secret = 'flota测试123456'
  const first = await sealNote(note, secret)
  assert.notEqual(first, await sealNote(note, secret))
  assert.deepEqual(await openNote(first, secret), note)
  await assert.rejects(openNote(first, 'incorrect'))
  await assert.rejects(openNote(first.slice(0, 60) + (first[60] === 'a' ? 'b' : 'a') + first.slice(61), secret))
})

test('DeepSeek search and connection test use official endpoint and lowercase JSON', async t => {
  const config = { webSearchEnabled: true, webSearchProvider: 'deepseek', webSearchApiKey: 'test', webSearchApiUrl: 'https://stale.invalid' }
  const service = Object.create(WebSearchService.prototype)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) })
    return Response.json({ results: [{ title: 'page', url: 'https://example.org', snippet: 'test' }] })
  })
  assert.equal((await service.testConnection(config)).results[0].snippet, 'test')
  await service.search('搜索', { configOverride: config })
  assert.equal(calls[0].url, 'https://api.deepseek.com/v1/tools/search')
  assert.deepEqual(calls[1].body, { query: '搜索', count: 5 })
  await service.search('旧接口', { configOverride: { ...config, webSearchProvider: 'custom' } })
  assert.equal(calls[2].body.Query, '旧接口')
})

test('model download resumes after interruption, rejects damaged data and falls back to a mirror', async t => {
  const { createRequire } = await import('node:module')
  const require = createRequire(import.meta.url)
  const fs = require('node:fs/promises')
  const path = require('node:path')
  const data = Buffer.from('model example')
  const models = require('../../electron/services/modelFiles.json')
  const { prepareModel } = require('../../electron/services/modelDownload')
  const root = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'model-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  models.demo = { revision: 'main', files: { 'weights': [data.length, require('node:crypto').createHash('sha256').update(data).digest('hex')] } }
  t.after(() => { delete models.demo })
  await fs.mkdir(path.join(root,'demo'))
  await fs.writeFile(path.join(root,'demo','weights.part'), data.subarray(0, 4))
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push(opts.headers.Range)
    if (calls.length === 1) return new Response(Buffer.alloc(data.length - 4), { status: 206, headers: { 'Content-Range': 'bytes 4-12/13' } })
    return new Response(data)
  })
  await prepareModel(root, 'demo', () => {}, null)
  assert.deepEqual(calls, ['bytes=4-', undefined])
  assert.deepEqual(await fs.readFile(path.join(root,'demo','weights')), data)
  await prepareModel(root, 'demo', () => {}, null)
  assert.equal(calls.length, 2)
})

test('portable vault preserves tags and rejects wrong passwords, duplicate ids and single note files', async () => {
  const { openVaultFile } = await import('../../src/utils/noteVault.mjs')
  const note = { id: crypto.randomUUID(), title: '跨端', content: '第一行\n第二行', tags: ['一','二'], createdAt: 1, updatedAt: 2 }
  const password = 'sample-password'
  const data = await sealNote([note], password)
  assert.deepEqual(await openVaultFile(data, password), [note])
  await assert.rejects(openVaultFile(data, 'incorrect'))
  await assert.rejects(openVaultFile(await sealNote([note,note], password), password))
  await assert.rejects(openVaultFile(await sealNote(note, password), password))
  await assert.rejects(openNote(data, password))
})
