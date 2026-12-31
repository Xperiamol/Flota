import test from 'node:test'
import assert from 'node:assert/strict'
import { toggleTask } from '../web/src/tasks.js'

// i18n.js 加载时会设置网页语言
globalThis.document = { documentElement: {} }
const { group, isDone, todayKey, toggle } = await import('../web/src/todos.js')

test('只改点中的那个勾选框，代码块里的不算', () => {
  const text = '- [ ] 一\n```\n- [ ] 代码\n```\n> 1. [x] 二'
  assert.equal(toggleTask(text, 1, 2), '- [ ] 一\n```\n- [ ] 代码\n```\n> 1. [ ] 二')
  assert.equal(toggleTask(text, 0, 2), '- [x] 一\n```\n- [ ] 代码\n```\n> 1. [x] 二')
})

test('页面上的个数和正文对不上时不改', () => {
  assert.equal(toggleTask('- [ ] 一', 0, 2), null)
  assert.equal(toggleTask('- [ ] 一', -1, 1), null)
})

test('重复待办打勾后今天算完成并排到下一次，再点一下恢复', () => {
  const today = todayKey()
  const todo = { content: '喝水', repeat_type: 'daily', due_date: today, completions: '[]' }
  const done = { ...todo, ...toggle(todo) }
  assert.ok(isDone(done))
  assert.ok(done.due_date > today && done.due_date.length === 10)
  const back = { ...done, ...toggle(done) }
  assert.ok(!isDone(back))
  assert.equal(back.due_date, today)
})

test('还没到日子的重复待办不能提前打勾；普通待办直接切换', () => {
  assert.equal(toggle({ repeat_type: 'daily', due_date: '2999-01-01', completions: '[]' }), null)
  assert.deepEqual(toggle({ done: false }), { done: true })
})

test('待办分组：逾期、今天、没有日期、已完成', () => {
  const groups = group([{ id: 1, due_date: '2020-01-01' }, { id: 2, due_date: todayKey() }, { id: 3 }, { id: 4, done: true }])
  assert.deepEqual([groups.overdue, groups.today, groups.none, groups.done].map(list => list.map(todo => todo.id)), [[1], [2], [3], [4]])
})
