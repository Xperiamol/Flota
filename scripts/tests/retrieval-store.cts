const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const Database = require('better-sqlite3')
const AdmZip = require('adm-zip')
const { performance } = require('node:perf_hooks')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const { createRetrievalStore } = require('../../electron/services/retrieval/store')
const { createIndexer } = require('../../electron/services/retrieval/indexer')
const { indexField } = require('../../electron/services/nativeCore')

function fixtures(db) {
  const insert = db.prepare('INSERT INTO notes(title, content, sync_id) VALUES (?, ?, ?)')
  const update = db.prepare('UPDATE notes SET content = ? WHERE id = ?')
  return {
    add: (content, title = '标题', syncId = null) => Number(insert.run(title, content, syncId).lastInsertRowid),
    edit: (id, content) => update.run(content, id),
    deleted: (id, value) => db.prepare('UPDATE notes SET is_deleted = ? WHERE id = ?').run(value, id),
    drop: id => db.prepare('DELETE FROM notes WHERE id = ?').run(id),
    count: table => db.prepare(`SELECT count(*) FROM ${table}`).pluck().get()
  }
}

async function testStore(db, dbPath) {
  const { add, edit, deleted, drop, count } = fixtures(db)
  const id = add('坐地铁前往上海大学。', '出行', 'travel')
  let race
  const store = createRetrievalStore(db, {
    loadTranscripts(content) {
      if (race && content === 'outdated') {
        race = false
        edit(id, 'replacement')
      }
      if (content === 'bad transcript') throw new Error(content)
      return []
    }
  })
  const hits = query => store.search(query).map(result => result.noteId)
  const empty = () => {
    assert.equal(count('retrieval_chunks'), 0)
    assert.equal(count('retrieval_fts'), 0)
  }
  assert.deepEqual(store.install(), { queued: 1 })
  assert.deepEqual(store.install(), { queued: 1 })
  assert.deepEqual(await store.drain(), { processed: 1, remaining: 0 })
  assert.deepEqual(hits('上海'), [id])
  const [match] = store.search('上海')
  assert.equal(match.syncId, 'travel')
  assert.match(match.chunks[0].bodyText, /上海大学/)
  assert.equal(store.install().queued, 0)
  db.prepare('UPDATE notes SET is_pinned = 1 WHERE id = ?').run(id)
  assert.equal(count('retrieval_queue'), 0)
  edit(id, '改去北京大学。')
  empty()
  assert.deepEqual(hits('上海'), [])
  await store.drain()
  assert.deepEqual(hits('北京'), [id])

  const marker = 'zzretrievalsecretmarkerzz'
  const encoded = indexField(marker)
  const onDisk = () => [dbPath, dbPath + '-wal']
    .some(file => fs.existsSync(file) && fs.readFileSync(file).includes(encoded))
  edit(id, marker)
  await store.drain()
  db.pragma('wal_checkpoint(TRUNCATE)')
  assert.ok(onDisk())
  edit(id, 'FLOTA-LOCK-1:ciphertext')
  empty()
  assert.deepEqual(hits(marker), [])
  db.pragma('wal_checkpoint(TRUNCATE)')
  assert.equal(onDisk(), false)
  await store.drain()
  edit(id, 'flota-lock-1: allowed')
  await store.drain()
  assert.deepEqual(hits('allowed'), [id])
  deleted(id, 1)
  empty()
  assert.deepEqual(hits('allowed'), [])
  deleted(id, 0)
  await store.drain()
  assert.deepEqual(hits('allowed'), [id])

  db.prepare('INSERT OR REPLACE INTO notes(id, content, sync_id) VALUES (?, ?, ?)').run(id, 'replaced', 'travel')
  empty()
  assert.deepEqual(hits('allowed'), [])
  await store.drain()
  assert.deepEqual(hits('replaced'), [id])
  const otherId = Number(db.prepare('INSERT OR REPLACE INTO notes(content, sync_id) VALUES (?, ?)').run('displaced', 'travel').lastInsertRowid)
  empty()
  assert.deepEqual(hits('replaced'), [])
  await store.drain()
  assert.deepEqual(hits('displaced'), [otherId])
  drop(otherId)
  empty()
  assert.deepEqual(hits('displaced'), [])
  assert.equal(count('retrieval_queue'), 0)

  db.prepare('INSERT INTO notes(id, content) VALUES (?, ?)').run(id, 'outdated')
  race = true
  assert.deepEqual(await store.drain(), { processed: 0, remaining: 1 })
  assert.deepEqual(hits('outdated'), [])
  assert.deepEqual(await store.drain(), { processed: 1, remaining: 0 })
  assert.deepEqual(hits('replacement'), [id])
  db.exec('UPDATE retrieval_state SET rule_version = rule_version - 1')
  assert.deepEqual(store.install(), { queued: 1 })
  await store.drain()
  store.touch([id])
  assert.equal(count('retrieval_queue'), 1)
  await store.drain()

  const bad = add('bad transcript')
  const special = add('上海大学 speed plan 100% a_b \\ and target42')
  const decoy = add('speed 100x axb')
  const checkpointWarn = console.warn
  const warnings = []
  try {
    console.warn = (...args) => warnings.push(args)
    assert.deepEqual(await store.drain(), { processed: 3, remaining: 0 })
  } finally {
    console.warn = checkpointWarn
  }
  assert.equal(warnings.length, 1)
  assert.ok(!JSON.stringify(warnings).includes('bad transcript'))
  assert.deepEqual(hits('"上海大学"'), [special])
  assert.deepEqual(hits('上'), [special])
  assert.deepEqual(hits('%'), [special])
  assert.deepEqual(hits('_'), [special])
  assert.deepEqual(hits('\\'), [special])
  assert.deepEqual(hits('speed plan kiwi pear grape peach'), [special])
  assert.deepEqual(hits('speed speed kiwi pear grape peach plum'), [])
  assert.deepEqual(hits('target42'), [special])

  // Exercise the SQL-side qualification guard with a deliberately stale index.
  db.exec('DROP TRIGGER retrieval_update')
  edit(special, 'FLOTA-LOCK-1:ciphertext')
  assert.deepEqual(hits('上海'), [])
  assert.deepEqual(hits('%'), [])
  assert.equal(store.install().queued, 1) // The failed transcript has no state.
  assert.equal(db.prepare('SELECT count(*) FROM retrieval_chunks WHERE note_id = ?').pluck().get(special), 0)

  const secureDelete = db.pragma('secure_delete', { simple: true })
  store.remove()
  assert.equal(db.pragma('secure_delete', { simple: true }), secureDelete)
  assert.equal(db.prepare("SELECT count(*) FROM sqlite_master WHERE name GLOB 'retrieval_*'").pluck().get(), 0)
  for (const noteId of [id, bad, special, decoy, add('writable')]) {
    edit(noteId, 'editable')
    drop(noteId)
  }
  // A snapshot with incompatible retrieval schema must remain writable when
  // installation rolls back or teardown cannot drop the virtual table.
  db.exec('CREATE VIEW retrieval_fts AS SELECT 1')
  assert.throws(() => store.install())
  assert.equal(db.prepare("SELECT count(*) FROM sqlite_master WHERE name GLOB 'retrieval_*'").pluck().get(), 1)
  db.exec('CREATE TRIGGER retrieval_insert AFTER INSERT ON notes BEGIN SELECT 1; END')
  assert.throws(() => store.remove())
  assert.equal(db.prepare("SELECT count(*) FROM sqlite_master WHERE type = 'trigger' AND name GLOB 'retrieval_*'").pluck().get(), 0)
  const writable = add('after unsuccessful removal')
  edit(writable, 'still writable')
  drop(writable)
  db.exec('DROP VIEW retrieval_fts')
  assert.equal(db.pragma('quick_check', { simple: true }), 'ok')
}

