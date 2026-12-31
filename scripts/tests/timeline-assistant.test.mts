import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DIGEST_KEY, PREFS_KEY, REPLIES_KEY, buildAssistantItems, forgetLocked, readReviews, reviewDue, saveReview,
  canRequestReply, canShowDigest, canShowWeek, effectivePace, hintFeedback, recordHint,
  readHintState, setHintPace, undoHintPace, writeHintState,
  assistantMood, digestAt, partitionAssistantItems, readPrefs, readReplies, saveReply, shouldRequestReply, sourceKeyOf, weekAt, writePrefs,
} from '../../src/utils/timelineAssistant.ts'

const now = new Date(2026, 11, 24, 10)
const digestTime = now.getTime()
const memoryStorage = () => {
  const entries = new Map()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) }
}
const note = (id, content, day = 24) => ({
  id, sync_id: `n${id}`, content, created_at: new Date(2026, 11, day, 8, id).toISOString(),
})
const record = (raw) => ({ type: 'note', raw, rawId: raw.id, time: Date.parse(raw.created_at) })
const build = ({ notes = [], ...overrides }: Record<string, any> = {}) => buildAssistantItems({
  items: notes.map(record), notes, todos: [], handled: new Set(), replies: {},
  prefs: readPrefs(memoryStorage()), now, digestTime, aiReady: false, ...overrides,
})

test('groups follow-ups next to their source and excludes locked or absent sources', () => {
  const notes = [
    note(1, '- [ ] 补一下测试\n- [ ] 发一下报价'),
    note(2, 'FLOTA-LOCK-1:- [ ] 秘密事项'),
    note(3, '- [ ] 时间轴里没有我'),
  ]
  const items = notes.slice(0, 2).map(record)
  const cards = build({ notes, items, prefs: { ...readPrefs(memoryStorage()), reply: 'normal' }, replies: {
    'note:n1': { text: '先确认时间', at: digestTime },
    'note:n2': { text: '已锁定', at: digestTime },
    'note:n3': { text: '不可见', at: digestTime },
  } })
  assert.deepEqual(cards.map(({ kind, time }) => [kind, time]), [
    ['followup', items[0].time + 1], ['reply', items[0].time + 2],
  ])
  const { standalone, bySource } = partitionAssistantItems(cards)
  assert.deepEqual(standalone, [cards[1]])
  assert.deepEqual(bySource.get('note:n1'), [cards[0]])
  assert.deepEqual(cards[0].entries.map(({ text }) => text), ['补一下测试', '发一下报价'])
})

test('includes local due dates up to seven days overdue, with a five-item preview', () => {
  const todos = [
    { id: 1, due_date: '2026-12-17' },
    { id: 2, due_date: '2026-12-24' },
    { id: 3, due_date: new Date(2026, 11, 24, 23, 59).toISOString() },
    { id: 4, due_date: '2026-12-16' },
    { id: 5, due_date: new Date(2026, 11, 25, 0, 1).toISOString() },
    { id: 6, due_date: '2026-12-24', completed: 1 },
    { id: 7, due_date: '2026-12-24', is_completed: true },
    { id: 8, due_date: '2026-12-24', repeat_type: 'daily', completions: '["2026-12-24"]' },
    { id: 9, due_date: 'invalid' },
  ]
  const [due] = build({ todos })
  assert.equal(due.kind, 'due')
  assert.equal(due.time, digestTime)
  assert.deepEqual(due.entries.map(({ id }) => id), [1, 2, 3])
  assert.equal(due.more, 0)
  const [preview] = build({ todos: [...todos, ...[10, 11, 12].map((id) => ({ id, due_date: '2026-12-24' }))] })
  assert.equal(preview.entries.length, 5)
  assert.equal(preview.more, 1)
})

test('a dismissed today card stays away for that day only', () => {
  const todos = [{ id: 1, due_date: '2026-12-24' }]
  const [due] = build({ todos })
  const handled = new Set([due.key])
  assert.deepEqual(build({ todos, handled, now: new Date(2026, 11, 24, 23, 50) }), [])
  const [next] = build({ todos, handled, now: new Date(2026, 11, 25, 9) })
  assert.deepEqual([next.kind, next.key], ['due', 'due:2026-12-25'])
})

