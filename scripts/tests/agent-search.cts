const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const NoteDAO = require('../../electron/dao/NoteDAO')
const TodoDAO = require('../../electron/dao/TodoDAO')
const { store } = require('../../electron/services/recordings')
const { search_notes, read_note } = require('../../electron/services/aichat/tools/handlers/notes')
const { search_todos } = require('../../electron/services/aichat/tools/handlers/todos')

async function main() {
  const manager = getInstance()
  await manager.initialize(':memory:')
  const db = manager.getDatabase()
  const services = { noteDAO: new NoteDAO(), todoDAO: new TodoDAO() }
  const notes = async (query, options?) => JSON.parse(await search_notes({ query, ...options }, {}, services))
  const todos = async args => JSON.parse(await search_todos(args, {}, services))
  const insertNote = db.prepare('INSERT INTO notes (title, content, updated_at, is_deleted) VALUES (?, ?, ?, ?)')
  const note = (title, content, day = 1, deleted = 0) =>
    Number(insertNote.run(title, content, `2026-01-0${day}`, deleted).lastInsertRowid)
  const insertTodo = db.prepare('INSERT INTO todos (content, description, tags, is_completed, is_deleted) VALUES (?, ?, ?, ?, ?)')
  const ids = rows => rows.map(row => row.id)

  const split = note('京都攻略', '背景'.repeat(300) + '机票确认')
  const title = note('京都与机票', '')
  const phrase = note('行程', '京都 机票')
  const single = note('京都餐馆', '', 3)
  const tied = note('京都巴士', '', 3)
  const newer = note('京都地图', '', 4)
  const mixed = note('ÄPFEL', '')
  const one = note('猫', '')
  const wildcard = note('code%_1', '')
  note('codeXX1', '')
  note('回收站独有', '', 1, 1)
  const locked = note('已上锁', 'FLOTA-LOCK-1:sealedFixture')
  const voice = note('航班', '![音频](audio/flight.mp3)')
  const segments = [
    { startMs: 1000, endMs: 2000, text: '订东京航班' },
    { startMs: 3000, endMs: 4000, text: '确认护照' },
    { startMs: 5000, endMs: 6000, text: '东京' },
    { startMs: 7000, endMs: 8000, text: '东京' },
    { startMs: 9000, endMs: 10000, text: '东京' }
  ]
  store().put('flight.mp3', {
    version: 1, audio: 'audio/flight.mp3', revision: `${Date.now()}-${randomUUID()}`,
    text: segments.map(s => s.text).join('\n'), segments
  })
  insertTodo.run('京都计划', '', '', 0, 0)
  insertTodo.run('检查材料', '带齐护照', '', 0, 0)
  insertTodo.run('买机票', '', 'KYOTO', 1, 0)
  insertTodo.run('其他任务', '', '', 0, 0)
  insertTodo.run('京都已删除', '', '', 0, 1)

  const cases = {
    async 'ranking and stable pages'() {
      const expected = [phrase, title, split, newer, tied, single]
      const pages = []
      for (let page = 1; page <= 4; page++) pages.push(...ids(await notes('京都 机票', { limit: 2, page })))
      assert.deepEqual(pages, expected)
    },
    async 'mixed case, separators, distinct terms and single characters'() {
      const results = await notes('京都 / äpfel，ÄPFEL、|；;', { limit: 20 })
      assert.deepEqual(ids(results), ids(await notes('京都 / äpfel', { limit: 20 })))
      assert.deepEqual(new Set(ids(results)), new Set([title, split, newer, single, tied, mixed, phrase]))
      assert.deepEqual(ids(await notes('猫')), [one])
    },
    async 'literal SQL wildcards'() {
      assert.deepEqual(ids(await notes('code%_1')), [wildcard])
      assert.deepEqual(await notes('% _'), [])
    },
    async 'late context preserves the original preview'() {
      const [result] = await notes('机票确认')
      assert.equal(result.id, split)
      assert.equal(result.content, '背景'.repeat(250))
      assert.ok(result.snippet.includes('机票确认'))
    },
    async 'deleted and locked notes'() {
      assert.deepEqual(await notes('回收站独有'), [])
      assert.deepEqual(await notes('已上锁'), [])
      assert.deepEqual(await notes('sealedFixture'), [])
      assert.equal(JSON.parse(await read_note({ id: locked }, {}, services)).success, false)
    },
    async 'speech matches and playback positions'() {
      const [result] = await notes('东京 护照')
      assert.equal(result.id, voice)
      assert.ok(result.recordings.some(cue => cue.startMs === 1000 && cue.text.includes('东京')))
      assert.ok(result.recordings.some(cue => cue.startMs === 3000 && cue.text.includes('护照')))
      assert.deepEqual(ids(await notes('护照')), [voice])
      assert.deepEqual(ids(services.noteDAO.findAll({ search: '护照' }).notes), [voice])
      assert.deepEqual(ids(services.noteDAO.findAll({ search: '京都 机票' }).notes), [phrase])
    },
    async 'todo query, tags, status and limit'() {
      const results = await todos({ query: '京都 / 护照 / kyoto', status: 'pending' })
      assert.deepEqual(new Set(results.map(t => t.content)), new Set(['京都计划', '检查材料']))
      assert.deepEqual((await todos({ query: 'kyoto', status: 'completed' })).map(t => t.content), ['买机票'])
      assert.equal((await todos({ limit: 1 })).length, 1)
    }
  }

  const failures = []
  for (const [name, verify] of Object.entries(cases)) {
    try {
      await verify()
    } catch (error) {
      failures.push(`${name}\n${error.stack}`)
    }
  }
  if (failures.length) throw Error(failures.join('\n\n'))
  console.log('RESULT 7 Agent search cases passed')
}

main().catch(error => console.error('ERROR', error.stack))
