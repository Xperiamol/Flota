import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const source = fs.readFileSync('electron/services/sync/SyncEngine.js', 'utf8')
let recordingsStore
const context = { module: { exports: {} as any }, Buffer, console, process, setTimeout, setImmediate: () => {},
  require(name) {
    if (name === '../recordings') return { store: () => recordingsStore }
    if (name === '../../utils/atomicFile') return require('../../electron/utils/atomicFile')
    if (name === '../nativeCore') return require('../../electron/services/nativeCore')
    if (name === './payloadValidation') return require('../../electron/services/sync/payloadValidation')
    if (name.endsWith('userDataPath')) return { getUserDataPath: () => os.tmpdir() }
    if (name === '../../utils/repeatUtils') return require('../../electron/utils/repeatUtils')
    if (name.endsWith('notePrivacy.mjs')) return require('../../electron/utils/notePrivacy.mjs')
    if (name.endsWith('mainTr')) return require('../../electron/utils/mainTr')
    if (name.startsWith('.')) return {}
    return require(name)
  },
}
vm.runInNewContext(source, context)
const SyncEngine = context.module.exports
const engine = () => Object.assign(Object.create(SyncEngine.prototype), {
  log() {}, logError() {}, emit() {}, config: { syncCategories: [] },
})

test('索引修复只接受已同步且逐字相同的正文，提交前云端变化仍拒绝', async () => {
  const { noteHash } = require('../../electron/services/nativeCore')
  const markdownHash = content => noteHash('markdown', '', content)
  const local = { id: 'note', content: 'known synced body', title: '原有标题', note_type: 'markdown', is_deleted: 0 }
  const entry = { h: markdownHash(local.content), t: 1000, d: 0, ext: '.md', meta: { title: local.title } }
  const remote = { ...entry, h: markdownHash(''), t: 1, meta: { title: '' } }
  const setup = () => {
    const e = engine()
    let body = local.content
    e.client = { downloadText: async () => body }
    e.storage = {
      calculateNoteHash: note => markdownHash(note.content),
      getNoteById: async () => local,
      upsertNote: async () => { throw new Error('修复索引不应改写本地笔记') },
    }
    const task: any = { fileId: 'note', operation: 'download', remotePath: 'note.md', remoteEntry: remote,
      expectedLocal: local, localEntry: entry, cachedEntry: entry }
    return { e, task, setBody: value => { body = value } }
  }
  const { e, task, setBody } = setup()
  await e.executeDownload(task)
  assert.equal(task.repairedEntry.h, entry.h)
  let saved
  e.loadLocalManifest = () => ({ files: { note: entry } })
  e.saveLocalManifest = value => { saved = value }
  e.config.rootPath = '/Flota/'
  let uploads = 0
  e.client.publishJson = async (_, manifest) => { uploads++; assert.equal(manifest.files.note.h, entry.h) }
  await e.commit({ files: { note: entry } }, { files: { note: remote } }, [task], { successfulTaskKeys: ['note:download'] })
  assert.equal(saved.files.note.h, entry.h)
  assert.equal(uploads, 1)
  setBody('new edit by another device')
  await assert.rejects(e.commit({ files: { note: entry } }, { files: { note: remote } }, [task],
    { successfulTaskKeys: ['note:download'] }), /云端正文发生变化/)
  assert.equal(uploads, 1)

  for (const scenario of ['different body', 'no baseline', 'local edits', 'edit during download', 'deleted', 'newer index', 'same-time index', 'changed metadata', 'wrong extension']) {
    const { e, task, setBody } = setup()
    if (scenario === 'different body') setBody('unknown cloud body')
    if (scenario === 'no baseline') task.cachedEntry = undefined
    if (scenario === 'local edits') task.cachedEntry = { ...entry, h: markdownHash('old') }
    if (scenario === 'edit during download') e.storage.getNoteById = async () => ({ ...local, content: 'new local edit' })
    if (scenario === 'deleted') task.cachedEntry = { ...entry, d: 1 }
    if (scenario === 'newer index') task.remoteEntry = { ...remote, t: entry.t + 1 }
    if (scenario === 'same-time index') task.remoteEntry = { ...remote, t: entry.t }
    if (scenario === 'changed metadata') task.localEntry = { ...entry, meta: { ...entry.meta, extra: 'new source' } }
    if (scenario === 'wrong extension') task.remoteEntry = { ...remote, ext: '.wb', meta: { ...remote.meta, note_type: 'markdown' } }
    await assert.rejects(e.executeDownload(task), /云端正文与同步索引不一致/, scenario)
    assert.equal(task.repairedEntry, undefined)
  }
})

