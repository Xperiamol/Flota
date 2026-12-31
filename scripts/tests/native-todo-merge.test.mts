// 待办清单合并：与原来的 JS 实现逐条对照
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const SyncEngine = require('../../electron/services/sync/SyncEngine')
const { parseTimestamp } = require('../../electron/services/sync/StorageAdapter').prototype
const RepeatUtils = require('../../electron/utils/repeatUtils')

const engine = Object.assign(Object.create(SyncEngine.prototype), { storage: { parseTimestamp } })

function legacyUnion(winner, other) {
  const repeats = todo => todo.repeat_type && todo.repeat_type !== 'none'
  if (winner.is_deleted || !(repeats(winner) || repeats(other))) return winner
  const mine = RepeatUtils.parseCompletions(winner.completions)
  const merged = RepeatUtils.mergeCompletions(mine, RepeatUtils.parseCompletions(other.completions))
  return merged.length === new Set(mine).size ? winner : { ...winner, completions: JSON.stringify(merged) }
}
function legacyMerge(localTodos, remoteTodos) {
  const byId = new Map()
  for (const { db_id, ...todo } of localTodos) byId.set(todo.id, todo)
  const locals = new Set(byId.values())
  for (const remote of remoteTodos) {
    const id = remote.id || remote.sync_id
    if (!id) continue
    const local = byId.get(id)
    if (!local) { byId.set(id, remote); continue }
    const lt = parseTimestamp(local.updated_at) || 0
    const rt = parseTimestamp(remote.updated_at) || 0
    byId.set(id, rt > lt ? legacyUnion(remote, local) : legacyUnion(local, remote))
  }
  return { byId, changed: [...byId.values()].filter(todo => !locals.has(todo)) }
}

function same(local, remote) {
  const before = JSON.stringify([local, remote])
  const actual = engine.mergeTodoLists(local, remote)
  const expected = legacyMerge(local, remote)
  const context = before.slice(0, 2000)
  assert.deepEqual([...actual.byId], [...expected.byId], context)
  assert.deepEqual(actual.changed, expected.changed, context)
  // 字段顺序也一致，上传的 JSON 才逐字相同
  assert.equal(JSON.stringify([...actual.byId.values()]), JSON.stringify([...expected.byId.values()]), context)
  const values = new Set(actual.byId.values())
  assert.ok(actual.changed.every(todo => values.has(todo)))
  assert.equal(JSON.stringify([local, remote]), before, '不改动传入的对象')
  return actual
}

let seed = 0x51ab3
const pick = list => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return list[(seed >>> 8) % list.length]
}
const times = [0, 1, 1777593600000, 1777593600000.5, -5, '1777593600000', '2026-05-01T00:00:00Z', '2026-05-01T00:00:00.000Z',
  '2026-05-01T08:00:00+08:00', '2026-05-01T08:00:00+0800', '2026-05-01T00:00:00', '2026-05-01 00:00:00', ' 2026-05-01 00:00:01 ', '2026-05-01',
  '2026-05-01 00:00:00.123', '2026-02-30 00:00:00', '2026-13-01 00:00:00', 'May 1, 2026 10:00', '2026/05/01', 'bad', '', ' ', null, undefined, NaN, Infinity, true]
const days = ['[]', '', null, undefined, '["2026-05-01"]', '["2026-05-02","2026-05-01"]', '["2026-05-01","2026-05-01"]', '["2026-04-30","2026-05-03"]',
  '[bad', '{"a":1}', 'null', '5', ' ["2026-05-04"] ', '[1,"1",1.0,null,true]', '[1e21,0.1,-0,10,9]', '["\\uffff","\\ud842\\udc00","é","\\u0001\\"\\\\\\n"]', '[["2026-05-01"],{"b":[2]}]', '["𠀀","z","Z"]', ['2026-05-06']]
const repeats = ['daily', 'weekly', 'none', '', null, undefined]
const row = ids => {
  const todo: Record<string, unknown> = { id: pick(ids), content: pick(['a', '半\ud83d', '表情😀']), updated_at: pick(times), repeat_type: pick(repeats),
    completions: pick(days), is_deleted: pick([0, 0, 0, 1, true, false, null, undefined]), precise: 0.1 + 0.2, future: { nested: [9007199254740991] } }
  if (pick([0, 1])) todo.sync_id = pick(ids)
  return todo
}

test('随机清单与原实现逐条一致：时间格式、完成记录、重复和缺失的 id、已删除', () => {
  const ids = ['a', 'b', 'c', 'd', '1', 1, '中文', '😀']
  for (let round = 0; round < 20_000; round++) {
    const local = Array.from({ length: pick([0, 1, 2, 5, 8]) }, (_, index) => ({ ...row(ids), db_id: index }))
    const remote = Array.from({ length: pick([0, 1, 2, 5, 8]) }, () => row([...ids, '', null, undefined, 0]))
    same(local, remote)
  }
})

test('每种时间和完成记录的两两组合', () => {
  const todo = extra => ({ id: 'a', repeat_type: 'daily', ...extra })
  for (const left of times) for (const right of times) same([todo({ side: 'local', updated_at: left })], [todo({ side: 'remote', updated_at: right })])
  for (const left of days) for (const right of days) for (const at of [0, 2]) {
    same([todo({ updated_at: 1, completions: left })], [todo({ updated_at: at, completions: right })])
  }
})

test('时间相等留本地；远端原对象直接使用', () => {
  const remote = [{ id: 'a', updated_at: 1 }, { sync_id: 'b', updated_at: 1 }]
  const { byId, changed } = same([{ id: 'a', db_id: 7, updated_at: 1, mine: true }], remote)
  assert.deepEqual(byId.get('a'), { id: 'a', updated_at: 1, mine: true })
  assert.equal(changed.length, 1)
  assert.equal(changed[0], remote[1])
})

test('1 万条清单', context => {
  const make = side => Array.from({ length: 10_000 }, (_, index) => ({ id: `todo-${index + side * 500}`, db_id: index, content: '买菜'.repeat(20), description: 'x'.repeat(200),
    updated_at: 1777593600000 + ((index * 7 + side) % 13), repeat_type: index % 3 ? 'none' : 'daily', is_deleted: 0,
    completions: index % 3 ? '[]' : JSON.stringify(Array.from({ length: 30 }, (_, day) => `2026-0${1 + side + day % 3}-${10 + day % 20}`)) }))
  const [local, remote] = [make(0), make(1)]
  same(local, remote)
  const time = merge => {
    const runs = Array.from({ length: 15 }, () => { const start = performance.now(); merge(local, remote); return performance.now() - start })
    return runs.sort((a, b) => a - b)[7].toFixed(1)
  }
  context.diagnostic(`JS ${time(legacyMerge)} ms，Rust ${time((a, b) => engine.mergeTodoLists(a, b))} ms`)
})
