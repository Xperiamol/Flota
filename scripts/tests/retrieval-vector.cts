const assert = require('node:assert/strict')
const Database = require('better-sqlite3')
const { EventEmitter } = require('node:events')
const { VectorIndex, quantizeVector } = require('../../electron/services/nativeCore')
const { createRetrievalStore } = require('../../electron/services/retrieval/store')
const { createRetrievalService } = require('../../electron/services/retrieval/service')
const { createEmbedder } = require('../../electron/services/embedding/embedderClient')

const a = Float32Array.of(1, 0)
const b = Float32Array.of(0, 1)
const db = new Database(':memory:')
db.exec('CREATE TABLE notes(id INTEGER PRIMARY KEY, title TEXT, content TEXT, sync_id TEXT UNIQUE, note_type TEXT, is_deleted INTEGER DEFAULT 0)')
const store = createRetrievalStore(db)
const insert = db.prepare('INSERT INTO notes(id, title, content) VALUES (?, ?, ?)')

const count = () => db.prepare('SELECT count(*) FROM retrieval_vectors').pluck().get()
const semantic = (vector, model = 'a') => store.semantic(model, vector).map(hit => Number(hit.localNoteId))
const pending = (model = 'a') => store.pendingVectors(model, 8).find(row => row.bodyText)
const save = (row, vector, model = 'a') => store.saveVectors(model, [{ ...row, vector: quantizeVector(vector) }])

async function testStore() {
  assert.equal(quantizeVector(Float32Array.of(0, 0)), null)
  const index = new VectorIndex(2)
  assert.throws(() => index.insert([1], Buffer.alloc(1)))
  assert.equal(index.size, 0)

  insert.run(1, '交通', '乘地铁去大学')
  store.install()
  db.prepare('INSERT INTO retrieval_vectors VALUES (?, ?, ?)').run(200, 'a', quantizeVector(a))
  store.install()
  assert.equal(count(), 0)
  await store.drain()
  const old = pending()
  assert.deepEqual(save(old, a), [old.id])
  assert.deepEqual(semantic(a), [1])
  assert.deepEqual(semantic(b), [])
  assert.deepEqual(store.search('遛狗'), [])
  assert.equal(store.search('遛狗', { vector: store.semantic('a', a) })[0].noteId, 1)

  const clear = () => {
    assert.equal(count(), 0)
    assert.deepEqual(semantic(a), [])
  }
  const edit = db.prepare('UPDATE notes SET content = ? WHERE id = 1')
  edit.run('改乘公交')
  assert.equal(count(), 0)
  await store.drain()
  const fresh = pending()
  assert.equal(fresh.id, old.id)
  clear()
  assert.deepEqual(save(old, a), [])
  assert.deepEqual(save(fresh, b), [fresh.id])
  assert.deepEqual(semantic(b), [1])
  assert.deepEqual(save(pending('b'), a, 'b'), [fresh.id])
  assert.deepEqual(semantic(b), [])
  assert.deepEqual(semantic(a, 'b'), [1])
  assert.deepEqual(save(pending(), a), [fresh.id])
  assert.deepEqual(semantic(a, 'b'), [])
  assert.deepEqual(semantic(a), [1])

  edit.run('FLOTA-LOCK-1:private')
  clear()
  assert.deepEqual(save(fresh, a), [])
  await store.drain()
  assert.equal(pending(), undefined)
  edit.run('公开笔记')
  await store.drain()
  save(pending(), a)
  assert.deepEqual(semantic(a), [1])
  db.exec('UPDATE notes SET is_deleted = 1 WHERE id = 1')
  clear()
  db.exec('UPDATE notes SET is_deleted = 0 WHERE id = 1')
  await store.drain()
  save(pending(), a)
  assert.deepEqual(semantic(a), [1])
  db.exec('DELETE FROM notes WHERE id = 1')
  clear()
}

async function testService() {
  let nextTimer
  let provider
  let enabled = true
  const service = createRetrievalService({
    getDb: () => db, isEnabled: () => enabled, embedder: () => provider,
    recordings: { forNote: () => [], subscribe: () => () => {} },
    setIntervalFn: () => 1, clearIntervalFn: () => {},
    setTimeoutFn: (run, delay) => { nextTimer = { run, delay }; return 2 },
    clearTimeoutFn: () => { nextTimer = null }
  })
  insert.run(1, '公交', '早上到大学')
  service.start()
  await store.drain()
  const lexical = service.search('公交')
  assert.equal(lexical.length, 1)
  assert.deepEqual(await service.searchHybrid('公交'), lexical)
  provider = { model: 'a', embed: () => { throw new Error('failed') } }
  assert.deepEqual(await service.searchHybrid('公交'), lexical)
  provider.embed = () => new Promise(() => {})
  assert.deepEqual(await service.searchHybrid('公交', { timeoutMs: 1 }), lexical)

  const requests = []
  provider.embed = async (text, options) => { requests.push([text, options]); return a }
  assert.equal(nextTimer.delay, 30_000)
  await nextTimer.run()
  assert.equal(nextTimer.delay, 300_000)
  assert.equal(count(), 2)
  assert.deepEqual(requests, [['公交\n', { background: true }], ['公交\n早上到大学', { background: true }]])
  assert.deepEqual(await service.related('一 '), [])
  assert.deepEqual(await service.related('学校'), [{ noteId: 1, similarity: 1 }])
  assert.deepEqual((await service.searchHybrid('学校')).map(hit => hit.noteId), [1])

  insert.run(2, '午餐', '下午去食堂')
  await store.drain()
  provider.embed = async () => {
    provider = { model: 'b', embed: async () => b }
    return a
  }
  await nextTimer.run()
  assert.equal(count(), 2)
  assert.deepEqual(await service.related('学校'), [])

  let resolve
  provider.embed = () => new Promise(r => { resolve = r })
  const running = nextTimer.run()
  await nextTimer.run()
  service.stop()
  assert.equal(nextTimer, null)
  resolve(a)
  await running
  assert.equal(count(), 2)
  enabled = false
  service.start()
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'retrieval_vectors'").get(), undefined)
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'retrieval_chunk_delete'").get(), undefined)
  service.stop()
}

async function testIdle() {
  for (const lastBackground of [true, false]) {
    const worker = new EventEmitter()
    const messages = []
    worker.postMessage = message => messages.push(message)
    let killed = false
    worker.kill = () => { killed = true }
    const embed = createEmbedder({}, { fork: () => worker, idleMs: 1000, loadIdleMs: 1 })
    const first = embed('first', {}, { background: !lastBackground })
    const last = embed('last', {}, { background: lastBackground })
    for (const { id } of messages.reverse()) worker.emit('message', { id, ok: true, data: a })
    await Promise.all([first, last])
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(killed, lastBackground)
    embed.dispose()
  }
}

;(async () => {
  await testStore()
  await testService()
  await testIdle()
  db.close()
  console.log('RESULT retrieval vector storage, hybrid search and worker lifecycle passed')
})().catch(error => {
  console.error('ERROR', error)
  process.exitCode = 1
})
