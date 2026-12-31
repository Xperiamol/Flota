const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const Database = require('better-sqlite3')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const NoteDAO = require('../../electron/dao/NoteDAO')
const { store } = require('../../electron/services/recordings')
const { createRetrievalService } = require('../../electron/services/retrieval/service')
const { search_notes } = require('../../electron/services/aichat/tools/handlers/notes')

async function waitForDrain(db) {
  const pending = db.prepare('SELECT 1 FROM retrieval_queue LIMIT 1')
  const deadline = Date.now() + 5000
  while (pending.get()) {
    assert.ok(Date.now() < deadline, 'retrieval queue did not drain')
    await delay(20)
  }
}

async function main() {
  const manager = getInstance()
  await manager.initialize(':memory:')
  const db = manager.getDatabase()
  let activeDb = db
  const recordings = store()
  const noteDAO = new NoteDAO()
  const timers = new Map()
  const retrieval = createRetrievalService({
    getDb: () => activeDb, recordings, isEnabled: () => true,
    setIntervalFn: (callback, ms) => {
      assert.equal(ms, 5000)
      const token = Symbol()
      timers.set(token, callback)
      return token
    },
    clearIntervalFn: token => assert.ok(timers.delete(token))
  })
  const search = async (query, options?, service = retrieval) =>
    JSON.parse(await search_notes({ query, ...options }, {}, { noteDAO, retrieval: service }))
  const insert = db.prepare('INSERT INTO notes(title, content, tags, note_type) VALUES (?, ?, ?, ?)')
  const add = (content, tags = '', type = 'markdown') =>
    Number(insert.run('普通笔记', content, tags, type).lastInsertRowid)
  const update = db.prepare('UPDATE notes SET content = ? WHERE id = ?')
  const put = (revision, text) => recordings.put('flight.mp3', {
    version: 1, audio: 'audio/flight.mp3', revision: `${revision}-${randomUUID()}`,
    text, segments: [{ startMs: 3400, endMs: 5100, text }]
  })
  const ids = rows => rows.map(row => row.id)

  try {
    const sentence = '晚段雨燕停在旧车站。'
    const long = add('前言😀\n\n' + '背景。\n\n'.repeat(180) + '# 观察\n\n' + sentence)
    const voice = add('录音记录\n![航班](audio/flight.mp3)')
    const whiteboard = add(JSON.stringify({ elements: [
      { id: 'text-a', type: 'text', text: '白板上的玉兔约定。' }
    ] }), '', 'whiteboard')
    const tag = add('补充内容。', 'TagOnly')
    const legacyBatch = Array.from({ length: 83 }, () => add('paginationmarker'))
    put(1700000000000, '转写里的 ＡＬＰＡＣＡ。')

    assert.deepEqual(retrieval.search('雨燕'), [])
    retrieval.start()
    assert.equal(timers.size, 1)
    await waitForDrain(db)

    const [late] = await search('雨燕')
    assert.equal(late.id, long)
    assert.ok(late.snippet.includes(sentence))
    assert.ok(late.snippet.length <= 600)
    assert.deepEqual(late.sources[0], {
      kind: 'body', headingPath: [{ level: 1, text: '观察', ordinal: 1 }], startLine: 365, endLine: 365
    })
    const [spoken] = await search('alpaca')
    assert.equal(spoken.id, voice)
    assert.deepEqual(spoken.recordings, [{ audio: 'audio/flight.mp3', startMs: 3400, text: '转写里的 ＡＬＰＡＣＡ。' }])
    assert.equal(spoken.sources[0].startMs, 3400)
    assert.equal(spoken.sources[0].endMs, 5100)
    assert.deepEqual(await search('alpaca', {}, null), [])

    const [board] = await search('玉兔')
    assert.equal(board.id, whiteboard)
    assert.equal(board.snippet, '白板上的玉兔约定。')
    assert.equal(board.sources[0].elementId, 'text-a')
    assert.deepEqual(ids(await search('tagonly')), [tag])

    const old = await search('雨燕', {}, null)
    assert.deepEqual(await search('雨燕', {}, { search() { throw Error('index unavailable') } }), old)
    const pages = []
    for (let page = 1; page <= 6; page++) pages.push(...ids(await search('paginationmarker', { page, limit: 20 })))
    assert.equal(pages.length, legacyBatch.length)
    assert.deepEqual(new Set(pages), new Set(legacyBatch))

    const stale = retrieval.search('雨燕')
    update.run('FLOTA-LOCK-1:sealed', long)
    assert.deepEqual(await search('雨燕'), [])
    assert.deepEqual(await search('雨燕', {}, { search: () => stale }), [])
    const staleBoard = retrieval.search('玉兔')
    db.prepare('UPDATE notes SET is_deleted = 1 WHERE id = ?').run(whiteboard)
    assert.deepEqual(await search('玉兔', {}, { search: () => staleBoard }), [])

    put(1700000000001, '更新后的 ＬＬＡＭＡ。')
    assert.ok(db.prepare('SELECT 1 FROM retrieval_queue WHERE note_id = ?').get(voice))
    for (const poll of timers.values()) poll()
    await waitForDrain(db)
    assert.deepEqual(ids(await search('llama')), [voice])
    assert.deepEqual(await search('alpaca'), [])

    const replacement = new Database(':memory:')
    try {
      replacement.exec(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'notes'").pluck().get())
      replacement.prepare('INSERT INTO notes(content) VALUES (?)').run('switchmarker')
      activeDb = undefined
      assert.deepEqual(retrieval.search('llama'), [])
      activeDb = replacement
      for (const poll of timers.values()) poll()
      await waitForDrain(replacement)
      assert.equal(retrieval.search('switchmarker').length, 1)
      assert.deepEqual(retrieval.search('llama'), [])
    } finally {
      retrieval.stop()
      replacement.close()
    }
    assert.equal(timers.size, 0)
    put(1700000000002, '退出后写入。')
    assert.equal(db.prepare('SELECT count(*) FROM retrieval_queue').pluck().get(), 0)
    const disabled = createRetrievalService({
      getDb: () => db, recordings, isEnabled: () => false,
      setIntervalFn: () => assert.fail('disabled service started polling')
    })
    disabled.start()
    try {
      assert.deepEqual(disabled.search('llama'), [])
      assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE name GLOB 'retrieval_*'").all(), [])
    } finally {
      disabled.stop()
    }
  } finally {
    retrieval.stop()
    await manager.close()
  }
  console.log('RESULT ok')
}

main().catch(error => { console.log('ERROR ' + (error.stack || error.message)); process.exitCode = 1 })