test('索引第 11 项损坏也必须拒绝', () => {
  const manifest = { version: 3, files: {} }
  for (let n = 0; n < 11; n++) manifest.files[n] = { h: 'hash', t: 1, d: 0 }
  assert.equal(engine().isValidManifest(manifest), true)
  manifest.files[10].t = NaN
  assert.equal(engine().isValidManifest(manifest), false)
})

test('恢复缺失索引：已发布的墓碑不校验正文，新墓碑接受基线正文，活跃笔记必须逐字匹配', async () => {
  const hash = require('../../electron/services/sync/utils/hash')
  const { noteHash } = require('../../electron/services/nativeCore')
  const markdownHash = content => noteHash('markdown', '', content)
  const md = content => ({ h: markdownHash(content), t: 1, d: 0, ext: '.md' })
  const bodies = { 'old-tomb': 'stale body never uploaded', 'new-tomb': 'base body', active: 'active body' }
  const base = { version: 3, files: {
    'old-tomb': { ...md('local body before delete'), d: 1 },
    'new-tomb': md('base body'),
    active: md('active body'),
    global_todos: { h: hash.calculateTodosHash([]), t: 1, d: 0, ext: '.json' },
    global_settings: { h: hash.calculateSettingsHash({}), t: 1, d: 0, ext: '.json' },
  } }
  const recovery = { version: 3, files: { ...base.files, 'new-tomb': { ...md('local edited then deleted'), d: 1, t: 2 } } }
  const run = async (mutate: (files: any) => void = () => {}) => {
    const e = engine()
    e.config.rootPath = '/Flota/'
    e.storage = {
      calculateNoteHash: note => markdownHash(note.content),
      calculateTodosHash: hash.calculateTodosHash, calculateSettingsHash: hash.calculateSettingsHash,
    }
    const uploads = []
    let saved
    e.saveLocalManifest = value => { saved = value }
    const files = { ...bodies }
    mutate(files)
    e.client = {
      list: async () => Object.keys(files).map(id => ({ href: `/Flota/notes/${id}.md`, isDirectory: false })),
      downloadText: async p => { const id = p.split('/').pop().replace('.md', ''); if (!(id in files)) throw new Error('WebDAV 资源不存在'); return files[id] },
      downloadJson: async p => p.endsWith('todos.json') ? [] : {},
      exists: async () => false,
      publishJson: async (p, data) => { uploads.push(p); return data },
    }
    const pending = { ...recovery, _pendingCommit: true, _pendingBase: base, _pendingLocalCache: recovery, _pendingPreviousCache: base }
    const manifest = await e.restoreMissingManifest(pending)
    return { manifest, uploads, saved }
  }
  const ok = await run()
  assert.deepEqual(ok.uploads, ['/Flota/manifest.json'])
  assert.deepEqual(JSON.parse(JSON.stringify(ok.manifest)), recovery)
  assert.deepEqual(JSON.parse(JSON.stringify(ok.saved)), recovery)
  await assert.rejects(run(files => { files.active = 'someone else wrote this' }), /active\.md 与待提交快照不同/)
  await assert.rejects(run(files => { files['new-tomb'] = 'someone else wrote this' }), /new-tomb\.md 与待提交快照不同/)
  await assert.rejects(run(files => { delete files.active }), /active\.md 与待提交快照不同/)
  await assert.rejects(run(files => { files.extra = 'unknown' }), /云端笔记列表/)
})

test('中断恢复先验证正文；已提交的索引不重复上传，正文变化时放弃重放', async () => {
  const { noteHash } = require('../../electron/services/nativeCore')
  const markdownHash = content => noteHash('markdown', '', content)
  const base = { version: 3, files: { note: { h: markdownHash('old'), t: 1, d: 0, ext: '.md' } } }
  const recovery = { version: 3, files: { note: { ...base.files.note, h: markdownHash('new'), t: 2 } } }
  for (const scenario of ['unchanged body', 'changed body', 'already committed', 'network failure']) {
    const e = engine()
    let cache = { ...recovery, _pendingCommit: true, _pendingBase: base, _pendingLocalCache: recovery, _pendingPreviousCache: base }
    let uploads = 0, reads = 0
    e.config.rootPath = '/Flota/'
    e._bootstrapManifest = scenario === 'already committed' ? recovery : base
    e.loadLocalManifest = () => cache
    e.saveLocalManifest = value => { cache = value }
    e.storage = { calculateNoteHash: note => markdownHash(note.content) }
    e.generateManifest = async () => recovery
    e.computeSyncTasks = async () => []
    e.client = {
      downloadText: async () => {
        reads++
        if (scenario === 'network failure') throw new Error('offline')
        return scenario === 'changed body' ? 'another device body' : 'new'
      },
      publishJson: async () => { uploads++ },
    }
    if (scenario === 'network failure') {
      await assert.rejects(e.scanAndDiff(), /offline/)
      assert.equal(cache._pendingCommit, true)
    } else {
      const result = await e.scanAndDiff()
      assert.deepEqual(JSON.parse(JSON.stringify(result.remoteManifest)), scenario === 'changed body' ? base : recovery)
      assert.deepEqual(JSON.parse(JSON.stringify(cache)), scenario === 'changed body' ? base : recovery)
    }
    assert.equal(uploads, scenario === 'unchanged body' ? 1 : 0)
    assert.equal(reads, scenario === 'already committed' ? 0 : 1)
  }
})