test('honors handled keys, the latest three sources per day, and preferences', () => {
  const notes = [
    note(1, '- [ ] 买点咖啡'), note(2, '- [ ] 预约牙医'), note(3, '- [ ] 取包裹'),
    note(4, '- [ ] 发下周报'), note(5, '- [ ] 交水电费', 23), note(6, '- [ ] 修椅子'),
  ]
  const handled = new Set(['n6|修椅子'])
  const answers = build({ notes, handled, aiReady: true })
  assert.deepEqual(answers.filter(({ kind }) => kind === 'followup').map(({ sourceKey }) => sourceKey), [
    'note:n5', 'note:n2', 'note:n3', 'note:n4',
  ])
  assert.equal(answers.at(-1).kind, 'invite')
  assert.equal(answers.at(-1).sourceKey, 'note:n6')
  assert.equal(answers.at(-1).time, record(notes.at(-1)).time + 3)
  assert.deepEqual(build({
    notes, aiReady: true, todos: [{ due_date: '2026-12-24' }],
    prefs: { reply: 'off', replyAsked: true, followUps: 'off', due: 'off', weekly: 'off' },
  }), [])
  assert.deepEqual(build({ aiReady: true }), [])
})

test('asks only about enough text outside media links', () => {
  for (const value of [undefined, 'FLOTA-LOCK-1:明天交周报', '一 二 三。', '三个字 ![插图](photo.png) [试听](audio/a.m4a)', '[录音链接](https://host/audio.mp3?x=1)']) {
    assert.equal(shouldRequestReply(value), false)
  }
  assert.equal(shouldRequestReply('这有四字 ![录音](audio/foo)'), true)
})

test('stores preferences, caps replies, and keeps one digest timestamp per local day', () => {
  const storage = memoryStorage()
  storage.setItem(PREFS_KEY, '{bad')
  storage.setItem(REPLIES_KEY, '[]')
  storage.setItem(DIGEST_KEY, 'null')
  assert.deepEqual(readPrefs(storage), { reply: 'off', evening: 'off', finding: 'off', followUps: 'normal', due: 'normal', weekly: 'normal', replyAsked: false, useHistory: false })
  writePrefs(storage, { reply: true })
  writePrefs(storage, { due: false })
  assert.deepEqual(readPrefs(storage), { reply: 'normal', evening: 'off', finding: 'off', followUps: 'normal', due: 'off', weekly: 'normal', replyAsked: false, useHistory: false })
  assert.deepEqual(readReplies(storage), {})
  assert.equal(sourceKeyOf({ type: 'todo', raw: { sync_id: 't1' }, rawId: 1 }), 'todo:t1')
  assert.equal(sourceKeyOf({ type: 'note', rawId: 1 }), 'note:1')
  for (let id = 0; id <= 500; id += 1) saveReply(storage, `note:${id}`, { text: '提醒' }, id)
  assert.equal(Object.keys(readReplies(storage)).length, 500)
  assert.equal(readReplies(storage)['note:0'], undefined)
  saveReply(storage, 'note:500', null)
  assert.equal(readReplies(storage)['note:500'], undefined)
  assert.equal(digestAt(storage, now), digestTime)
  assert.equal(digestAt(storage, digestTime + 1000), digestTime)
  const tomorrow = new Date(2026, 11, 25, 10)
  assert.equal(digestAt(storage, tomorrow), tomorrow.getTime())
})

test('summarizes last week locally, once enough was recorded, until dismissed', () => {
  // 2026-12-24 是周四：上周为 12-14 到 12-20
  const notes = [note(1, '周一记的', 14), note(2, '周日记的', 20), note(3, '本周记的', 21), note(4, '更早记的', 13)]
  const done = (id, fields) => ({ id, content: `待办${id}`, is_completed: 1, ...fields })
  const todos = [
    done(1, { completed_at: new Date(2026, 11, 18, 9).toISOString() }),
    done(2, { completed_at: new Date(2026, 11, 22, 9).toISOString() }),
    done(3, { is_completed: 0, repeat_type: 'daily', completions: '["2026-12-19","2026-12-22"]' }),
    done(4, { completed_at: new Date(2026, 11, 18, 9).toISOString(), is_deleted: 1 }),
  ]
  const weekTime = now.getTime() - 1000
  const [card] = build({ notes, todos, weekTime, items: [] })
  assert.deepEqual([card.kind, card.time, card.written, card.done, card.titles], ['week', weekTime, 2, 2, ['待办1', '待办3']])
  assert.deepEqual(build({ notes, todos, weekTime, items: [], handled: new Set([card.key]) }), [])
  assert.deepEqual(build({ notes: notes.slice(0, 2), weekTime, items: [] }), [])
  // 随应用附带的教程不算用户写的
  const guides = [{ ...note(5, '教程', 18), tags: 'Flota,欢迎' }, { ...note(6, '教程', 18), sync_id: 'seed-note-06' }]
  assert.equal(build({ notes: [...notes, ...guides], todos, weekTime, items: [] })[0].written, 2)

  const storage = memoryStorage()
  assert.equal(weekAt(storage, new Date(2026, 11, 21, 8)), new Date(2026, 11, 21, 8).getTime())
  assert.equal(weekAt(storage, new Date(2026, 11, 27, 22)), new Date(2026, 11, 21, 8).getTime())
  assert.equal(weekAt(storage, new Date(2026, 11, 28, 7)), new Date(2026, 11, 28, 7).getTime())
})