async function testBackup(db) {
  const { add, drop } = fixtures(db)
  const home = process.env.HOME
  const marker = 'zzbackupindexmarkerzz'
  const id = add(marker)
  const store = createRetrievalStore(db)
  store.install()
  await store.drain()
  const originalLoad = Module._load
  let BackupService
  try {
    Module._load = function (request, parent, ...args) {
      if (request === 'electron' && parent?.filename?.endsWith('BackupService.js')) {
        return { app: { getPath: () => home, getVersion: () => 'test' } }
      }
      return originalLoad.call(this, request, parent, ...args)
    }
    BackupService = require('../../electron/services/BackupService')
  } finally {
    Module._load = originalLoad
  }
  for (const portable of [false, true]) {
    const archive = path.join(home, 'retrieval-backup.zip')
    await new BackupService().writeArchive(archive, { portable })
    const snapshotBytes = new AdmZip(archive).readFile('flota.db')
    assert.ok(!snapshotBytes.includes(indexField(marker)))
    const snapshotPath = path.join(home, 'snapshot.sqlite')
    fs.writeFileSync(snapshotPath, snapshotBytes)
    const snapshot = new Database(snapshotPath, { readonly: true })
    try {
      assert.equal(snapshot.prepare("SELECT count(*) FROM sqlite_master WHERE name GLOB 'retrieval_*'").pluck().get(), 0)
      assert.equal(snapshot.prepare('SELECT content FROM notes WHERE id = ?').pluck().get(id), marker)
    } finally {
      snapshot.close()
    }
    assert.deepEqual(store.search(marker).map(result => result.noteId), [id])
  }
  store.remove()
  drop(id)
}

