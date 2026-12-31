import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildGreeting, buildGreetingDetails, timeGreeting } from '../../src/utils/greeting.ts'
import greetingService from '../../electron/services/aichat/greeting.js'

const { buildGreetingMessages, createGreeting, parseGreeting } = greetingService

const now = new Date(2026, 11, 21, 13)
const at = (day, hour = 0, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString()
const todo = (content, due_date?, rest = {}) => ({ content, due_date, ...rest })
const note = (title, day, content = '') => ({ id: title, title, updated_at: at(day), content })
const greet = options => buildGreeting({ now, ...options })

test('time boundaries, names and Christmas', () => {
  for (const [hour, expected] of [[0, '夜深了'], [4, '夜深了'], [5, '早上好'], [8, '早上好'],
    [9, '上午好'], [11, '上午好'], [12, '中午好'], [13, '中午好'], [14, '下午好'],
    [17, '下午好'], [18, '晚上好'], [22, '晚上好'], [23, '夜深了']] as const) {
    assert.equal(timeGreeting(new Date(2026, 11, 21, hour)), expected)
  }
  assert.equal(greet({}).title, '中午好')
  assert.equal(greet({ name: '   ' }).title, '中午好')
  assert.equal(greet({ name: ' 小明 ' }).title, '中午好，小明')
  assert.equal(greet({ name: '小明', christmas: true }).title, '圣诞快乐，小明')
})

test('imminent, overdue and today in priority order, with local clock times', () => {
  const imminent = todo('提交方案', at(21, 15))
  const today = [todo('付房租', '2026-12-21'), todo('开会', at(21, 17))]
  const overdue = [todo('归还图书', '2026-12-19'), todo('发邮件', at(21, 12))]
  const notes = [note('会议记录', 21, '- [ ] 发会议纪要')]
  assert.equal(greet({ todos: [today[1], ...overdue, imminent, today[0]], notes }).line, '15:00 要「提交方案」')
  assert.equal(greet({ todos: [...today, ...overdue], notes }).line, '有 2 项逾期，最早的是「归还图书」')
  const result = greet({ todos: today, notes })
  assert.equal(result.line, '今天要做 2 件事，先从「付房租」开始？')
  assert.equal(result.suggestions[0].label, '排一下今天的顺序')
  assert.match(result.suggestions[0].prompt, /付房租.*开会/)
  assert.equal(greet({ todos: [todo('三小时后', at(21, 16))] }).line, '16:00 要「三小时后」')
  assert.equal(greet({ todos: [todo('三小时以后', at(21, 16, 1))] }).line, '今天要做 1 件事，先从「三小时以后」开始？')
})

test('unhandled follow-ups, existing todos and recently edited notes', () => {
  const notes = [note('会议记录', 20, '- [ ] 发会议纪要\n- [ ] 整理会议材料')]
  const followUp = buildGreetingDetails({ now, notes })
  assert.equal(followUp.line, '「会议记录」里还有 2 件事没安排')
  assert.equal(followUp.target.noteId, '会议记录')
  assert.match(followUp.suggestions[0].prompt, /会议记录/)
  const handled = new Set(['会议记录|发会议纪要'])
  const todos = [todo('整理会议材料', '2026-12-24', { is_completed: 1 })]
  assert.equal(greet({ notes, todos, handled }).line, '上次写到「会议记录」')
  assert.equal(greet({ notes: [note('项目计划', 19)] }).line, '上次写到「项目计划」')
  assert.equal(greet({ notes: [note('项目计划', 18)] }).line, '今天没有待办，想记点什么？')
  assert.equal(greet({ now: new Date(2026, 11, 21, 23), notes: [note('项目计划', 18)] }).line, '今天没有要赶的事')
})

test('a first visit ignores the guide; suggestions fit and offer a weekly review on Friday afternoon', () => {
  const guide = { ...note('使用说明', 21), sync_id: 'seed-note-1' }
  assert.equal(greet({ notes: [guide] }).line, '写下第一条，或者直接问我')
  const title = '这是一个非常长的笔记标题用于验证显示时真的会截断'
  const { line, suggestions } = greet({ now: new Date(2026, 11, 25, 14), notes: [note(title, 25)] })
  assert.equal(line, `上次写到「${title.slice(0, 16)}…」`)
  assert.ok(suggestions.some(item => item.label === '写本周小结'))
  assert.ok(suggestions.some(item => item.prompt.includes(title)))
  assert.ok(suggestions.every(item => Array.from(item.label).length <= 14))
  assert.ok(suggestions.length <= 3)
  assert.ok(greet({}).suggestions.some(item => item.label === '整理最近的笔记'))
})

test('locked, deleted, archived and completed records cannot become facts or suggestions', () => {
  const notes = [
    note('秘密笔记', 21, 'FLOTA-LOCK-1:payload'),
    { ...note('回收站笔记', 21), is_deleted: 1 },
    { ...note('归档笔记', 21), archived: true },
  ]
  const todos = ['is_deleted', 'archived', 'completed'].map(flag => todo(flag, '2026-12-19', { [flag]: true }))
  todos.push(todo('FLOTA-LOCK-1:todo', '2026-12-19'))
  todos.push(todo('重复完成', at(21, 14), { repeat_type: 'daily', completions: '["2026-12-21"]' }))
  const result = greet({ notes, todos })
  assert.equal(result.line, '今天没有待办，想记点什么？')
  assert.doesNotMatch(JSON.stringify(result), /秘密|回收站|归档|is_deleted|completed|archived|LOCK|重复完成/)
})

test('midnight does not make tomorrow imminent and date-only due dates stay local', () => {
  const todos = [todo('早餐', at(22, 1)), todo('买菜', '2026-12-21')]
  const before = greet({ now: new Date(2026, 11, 21, 23, 59), todos })
  assert.equal(before.line, '今天要做 1 件事，先从「买菜」开始？')
  assert.equal(greet({ now: new Date(2026, 11, 22, 0), todos }).line, '01:00 要「早餐」')
})

test('only recent notes need follow-up extraction when there are 5000 notes', () => {
  const notes = Array.from({ length: 5000 }, (_, index) => ({
    ...note(`笔记 ${index}`, 20), content: '- [ ] 做一件事\n'.repeat(20),
  }))
  const start = performance.now()
  assert.match(greet({ notes }).line, /还有 1 件事没安排/)
  assert.ok(performance.now() - start < 200)
})

test('parseGreeting trims surrounding quotes, rejects empty and enforces the length limit', () => {
  assert.equal(parseGreeting('  “先写会议纪要。”  '), '先写会议纪要。')
  assert.equal(parseGreeting('先做「会议纪要」'), '先做「会议纪要」')
  assert.equal(parseGreeting('「」'), null)
  assert.equal(parseGreeting(null), null)
  assert.equal(parseGreeting('字'.repeat(60)), '字'.repeat(60))
  assert.equal(parseGreeting('字'.repeat(61)), null)
})

test('AI gets only visible titles and five preference memories, once per day', async () => {
  let calls = 0
  const notes = [
    note('公开笔记', 21, '不发送正文'),
    note('锁定笔记', 21, 'FLOTA-LOCK-1:payload'),
    { ...note('删除笔记', 21), is_deleted: 1 },
    { ...note('归档笔记', 21), archived: 1 },
  ]
  const generate = async (messages, options) => {
    calls += 1
    const data = JSON.parse(messages[1].content)
    assert.deepEqual(data.today, ['现存待办'])
    assert.deepEqual(data.recentNotes, ['公开笔记'])
    assert.equal(data.preferences.length, 5)
    assert.equal(options.timeoutMs, 15_000)
    return { content: '“今天先做手头的待办。”' }
  }
  const setup = {
    generate,
    noteDAO: { findAll: () => ({ notes }) },
    todoDAO: { findDueToday: () => [todo('现存待办'), todo('删除待办', null, { is_deleted: 1 }), todo('已做完', null, { is_completed: 1 })] },
    mem0Service: { getProfileMemories: async () => Array.from({ length: 7 }, (_, index) => ({ content: `偏好 ${index}` })) },
  }
  const request = createGreeting(setup)
  assert.match(buildGreetingMessages({}, [])[0].content, /不超过40字/)
  assert.deepEqual(await Promise.all([request(), request()]), Array(2).fill('今天先做手头的待办。'))
  notes[0].content = 'FLOTA-LOCK-1:new'
  assert.equal(await request(), null)
  assert.equal(calls, 1)
})