test('less pace enforces digest cooldown, four-week summaries and reply quiet hours', () => {
  assert.ok(canShowDigest('normal', '2026-12-24', null, false))
  assert.ok(!canShowDigest('off', '2026-12-24', null, true))
  assert.ok(!canShowDigest('less', '2026-12-24', '2026-12-23', true))
  assert.ok(!canShowDigest('less', '2026-12-24', '2026-12-22', false))
  assert.ok(canShowDigest('less', '2026-12-24', '2026-12-22', true))
  assert.ok(canShowDigest('less', '2026-12-24', '2026-12-24', false))
  assert.ok(!canShowWeek('less', '2026-12-21', '2026-11-30'))
  assert.ok(canShowWeek('less', '2026-12-21', '2026-11-23'))
  assert.ok(canShowWeek('normal', '2026-12-21', '2026-12-14'))
  for (const hour of [0, 6, 23]) assert.ok(!canRequestReply('normal', new Date(2026, 11, 24, hour), 0))
  assert.ok(canRequestReply('less', new Date(2026, 11, 24, 7), 1))
  assert.ok(!canRequestReply('less', now, 2))
  assert.ok(canRequestReply('normal', now, 2))
})

test('less pace lists only dated follow-ups, at most one source per day', () => {
  const notes = [note(1, '- [ ] 明天发报价'), note(2, '- [ ] 明天预约牙医\n- [ ] 查库存'), note(3, '- [ ] 买牛奶')]
  const prefs = { ...readPrefs(memoryStorage()), followUps: 'less' }
  const cards = build({ notes, prefs })
  assert.deepEqual(cards.map((card) => [card.sourceKey, card.entries.map((entry) => entry.text)]), [
    ['note:n2', ['明天预约牙医']],
  ])
})

test('three consecutive ignores reduce normal pace once and manual settings stay fixed', () => {
  const show = (state, id, day) => recordHint(state, 'due', id, 'normal', `2026-12-${day}`)
  let state = show({}, 'first', 20)
  state = show(state, 'second', 21)
  state = hintFeedback(state, 'second', true, 'normal')
  assert.equal(state.ignored, 0)
  state = show(state, 'third', 22)
  state = hintFeedback(state, 'third', false, 'normal')
  assert.equal(hintFeedback(state, 'third', false, 'normal'), state)
  state = show(state, 'fourth', 23)
  state = show(state, 'fifth', 24)
  assert.equal(state.ignored, 2)
  state = show(state, 'sixth', 25)
  assert.equal(state.notice, 'sixth')
  assert.equal(effectivePace({ due: 'normal' }, { due: state }, 'due'), 'less')
  assert.ok(!hintFeedback({ ignored: 2, manual: true }, 'third', false, 'normal').autoLess)
  assert.ok(!hintFeedback({ ignored: 2 }, 'third', false, 'less').autoLess)
})

test('only due and follow-up cards count as ignored by being left alone', () => {
  for (const [family, expected] of [['due', 1], ['followUps', 1], ['weekly', 0], ['reply', 0]] as const) {
    const first = recordHint({}, family, 'a', 'normal', '2026-12-20')
    const next = recordHint(first, family, 'b', 'normal', '2026-12-21')
    assert.equal(next.ignored || 0, expected, family)
    assert.equal(hintFeedback(next, 'b', false, 'normal').ignored, expected + 1, family)
  }
})

test('several cards on one day count at most one ignore, and adopting clears the pending card', () => {
  let state: any = {}
  for (const id of ['a', 'b', 'c', 'd']) state = recordHint(state, 'followUps', id, 'normal', '2026-12-20')
  assert.equal(state.ignored || 0, 0)
  assert.equal(state.lastDay, '2026-12-20')
  for (const id of ['e', 'f']) state = recordHint(state, 'followUps', id, 'normal', '2026-12-21')
  assert.equal(state.ignored, 1)
  state = hintFeedback(state, 'a', true, 'normal')
  state = recordHint(state, 'followUps', 'g', 'normal', '2026-12-22')
  assert.equal(state.ignored, 0)
})