async function testIndexer() {
  const timers = new Map()
  let sequence = 0
  let calls = 0
  let drain
  const tick = () => {
    const [key, callback] = timers.entries().next().value
    timers.delete(key)
    callback()
  }
  const indexer = createIndexer({
    drain(options) {
      assert.deepEqual(options, { limit: 3 })
      calls++
      return drain()
    }
  }, {
    delayMs: 12, batch: 3,
    setTimer(callback, delay) {
      assert.equal(delay, 12)
      timers.set(++sequence, callback)
      return sequence
    },
    clearTimer: key => timers.delete(key)
  })
  drain = () => {
    if (calls === 1) indexer.schedule()
    return { remaining: calls === 1 ? 1 : 0 }
  }
  indexer.schedule()
  indexer.schedule()
  assert.deepEqual([...timers.keys()], [2])
  assert.equal(calls, 0)
  const idle = indexer.idle()
  tick()
  assert.equal(calls, 1)
  assert.equal(timers.size, 0)
  await idle
  assert.equal(calls, 3)

  const warn = console.warn
  let logged = false
  try {
    console.warn = () => { logged = true }
    drain = () => { throw new Error('drain failure') }
    indexer.schedule()
    tick()
    await indexer.idle()
    assert.equal(logged, true)
  } finally {
    console.warn = warn
  }
  drain = () => ({ remaining: 1 })
  indexer.schedule()
  tick()
  assert.equal(calls, 5)
  indexer.stop()
  indexer.schedule()
  await indexer.idle()
  assert.equal(calls, 5)
  assert.equal(timers.size, 0)
}

async function performanceRun(db) {
  const { add } = fixtures(db)
  const words = Array.from({ length: 400 }, (_, i) =>
    String.fromCodePoint(0x4e00 + i * 2, 0x4e01 + i * 2))
  let random = 7243
  const next = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0
    return random >>> 16
  }
  db.transaction(() => {
    for (let id = 0; id < 10_000; id++) {
      const paragraphs = Array.from({ length: 5 }, () =>
        Array.from({ length: 60 }, () => words[next() % words.length] + '。').join(''))
      const content = paragraphs.join('\n\n')
      assert.equal(content.length, 908)
      add(content, '项目笔记 ' + id)
    }
  })()
  const store = createRetrievalStore(db)
  let start = performance.now()
  assert.equal(store.install().queued, 10_000)
  const installMs = performance.now() - start
  start = performance.now()
  let processed = 0
  let remaining
  do {
    const batch = await store.drain()
    processed += batch.processed
    remaining = batch.remaining
  } while (remaining)
  const drainMs = performance.now() - start
  assert.equal(processed, 10_000)
  const indexBytes = db.prepare("SELECT sum(pgsize) FROM dbstat WHERE name GLOB 'retrieval_*'").pluck().get()
  const times = Array.from({ length: 200 }, (_, id) => {
    const query = id % 2 === 0 ? words[id] : words[id] + ' ' + words[id + 200] + ' 项目'
    start = performance.now()
    const results = store.search(query)
    const elapsed = performance.now() - start
    assert.ok(results.length > 0)
    return elapsed
  }).sort((a, b) => a - b)
  return { installMs, drainMs, indexBytes, queryP95Ms: times[189] }
}

async function main() {
  const manager = getInstance()
  const dbPath = path.join(process.env.HOME, 'retrieval.sqlite')
  await manager.initialize(dbPath)
  let perf
  try {
    const db = manager.getDatabase()
    await testStore(db, dbPath)
    await testIndexer()
    await testBackup(db)
    if (process.env.RETRIEVAL_PERF === '1') perf = await performanceRun(db)
  } finally {
    manager.close()
  }
  console.log('RESULT ' + (perf ? JSON.stringify(perf) : 'ok'))
}

main().catch(error => { console.log('ERROR ' + (error.stack || error.message)); process.exitCode = 1 })
