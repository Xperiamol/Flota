const assert = require('node:assert/strict')
const path = require('node:path')
const { test, before, after } = require('node:test')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const StorageAdapter = require('../../electron/services/sync/StorageAdapter')
const TodoService = require('../../electron/services/TodoService')
const RepeatUtils = require('../../electron/utils/repeatUtils')
const { tr } = require('../../electron/utils/mainTr')

const manager = getInstance()
let storage, dao, todos, db
before(async () => {
  await manager.initialize(path.join(process.env.HOME, 'todo-merge.sqlite'))
  storage = new StorageAdapter()
  dao = storage.todoDAO
  todos = Object.assign(Object.create(TodoService.prototype), { todoDAO: dao })
  db = manager.getDatabase()
})
after(() => manager.close())

test('older recurring row can add completions without replacing any local field', () => {
  const row = dao.create({ content: 'local', due_date: '2026-05-01', repeat_type: 'daily', is_urgent: 1 })
  const update = db.prepare('UPDATE todos SET updated_at = ?, completions = ? WHERE id = ?')
  update.run('2026-04-30T12:00:00Z', '["2026-04-29","2026-04-28"]', row.id)
  const local = dao.findById(row.id)
  const cloud = { id: row.sync_id, content: 'old', due_date: '2026-04-29',
    repeat_type: 'daily', updated_at: '2026-04-29 12:00:00', completions: '["2026-04-29"]' }

  const changes = db.prepare('SELECT total_changes()').pluck()
  const before = changes.get()
  storage.upsertTodo(cloud, false)
  assert.equal(changes.get(), before, 'a union with no new dates does not write')

  storage.upsertTodo({ ...cloud, completions: '["2026-04-30"]' }, false)
  assert.deepEqual(dao.findById(row.id), { ...local,
    completions: '["2026-04-28","2026-04-29","2026-04-30"]' })
})

test('deleting and restoring advance the clock even when the existing timestamp is ahead', () => {
  const row = dao.create({ content: 'undo' })
  db.prepare('UPDATE todos SET updated_at = ? WHERE id = ?').run('2099-01-01T00:00:00Z', row.id)
  dao.softDelete(row.id)
  const tombstone = storage.getTodoById(row.sync_id)
  assert.equal(dao.findByIdIncludeDeleted(row.id).updated_at, '2099-01-01 00:00:01')
  dao.restore(row.id)
  assert.equal(dao.findById(row.id).updated_at, '2099-01-01 00:00:02')
  storage.upsertTodo(tombstone)
  assert.equal(dao.findById(row.id).is_deleted, 0)
})

test('setting completion is idempotent and rejects a parent with open children', () => {
  const parent = dao.create({ content: 'parent' })
  const child = dao.create({ content: 'child', parent_todo_id: parent.sync_id })
  assert.throws(() => todos.setTodoCompleted(parent.id, true), {
    message: tr('这条待办还有没完成的子任务，先在待办里处理'),
  })
  assert.deepEqual(todos.setTodoCompleted(parent.id, false), parent)
  assert.equal(todos.setTodoCompleted(child.id, true).is_completed, 1)
  const done = todos.setTodoCompleted(parent.id, true)
  assert.equal(done.is_completed, 1)
  const changes = db.prepare('SELECT total_changes()').pluck()
  const before = changes.get()
  assert.deepEqual(todos.setTodoCompleted(parent.id, true), done)
  assert.equal(changes.get(), before)
})

test('setting recurring completion reads today even after advancing the due date', () => {
  const today = RepeatUtils.todayKey()
  const row = dao.create({ content: 'repeat', due_date: today, repeat_type: 'daily' })
  const checked = todos.setTodoCompleted(row.id, true)
  assert.deepEqual(JSON.parse(checked.completions), [today])
  assert.ok(checked.due_date > today)
  assert.deepEqual(todos.setTodoCompleted(row.id, true), checked)
  assert.deepEqual(JSON.parse(todos.setTodoCompleted(row.id, false).completions), [])
})

test('priority totals count open main tasks and exclude subtasks in every quadrant', () => {
  const before = dao.getPriorityStats()
  for (const [quadrant, important, urgent] of [
    ['urgent', 1, 1], ['important', 1, 0], ['normal', 0, 1], ['low', 0, 0],
  ]) {
    const priority = { is_important: important, is_urgent: urgent }
    const parent = dao.create({ content: `Parent ${quadrant}`, ...priority })
    dao.create({ content: `Child ${quadrant}`, parent_todo_id: parent.sync_id, ...priority })
    const completed = dao.create({ content: `Completed ${quadrant}`, ...priority })
    dao.update(completed.id, { is_completed: 1 })
    const deleted = dao.create({ content: `Deleted ${quadrant}`, ...priority })
    dao.softDelete(deleted.id)
  }
  assert.deepEqual(dao.getPriorityStats(), Object.fromEntries(
    Object.entries<number>(before).map(([quadrant, count]) => [quadrant, count + 1]),
  ))
})

after(() => {
  process.on('exit', (code) => {
    if (code === 0) console.log('RESULT 5 SQLite tests passed')
  })
})
