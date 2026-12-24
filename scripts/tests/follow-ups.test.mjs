import test from 'node:test'
import assert from 'node:assert/strict'
import { detectTaskHint } from '../../src/utils/taskHint.mjs'
import { extractFollowUps, followUpToTodo } from '../../src/utils/followUps.mjs'

// 2026-12-24 是周四
const now = new Date(2026, 11, 24, 10, 0)
const iso = (day, hour = 9) => new Date(2026, 11, day, hour, 0).toISOString()
const note = (id, content, extra = {}) => ({ id, sync_id: `n${id}`, title: `笔记${id}`, content, note_type: 'markdown', created_at: iso(24), updated_at: iso(24), ...extra })

test('detects a future time together with something to do', () => {
  assert.deepEqual(detectTaskHint('明天下午三点开会', now), { dueDate: '2026-12-25 15:00:00', hasTime: true, label: '明天 15:00' })
  assert.equal(detectTaskHint('记得周六取快递', now).dueDate, '2026-12-26')
  assert.equal(detectTaskHint('下周一交周报', now).dueDate, '2026-12-28')
  assert.equal(detectTaskHint('1月3日体检', now).dueDate, '2027-01-03')
  assert.equal(detectTaskHint('9:30 打电话给房东', now).dueDate, '2026-12-25 09:30:00')
})

test('stays quiet for plans without action, past events and questions', () => {
  for (const text of ['明天天气不错', '昨天开会讨论了方案', '下午三点开了个会', '明天要开会吗', '周五交不交？', '这个想法可以再看一点', '需要改两点']) {
    assert.equal(detectTaskHint(text, now), null, text)
  }
})

test('collects open checklist items and timed sentences', () => {
  const items = extractFollowUps([note(1, [
    '# 项目',
    '- [ ] 补一下 **单元测试**',
    '- [x] 已经做完的事',
    '- [ ] [交周报](app://todo/abc)',
    '聊完之后。周五发给客户报价；其他照旧',
    '```', '- [ ] 代码里的清单', '明天交代码', '```',
    '> 明天交作业（别人说的话）',
  ].join('\n'))], { now })
  assert.deepEqual(items.map((item) => [item.kind, item.text, item.dueDate]), [
    ['phrase', '周五发给客户报价', '2026-12-25'],
    ['task', '补一下 单元测试', null],
  ])
})

test('never reads locked, deleted, clipped, welcome, whiteboard or stale notes', () => {
  const body = '- [ ] 不该出现'
  const items = extractFollowUps([
    note(1, `FLOTA-LOCK-1:${body}`),
    note(2, body, { is_deleted: 1 }),
    note(3, body, { meta: JSON.stringify({ source: { type: 'clip' } }) }),
    note(4, body, { tags: ['欢迎', 'Flota'] }),
    note(5, body, { note_type: 'whiteboard' }),
    note(6, body, { created_at: iso(1), updated_at: iso(1) }),
    note(7, body, { tags: ['收件箱', '剪藏'] }),
    note(8, `> 来源：[某站](https://example.com) · 剪藏于 2026/12/24\n\n${body}`),
  ], { now })
  assert.deepEqual(items, [])
})

test('skips what is already a todo or was handled', () => {
  const notes = [note(1, '- [ ] 买牛奶\n- [ ] 预约牙医\n周五交周报')]
  const todos = [{ content: '买牛奶' }, { content: '交周报' }]
  const [item, ...rest] = extractFollowUps(notes, { todos, now })
  assert.equal(item.text, '预约牙医')
  assert.equal(rest.length, 0)
  assert.deepEqual(extractFollowUps(notes, { todos, handled: new Set([item.key]), now }), [])
})

test('resolves relative words from when the note was written', () => {
  const items = extractFollowUps([note(1, '明天交房租', { created_at: iso(21), updated_at: iso(21) })], { now })
  assert.equal(items[0].dueDate, '2026-12-22')
  assert.equal(items[0].overdue, true)
  // 隔天又改过：说不准是哪个「明天」
  assert.deepEqual(extractFollowUps([note(2, '明天交房租', { created_at: iso(18), updated_at: iso(24) })], { now }), [])
  // 过期太久的不再提
  assert.deepEqual(extractFollowUps([note(3, '12月15日交房租', { created_at: iso(14), updated_at: iso(14) })], { now }), [])
})

test('caps each note and links the todo back to its source', () => {
  const items = extractFollowUps([note(1, '- [ ] 甲事\n- [ ] 乙事\n- [ ] 丙事\n- [ ] 丁事')], { now })
  assert.equal(items.length, 3)
  assert.deepEqual(followUpToTodo(items[0]), { content: '甲事', description: '[笔记1](app://note/n1)', due_date: null })
})

test('reads screenshot style dates and pickup codes', () => {
  assert.equal(extractFollowUps([note(9, '复查时间:2026-12-3014:00')], { now })[0].text, '复查时间:2026-12-30 14:00')
  assert.equal(detectTaskHint('复查时间：2026-12-30 14:00', now).dueDate, '2026-12-30 14:00:00')
  assert.equal(detectTaskHint('复查时间:2026-12-3014:00', now).dueDate, '2026-12-30 14:00:00')
  assert.equal(detectTaskHint('2026.11.02 体检', now), null)
  const items = extractFollowUps([note(1, '【驿站】您的快递已到，取件码：5-2-1024，请及时领取')], { now })
  assert.deepEqual(items.map((item) => [item.kind, item.text, item.dueDate]), [['pickup', '取件码 5-2-1024', null]])
  assert.deepEqual(extractFollowUps([note(2, '取件码 8812', { created_at: iso(18), updated_at: iso(18) })], { now }), [])
})

test('rescans a note once its content or the day changes', () => {
  const texts = (items) => items.map((item) => item.text)
  assert.deepEqual(texts(extractFollowUps([note(90, '- [ ] 旧的事项')], { now })), ['旧的事项'])
  assert.deepEqual(texts(extractFollowUps([note(90, '- [ ] 新的事项')], { now })), ['新的事项'])
  // 取件码过几天就不再提醒，换了一天要重新判断
  const pickup = [note(91, '取件码 8-2-3011')]
  assert.equal(extractFollowUps(pickup, { now }).length, 1)
  assert.equal(extractFollowUps(pickup, { now: new Date(2026, 11, 30, 10, 0) }).length, 0)
})