test('undo restores only the pace choice and keeps what was recorded meanwhile', () => {
  const storage = memoryStorage()
  writeHintState(storage, { due: { lastId: 'a', ignored: 2, autoLess: true, hiddenDay: '2026-12-01' } })
  const prefs = readPrefs(storage)
  const before = readHintState(storage).due
  setHintPace(storage, 'due', 'off')
  writeHintState(storage, { due: recordHint(readHintState(storage).due, 'due', 'b', 'off', '2026-12-02'), weekly: { lastId: 'w' } })
  undoHintPace(storage, 'due', prefs, before)
  const { due, weekly } = readHintState(storage)
  assert.equal(readPrefs(storage).due, 'normal')
  assert.deepEqual([due.autoLess, due.manual, due.hiddenDay], [true, undefined, '2026-12-01'])
  assert.deepEqual([due.lastId, due.lastDay, due.seen], ['b', '2026-12-02', ['b']])
  assert.equal(weekly.lastId, 'w')
})

test('表情跟着内容变', () => {
  const at = new Date(2026, 11, 24, 10).getTime()
  const reply = (text, time = at) => assistantMood({ kind: 'reply', text, at: time }, now)
  assert.equal(reply('和牙医的时间冲突了，要不要挪一个？'), 'worried')
  assert.equal(reply('要带上身份证吗？'), 'curious')
  assert.equal(reply('恭喜，终于交付了'), 'cheer')
  assert.equal(reply('可以先列个提纲'), 'calm')
  assert.equal(reply('可以先列个提纲', new Date(2026, 11, 24, 23, 30).getTime()), 'sleepy')
  const due = (...days) => assistantMood({ kind: 'due', entries: days.map((due_date) => ({ due_date })), more: 0 }, now)
  assert.equal(due('2026-12-24', '2026-12-23'), 'attentive')
  assert.equal(due('2026-12-21', '2026-12-22', '2026-12-23'), 'worried')
  assert.equal(assistantMood({ kind: 'week', done: 5 }, now), 'proud')
  assert.equal(assistantMood({ kind: 'week', done: 1 }, now), 'happy')
})

test('evening review and weekly finding keep their rhythm', () => {
  const at = (day, hour) => new Date(2026, 11, day, hour, 30)
  assert.equal((reviewDue as any)('evening', 'off', at(23, 21)), false)
  assert.equal((reviewDue as any)('evening', 'normal', at(23, 19)), false)
  assert.equal((reviewDue as any)('evening', 'normal', at(23, 20)), true)
  assert.equal(reviewDue('evening', 'normal', at(23, 21), '2026-12-23'), false)
  assert.equal(reviewDue('evening', 'less', at(25, 21), '2026-12-23'), false)
  assert.equal(reviewDue('evening', 'less', at(26, 21), '2026-12-23'), true)
  assert.equal(reviewDue('finding', 'normal', at(27, 9), '2026-12-21'), false)
  assert.equal(reviewDue('finding', 'normal', at(28, 9), '2026-12-21'), true)
})

test('AI messages carry their notes and to-dos, and vanish once any note they read is locked', () => {
  const storage = memoryStorage()
  const insight = { text: '改主意了', kind: 'link', refs: ['n2'], todos: [{ text: '问大家', due: null }], seen: ['n1', 'n2'] }
  saveReply(storage, 'note:n1', insight, 5)
  saveReview(storage, 'evening:2026-12-24', { ...insight, family: 'evening', at: digestTime })
  const notes = [note(1, '一'), note(2, '二')]
  const build = (prefs) => buildAssistantItems({
    items: notes.map((raw) => ({ type: 'note', raw, rawId: raw.id, time: Date.parse(raw.created_at) })), notes, todos: [], handled: new Set(),
    replies: readReplies(storage), reviews: readReviews(storage), prefs: { ...readPrefs(storage), replyAsked: true, ...prefs }, now, digestTime, weekTime: digestTime,
  })
  assert.equal(build({}).length, 0)
  const [reply, evening] = build({ reply: 'normal', evening: 'normal' })
  assert.deepEqual([reply.kind, reply.insight, reply.refs, reply.suggestions[0].text], ['reply', 'link', ['n2'], '问大家'])
  assert.equal(evening.key, 'evening:2026-12-24')
  assert.equal(assistantMood(reply), 'curious')
  assert.equal(forgetLocked(storage, notes), false)
  assert.equal(forgetLocked(storage, [notes[0], { ...notes[1], content: 'FLOTA-LOCK-1:x' }]), true)
  assert.deepEqual([readReplies(storage), readReviews(storage)], [{}, {}])
})