test('本地索引写失败不能吞掉；保留旧索引', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-manifest-test-'))
  try {
    const e = engine()
    e.localManifestPath = path.join(dir, 'manifest.json')
    e.saveLocalManifest({ version: 3, files: {} })
    const before = fs.readFileSync(e.localManifestPath, 'utf8')
    const invalid: any = { version: 3, files: {} }; invalid.files.self = invalid
    assert.throws(() => e.saveLocalManifest(invalid), /circular/i)
    assert.equal(fs.readFileSync(e.localManifestPath, 'utf8'), before)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('类型转换上传失败仍保留旧文件', async () => {
  const e = engine()
  let deleted = false
  e.client = { delete: async () => { deleted = true }, uploadText: async () => { throw new Error('offline') } }
  await assert.rejects(e.executeUpload({ fileId: 'note', oldRemotePath: 'note.md', remotePath: 'note.wb', data: { content: '{}' } }), /offline/)
  assert.equal(deleted, false)
})

test('资源失败时先持久化补传义务再更新正文，资源与正文分别推进', async () => {
  const e = engine()
  const events = []
  e.config.syncCategories = ['images']
  e.client = { downloadText: async () => 'new text' }
  e.storage = { upsertNote: async () => events.push('body') }
  e.downloadNoteImages = async () => { throw new Error('image missing') }
  e.loadPendingAssets = () => ({})
  e.savePendingAssets = pending => { assert.equal(JSON.stringify(pending.note), '["images"]'); events.push('retry-record') }
  const task: any = { fileId: 'note', operation: 'download', remotePath: 'note.md', remoteEntry: { ext: '.md' } }
  const result = await e.executeTasks([task])
  assert.deepEqual(events, ['retry-record', 'body'])
  assert.equal(result.success, false)
  assert.equal(result.downloaded, 1)
  assert.equal(result.successfulTaskKeys.length, 1)
  assert.match(task.assetError, /image missing/)
  e.savePendingAssets = () => { throw new Error('disk full') }
  events.length = 0
  await assert.rejects(e.executeDownload(task), /disk full/)
  assert.deepEqual(events, [])
})

const daoContext = { module: { exports: {} as any }, require: context.require }
vm.runInNewContext(fs.readFileSync('electron/dao/NoteDAO.js', 'utf8'), daoContext)
test('元数据循环引用序列化失败不能清空旧值或插入半条记录', () => {
  const dao = Object.create(daoContext.module.exports.prototype)
  let writes = 0
  dao.getDB = () => ({ transaction: fn => fn, prepare() { writes++; throw new Error('不应执行 SQL') } })
  const circular: any = {}; circular.self = circular
  assert.throws(() => dao.create({ title: 'test', meta: circular }), /circular/i)
  assert.throws(() => dao.update(1, { content: 'new', meta: circular }), /circular/i)
  assert.equal(writes, 0)
})

test('完整下载失败必须返回失败状态而非成功', async () => {
  const e = engine()
  e.executeDownload = async () => { throw new Error('asset missing') }
  const result = await e.executeTasks([{ operation: 'download', fileId: 'note' }])
  assert.equal(result.errors, 1)
  assert.equal(result.success, false)
  assert.equal(result.successfulTaskKeys.length, 0)
})


test('图片响应为空以及附件网络失败都必须保留重试机会', async () => {
  const e = engine()
  e.config.rootPath = '/Flota/'
  e.extractImageReferences = () => ['flota-test-nonexistent-image.png']
  e.extractAttachmentReferences = () => ['flota-test-nonexistent-attachment.pdf']
  e.client = { downloadBinary: async () => null }
  await assert.rejects(e.downloadNoteImages('content', 'markdown'), /图片下载不完整/)
  e.client.downloadBinary = async () => { throw new Error('offline') }
  await assert.rejects(e.downloadNoteAttachments('content', 'markdown'), /offline/)
})

test('上传依赖图片失败时不能先覆盖云端正文', async () => {
  const e = engine()
  e.config.syncCategories = ['images']
  let wroteBody = false
  e.client = { uploadText: async () => { wroteBody = true } }
  e.uploadNoteImages = async () => { throw new Error('image failed') }
  await assert.rejects(e.executeUpload({ fileId: 'note', remotePath: 'note.md', data: { content: 'new' } }), /image failed/)
  assert.equal(wroteBody, false)
})


test('启动检查的网络或权限错误不触发云端初始化', async () => {
  for (const message of ['WebDAV 服务器错误 (503)', 'WebDAV 权限不足', '解析 JSON 失败']) {
    const e = engine()
    let initialized = false
    e.config.rootPath = '/Flota/'
    e.client = { downloadJson: async () => { throw new Error(message) } }
    e.initializeCleanSlate = async () => { initialized = true }
    await assert.rejects(e.bootstrap(), new RegExp(message.replace(/[()]/g, '.')))
    assert.equal(initialized, false)
  }
})

test('真实客户端的 404 文案触发初始化且正常快照只读一次', async () => {
  const e = engine()
  e.config.rootPath = '/Flota/'
  e.loadLocalManifest = () => null
  e.client = { downloadJson: async () => { throw new Error('WebDAV 资源不存在 /Flota/manifest.json') } }
  e.initializeCleanSlate = async () => 'initialized'
  assert.equal(await e.bootstrap(), 'initialized')
  const manifest = { version: 3, files: {} }
  e.client.downloadJson = async () => manifest
  assert.equal(await e.bootstrap(), true)
  assert.equal(e._bootstrapManifest, manifest)
})


test('待办合并下载失败不得上传本地列表', async () => {
  const e = engine()
  let uploaded = false
  e.client = { downloadJson: async () => { throw new Error('offline') }, publishJson: async () => { uploaded = true } }
  e.storage = { getAllTodos: async () => ({}) }
  await assert.rejects(e.executeMergeTodos({ remotePath: 'todos.json' }), /offline/)
  assert.equal(uploaded, false)
})

test('远端集合缺少本地待办不是删除凭证', async () => {
  const e = engine()
  let deleted = false
  e.client = { downloadJson: async () => [{ id: 'remote', content: 'remote', updated_at: 1 }] }
  e.storage = {
    applyTodos: () => {},
    getAllTodos: async () => ({ local: { id: 'local' } }),
    softDeleteTodo: async () => { deleted = true },
  }
  await e.executeDownload({ fileId: 'global_todos', remotePath: 'todos.json' })
  assert.equal(deleted, false)
})

test('待办后部含无效记录时整批不写入，设置 null 不能当空对象', async () => {
  const e = engine()
  let writes = 0
  e.storage = { applyTodos() { writes++ }, updateSettings() { writes++ } }
  e.client = { downloadJson: async () => [{ id: 'good', content: 'ok' }, null] }
  await assert.rejects(e.executeDownload({ fileId: 'global_todos' }), /ID/)
  e.client.downloadJson = async () => null
  await assert.rejects(e.executeDownload({ fileId: 'global_settings' }), /对象/)
  assert.equal(writes, 0)
})

const widgetContext = { module: { exports: {} as any }, require: context.require }
vm.runInNewContext(fs.readFileSync('electron/services/sync/WidgetSync.js', 'utf8'), widgetContext)
test('损坏组件索引不能按空云端处理', async () => {
  const e = Object.create(widgetContext.module.exports.prototype)
  e.client = { downloadJson: async () => ({}) }
  await assert.rejects(e.loadRemoteManifest(), /索引格式异常/)
})


const widgetDataSync = records => {
  const files = new Map()
  const e = Object.create(widgetContext.module.exports.prototype)
  e.dir = 'widgets/v2/'
  e.hash = value => require('node:crypto').createHash('md5').update(JSON.stringify(value)).digest('hex')
  e.prepareUpload = async () => {}
  e.dao = { exportForSync: () => records, mergeFromSync: () => 0 }
  e.client = {
    uploadJson: async (path, value) => { files.set(path, JSON.parse(JSON.stringify(value))) },
    downloadJson: async path => {
      if (!files.has(path)) throw new Error('404 Not Found')
      return files.get(path)
    },
  }
  return { e, files }
}
const widgetRecord = { id: 'r1', collection: 'habits', fields: { n: 1 }, updated_at: 1 }

test('组件数据为空时也要上传数据文件，索引里的指纹必须有对应文件', async () => {
  const records = []
  const { e, files } = widgetDataSync(records)
  const dh = await e.syncData('a', undefined, { uploaded: 0 })
  assert.equal(files.get('widgets/v2/data/a.json')?.records.length, 0)
  records.push(widgetRecord)
  await e.syncData('a', { dh }, { uploaded: 0 })
  assert.equal(files.get('widgets/v2/data/a.json').records.length, 1)
})

test('旧版本留下的“空指纹但没有数据文件”索引可以继续同步', async () => {
  const records = []
  const { e, files } = widgetDataSync(records)
  const emptyHash = e.hash([])
  assert.equal(await e.syncData('a', { dh: emptyHash }, { uploaded: 0 }), emptyHash)
  records.push(widgetRecord)
  const dh = await e.syncData('a', { dh: emptyHash }, { uploaded: 0 })
  assert.equal(dh, e.hash(records))
  assert.equal(files.get('widgets/v2/data/a.json').records.length, 1)
})

test('待办合并索引使用实际上传快照，不读取上传后的新编辑', async () => {
  const e = engine()
  const uploaded = [{ id: 'todo', content: 'uploaded', updated_at: 1000 }]
  const remote = { version: 3, files: {} }
  const task = { fileId: 'global_todos', operation: 'merge-todos', uploadedTodos: uploaded }
  let manifest
  e.config.rootPath = '/Flota/'
  e.loadLocalManifest = () => remote
  e.saveLocalManifest = () => {}
  e.client = { publishJson: async (_, value) => { manifest = value } }
  e.storage = {
    getAllTodos: async () => { throw new Error('不能用实时数据库代替上传快照') },
    parseTimestamp: value => value,
    calculateTodosHash: value => JSON.stringify(value),
  }
  await e.commit(remote, remote, [task], { successfulTaskKeys: ['global_todos:merge-todos'] })
  assert.equal(manifest.files.global_todos.h, JSON.stringify(uploaded))
})


test('活跃进程的锁超过十分钟仍不可抢占，旧 owner 不可释放新锁', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-lock-'))
  try {
    const a = engine(), b = engine()
    a.storage = b.storage = { withSyncLockTransaction: callback => callback() }
    a.lockFilePath = b.lockFilePath = path.join(dir, 'sync.lock')
    a.acquireSyncLock()
    const owner = JSON.parse(fs.readFileSync(a.lockFilePath, 'utf8'))
    owner.startedAt = 1
    fs.writeFileSync(a.lockFilePath, JSON.stringify(owner))
    assert.throws(() => b.acquireSyncLock(), /进行中/)
    fs.writeFileSync(a.lockFilePath, JSON.stringify({ ...owner, token: 'replacement' }))
    a.releaseSyncLock()
    assert.equal(JSON.parse(fs.readFileSync(a.lockFilePath, 'utf8')).token, 'replacement')
    a.isSyncing = true; a._syncStartedAt = 1
    await assert.rejects(a.performSync(), /进行中/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('全量检查只失效本地正文缓存，不能删除云端索引或三向基线', async () => {
  const e = engine()
  let invalidated = false, full = false
  e.storage = { invalidateNoteCache() { invalidated = true } }
  e.client = { delete() { throw new Error('不能删除云端数据') } }
  e.performSync = async force => { full = force; return { success: true } }
  assert.equal((await e.forceFullSync()).success, true)
  assert.equal(invalidated && full, true)
})

test('资源补传仅重试尚未完成的启用类别，完成后不再扫描', async () => {
  const e = engine()
  let pending = { board: ['images', 'attachments'] }, imageCalls = 0, attachmentCalls = 0
  e.config.syncCategories = ['notes', 'images']
  e.storage = { getNoteById: async () => ({ content: '{}', note_type: 'whiteboard' }) }
  e.loadPendingAssets = () => pending
  e.savePendingAssets = value => { pending = value }
  e.getPendingAssetsPath = () => '/not-present-flota-test'
  e.downloadNoteImages = async () => { imageCalls++ }
  e.downloadNoteAttachments = async () => { attachmentCalls++ }
  await e.retryPendingAssets()
  assert.equal(JSON.stringify(pending.board), '["attachments"]')
  await e.retryPendingAssets()
  assert.equal(imageCalls, 1)
  e.config.syncCategories.push('attachments')
  await e.retryPendingAssets()
  assert.equal(attachmentCalls, 1)
  assert.equal(Object.keys(pending).length, 0)
})

test('正文已上传而索引未提交时可幂等重试，其他正文仍拒绝覆盖', async () => {
  const e = engine()
  e._lastRemoteManifest = { files: { note: { ext: '.md', h: 'a'.repeat(32) } } }
  e.storage = { calculateNoteHash: () => 'b'.repeat(32) }
  let records = {}
  e.loadUnknownBodies = () => records
  e.saveUnknownBodies = value => { records = value }
  let current = 'my new body', uploads = 0
  e.client = {
    prepareWrite: async (_path, validate) => { if (!validate(current)) throw new Error('body conflict') },
    uploadText: async () => { uploads++ },
  }
  const task = { fileId: 'note', remotePath: 'note.md', data: { content: 'my new body' } }
  await e.executeUpload(task)
  assert.equal(uploads, 1)
  current = 'another device body'
  await assert.rejects(e.executeUpload(task), /body conflict/)
  assert.equal(uploads, 1)
})

test('释放同步锁临时失败后保留 owner 凭据，下一次可重试', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-lock-retry-'))
  try {
    const e = engine(); let busy = false
    e.storage = { withSyncLockTransaction(callback) { if (busy) throw new Error('SQLITE_BUSY'); return callback() } }
    e.lockFilePath = path.join(dir, 'sync.lock')
    e.acquireSyncLock(); const token = e._syncLockToken
    busy = true; e.releaseSyncLock()
    assert.equal(e._syncLockToken, token)
    busy = false; e.acquireSyncLock()
    assert.notEqual(e._syncLockToken, token)
    e.releaseSyncLock(); assert.equal(fs.existsSync(e.lockFilePath), false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('置顶、改标签和重复保存保留笔记时间，正文修改才更新', () => {
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, content TEXT, tags TEXT,
      is_pinned INTEGER, is_deleted INTEGER, created_at TEXT, updated_at TEXT);
      INSERT INTO notes VALUES (1, '日记', '原文', '', 0, 0, '2020-01-01', '2021-02-03')`)
    const dao = Object.assign(Object.create(daoContext.module.exports.prototype), {
      getDB: () => ({ prepare: sql => db.prepare(sql), transaction: fn => fn }),
      changeLog: { logChange() {} }, syncTagUsage() {},
    })
    dao.togglePin(1)
    dao.update(1, { is_pinned: 0, tags: '收件箱' })
    dao.update(1, { title: '日记', content: '原文' })
    assert.equal(dao.findById(1).updated_at, '2021-02-03')
    dao.update(1, { content: '今天写的内容' })
    assert.notEqual(dao.findById(1).updated_at, '2021-02-03')
    assert.equal(dao.findById(1).created_at, '2020-01-01')
  } finally {
    db.close()
  }
})

const metaEntry = (meta, extra = {}) => ({ h: 'same', t: 1000, d: 0, ext: '.md', ...extra,
  meta: { title: '旧标题', tags: '', category: 'default', is_pinned: 0, is_favorite: 0, note_type: 'markdown', ...meta } })
const decide = async (local, remote, cached) => {
  const e = engine()
  e.getLocalData = () => ({ content: '正文' })
  e.getRemotePath = () => 'note.md'
  e.storage = { noteDAO: { protectConflict() {} } }
  e.client = { downloadText: async () => '远端正文' }
  e.matchesNoteHash = () => true
  e.config.syncCategories = ['notes']
  const [task] = await e.computeSyncTasks(
    { files: { note: remote } }, { files: { note: cached } }, { files: { note: local } }, { localNotes: {} },
  )
  return task
}
const fields = meta => [meta.title, meta.tags]

test('两端分别改标题和标签时按字段合并，不整体覆盖', async () => {
  const cached = metaEntry({})
  for (const [localT, remoteT] of [[2000, 3000], [3000, 2000]]) {
    const local = metaEntry({ tags: '本机标签' }, { t: localT })
    const remote = metaEntry({ title: '远端标题' }, { t: remoteT })
    const task = await decide(local, remote, cached)
    assert.equal(task.operation, 'upload')
    assert.deepEqual(fields(task.adoptRemoteMeta), ['远端标题', '本机标签'])
  }
})

test('远端改了正文和标题、本机只改标签时下载正文并保留本机标签', async () => {
  const task = await decide(metaEntry({ tags: '本机标签' }, { t: 2000 }),
    metaEntry({ title: '远端标题' }, { h: 'remote', t: 3000 }), metaEntry({}))
  assert.equal(task.operation, 'download')
  assert.deepEqual(fields(task.mergedMeta), ['远端标题', '本机标签'])
})

test('本机改了正文和标签、远端只改标题时上传正文并沿用远端标题', async () => {
  const task = await decide(metaEntry({ tags: '本机标签' }, { h: 'local', t: 3000 }),
    metaEntry({ title: '远端标题' }, { t: 2000 }), metaEntry({}))
  assert.equal(task.operation, 'upload')
  assert.deepEqual(fields(task.adoptRemoteMeta), ['远端标题', '本机标签'])
})

test('两端正文都改了时，元数据仍按字段合并', async () => {
  const task = await decide(metaEntry({ tags: '本机标签' }, { h: 'local', t: 2000 }),
    metaEntry({ title: '远端标题' }, { h: 'remote', t: 3000 }), metaEntry({}))
  assert.equal(task.operation, 'download')
  assert.deepEqual(fields(task.mergedMeta), ['远端标题', '本机标签'])
})

test('旧格式设置整体写入时，值没变的键保留原时间戳', async () => {
  const { DatabaseSync } = require('node:sqlite')
  const adapterContext = { module: { exports: {} as any }, Buffer, console, process,
    require(name) {
      if (name === './syncSettingsPolicy' || name.endsWith('syncSettingsPolicy')) return require('../../electron/services/sync/syncSettingsPolicy')
      if (name.endsWith('mainTr')) return require('../../electron/utils/mainTr')
      if (name.startsWith('.')) return {}
      return require(name)
    },
  }
  vm.runInNewContext(fs.readFileSync('electron/services/sync/StorageAdapter.js', 'utf8'), adapterContext)
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, type TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
      INSERT INTO settings VALUES ('theme', 'dark', 'string', '2021-02-03 00:00:00'), ('language', 'zh-CN', 'string', '2021-02-03 00:00:00')`)
    const adapter = Object.assign(Object.create(adapterContext.module.exports.prototype), {
      db: { prepare: sql => db.prepare(sql), transaction: fn => fn },
      serializeSettingValue: value => ({ serialized: String(value), type: 'string' }),
    })
    await adapter.updateSettings({ theme: 'dark', language: 'en-US' })
    const at = key => db.prepare('SELECT updated_at FROM settings WHERE key = ?').get(key).updated_at
    assert.equal(at('theme'), '2021-02-03 00:00:00')
    assert.notEqual(at('language'), '2021-02-03 00:00:00')
  } finally {
    db.close()
  }
})

test('重复待办两端各勾一天，合并后两天都在，并写回本机', () => {
  const e = engine()
  e.storage = { parseTimestamp: value => Date.parse(value) }
  const todo = (days, updated_at) => ({ id: 'r', content: '浇花', repeat_type: 'daily', completions: JSON.stringify(days), updated_at })
  for (const [localAt, remoteAt] of [['2026-05-02T00:00:00Z', '2026-05-01T00:00:00Z'], ['2026-05-01T00:00:00Z', '2026-05-02T00:00:00Z']]) {
    const { byId, changed } = e.mergeTodoLists([todo(['2026-05-01'], localAt)], [todo(['2026-05-02'], remoteAt)])
    assert.deepEqual(JSON.parse(byId.get('r').completions), ['2026-05-01', '2026-05-02'])
    assert.equal(changed.length, 1)
    assert.equal(changed[0], byId.get('r'))
  }
  const same = todo(['2026-05-01'], '2026-05-02T00:00:00Z')
  assert.equal(e.mergeTodoLists([same], [todo(['2026-05-01'], '2026-05-01T00:00:00Z')]).changed.length, 0)
})

test('跳出数据目录的资源引用不参与同步', async () => {
  const e = engine()
  const markdown = [
    '![好图](images/a b.png)', '![越界](images/../../secret.png)', '<img src="images/whiteboard/../../x.png">',
    '[文件](attachments/ok.pdf)', '[越界](attachments/../../../.ssh/id_rsa)', '![录音](audio/..\\..\\x.m4a)',
  ].join('\n')
  assert.deepEqual(await e.extractImageReferences(markdown, 'markdown'), ['images/a b.png'])
  assert.deepEqual(await e.extractAttachmentReferences(markdown, 'markdown'), ['attachments/ok.pdf'])
  const board = JSON.stringify({ fileMap: { a: 'ok.png', b: '../secret.png', c: { fileName: '..' } } })
  assert.deepEqual(await e.extractImageReferences(board, 'whiteboard'), ['images/whiteboard/ok.png'])
})

test('上传期间用户刚改的标题不会被合并结果写回旧值', async () => {
  const e = engine()
  const snapshot = { title: 'base', tags: 'local', category: 'default', is_pinned: 0, is_favorite: 0, content: '正文', note_type: 'markdown' }
  let current = { ...snapshot }
  e.client = { uploadText: async () => { current = { ...current, title: '新标题' } } }
  e.storage = {
    getNoteById: async () => current,
    updateNoteMeta: async (_id, patch) => { current = { ...current, ...patch } },
  }
  const task = { fileId: 'note', operation: 'upload', remotePath: 'note.md', data: snapshot, localEntry: metaEntry({ title: 'base', tags: 'local' }),
    adoptRemoteMeta: { title: 'base', tags: 'local', category: 'remote', is_pinned: 0, is_favorite: 0 } }
  await e.executeUpload(task)
  assert.equal(current.title, '新标题')
  assert.equal(current.category, 'remote')
})

test('valid unknown whiteboard body is protected before upload after ten minutes', async () => {
  const e = engine()
  const remote = { ext: '.wb', h: 'a'.repeat(32), t: 1 }
  const task = { fileId: 'board', remotePath: 'board.wb',
    data: { note_type: 'whiteboard', content: '{"elements":[{"id":"local"}]}' } }
  let records: Record<string, any> = {}
  e._lastRemoteManifest = { files: { board: remote } }
  e.loadUnknownBodies = () => records
  e.saveUnknownBodies = value => { records = value }
  e.syncWhiteboardPreview = async () => {}
  const writes = []
  e.storage = { noteDAO: { protectConflict: async (id, local, copy, copyId) => {
    assert.equal(id, task.fileId)
    assert.equal(local, task.data)
    assert.equal(copy.note_type, 'whiteboard')
    assert.equal(copy.content, body)
    assert.match(copyId, /^conflict-/)
    writes.push('copy')
  } } }
  let body
  e.client = {
    prepareWrite: async (_path, validate) => { if (!validate(body)) throw new Error('body conflict') },
    uploadText: async (_path, content) => { assert.equal(content, task.data.content); writes.push('upload') },
  }
  for (body of ['not JSON', '{"elements":{}}', 'null']) {
    await assert.rejects(e.executeUpload(task), /body conflict/)
    assert.equal(records.board, undefined)
  }
  body = '{"elements":[{"id":"remote"}]}'
  await assert.rejects(e.executeUpload(task), /body conflict/)
  assert.ok(records.board)
  assert.deepEqual(writes, [])
  records.board.firstSeen -= 10 * 60 * 1000
  await e.executeUpload(task)
  assert.deepEqual(writes, ['copy', 'upload'])
})

test('widget manifest can publish after an interrupted upload when remote code is identical', async () => {
  const { e } = widgetDataSync([])
  const widget = { id: 'a', name: 'Widget', code: '<p>new</p>', updatedAt: 2 }
  const cached = e.widgetEntry({ ...widget, code: '<p>old</p>', updatedAt: 1 })
  const manifest = { widgets: { a: cached }, instances: {} }
  e.loadRemoteManifest = async () => manifest
  e.loadCache = () => manifest
  e.saveCache = () => {}
  e.log = () => {}
  e.dao = { listWidgets: () => [widget], listAllInstances: () => [], getWidget: () => widget }
  let body = '<p>someone else</p>'
  const published = []
  e.client = {
    prepareWrite: async (_path, validate) => { if (!validate(body)) throw new Error('body conflict') },
    uploadText: async () => assert.fail('the identical body is already uploaded'),
    publishJson: async (_path, value) => published.push(value),
  }
  assert.equal((await e.run()).errors, 1)
  assert.deepEqual(published.at(-1)?.widgets.a, cached)
  published.length = 0
  body = widget.code
  const stats = await e.run()
  assert.equal(stats.errors, 0)
  assert.equal(stats.uploaded, 1)
  assert.equal(published.length, 1)
  assert.deepEqual(published[0].widgets.a, e.widgetEntry(widget))
})

test('recording sync counts successful entries after a bad revision and reports the failed entry', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flota-recording-sync-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const { createStore } = require('../../electron/services/recordings')
  recordingsStore = createStore(root)
  fs.mkdirSync(path.join(root, 'audio'))
  fs.writeFileSync(path.join(root, 'audio', 'second.mp3'), '')
  recordingsStore.save('audio/second.mp3', { text: 'new transcript' })
  const revision = '1760000000000-00000000-0000-0000-0000-000000000001'
  const e = engine()
  e.config = { syncCategories: ['notes', 'attachments'], rootPath: '/remote/' }
  e.storage = { getContentsWithAudio: () => ['![bad](audio/first.mp3)', '![good](audio/second.mp3)'] }
  const uploads = []
  e.client = {
    exists: async () => true,
    list: async () => [{ href: 'first.mp3.' + revision + '.json' }],
    downloadJson: async () => ({ revision: 'wrong revision' }),
    uploadJson: async (_path, doc) => uploads.push(doc.audio),
  }
  const result = { uploaded: 1, downloaded: 2, errors: 1, errorDetails: ['previous issue'] }
  await e.syncRecordings(result)
  assert.deepEqual(uploads, ['audio/second.mp3'])
  assert.equal(result.uploaded, 2)
  assert.equal(result.downloaded, 2)
  assert.equal(result.errors, 2)
  assert.equal(result.errorDetails[0], 'previous issue')
  assert.match(result.errorDetails[1], /first\.mp3/)
})
