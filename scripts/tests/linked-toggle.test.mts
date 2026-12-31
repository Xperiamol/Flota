import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

async function loadRenderer(source, invoke?, globals = {}) {
  const result = await build({
    stdin: { contents: source, resolveDir: process.cwd() },
    bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'silent',
  })
  const module = { exports: {} as any }
  vm.runInNewContext(result.outputFiles[0].text, {
    module, require: createRequire(import.meta.url), console, Date, setTimeout, clearTimeout,
    window: { electronAPI: { invoke }, addEventListener() {}, removeEventListener() {} },
    ...globals,
  })
  return module.exports
}

test('linked completion writes serially per ID and keeps only the latest queued target', async () => {
  const { promise: blocked, resolve: release } = Promise.withResolvers<void>()
  const calls = []
  const { setLinkedTodo } = await loadRenderer(
    "export { setLinkedTodo } from './src/utils/linkedToggle.ts'",
    async (channel, id, target) => {
      assert.equal(channel, 'todo:setCompleted')
      calls.push([id, target])
      if (id === 1 && calls.length === 1) {
        await blocked
        return { success: false, error: 'open subtasks' }
      }
      return { success: true, data: { id, is_completed: Number(target) } }
    },
  )
  const first = setLinkedTodo(1, true)
  const intermediate = setLinkedTodo(1, true)
  const last = setLinkedTodo(1, false)
  const other = await setLinkedTodo(2, true)
  assert.equal(other.is_completed, 1)
  assert.deepEqual(calls, [[1, true], [2, true]])
  release()
  const result = await last
  await Promise.all([first, intermediate])
  assert.equal(result.is_completed, 0)
  assert.deepEqual(calls, [[1, true], [2, true], [1, false]])
})

test('a future recurring checkbox is checked and can be cleared if completed today', async () => {
  const { getTodayStr, toDateKey, getTodoCompletionState } = await loadRenderer(
    "export * from './src/utils/todoDisplayUtils.ts'",
  )
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const recurring = { repeat_type: 'daily', due_date: toDateKey(tomorrow), completions: [getTodayStr()] }
  assert.equal(getTodoCompletionState(recurring).completed, true)
  assert.equal(getTodoCompletionState(recurring).disabled, false)
  assert.equal(getTodoCompletionState({ ...recurring, completions: [] }).completed, false)
  assert.equal(getTodoCompletionState({ ...recurring, completions: [] }).disabled, true)
})

test('a failed optimistic child completion cannot complete its parent', async () => {
  const { promise: delayed, resolve: finish } = Promise.withResolvers<void>()
  const children = [{ id: 1, is_completed: 0 }, { id: 2, is_completed: 0 }]
  const parent = { id: 3, sync_id: 'parent', is_completed: 0 }
  let stored = children
  let visible = { parent: children }
  let busy = new Set()
  const errors = []
  const { toggleSubtask } = await loadRenderer(
    "export { toggleSubtask } from './src/utils/toggleSubtask.ts'",
    async (channel, id) => {
      if (channel === 'todo:getSubtasks') {
        assert.equal(id, 'parent')
        return stored
      }
      assert.equal(channel, 'todo:toggleComplete')
      if (id === 1) {
        await delayed
        return { success: false, error: 'save failed' }
      }
      assert.equal(id, 2)
      const updated = { id, is_completed: 1 }
      stored = [stored[0], updated]
      return updated
    },
  )
  const toggle = child => toggleSubtask({
    parentSyncId: 'parent', subtask: child, subtaskBusyIds: busy,
    getParentTodo: () => parent,
    setSubtaskBusyIds: update => { busy = update(busy) },
    setSubtasksByParent: update => { visible = update(visible) },
    setCelebratingTodos: () => assert.fail('parent completion animation started'),
    onChildError: error => errors.push(error.message),
  })
  const first = toggle(children[0])
  assert.equal(visible.parent[0].is_completed, 1)
  await toggle(children[1])
  finish()
  await first
  assert.deepEqual(errors, ['save failed'])
  assert.deepEqual(visible.parent.map(child => child.is_completed), [0, 1])
})

test('destroying a linked editor immediately writes its pending rename and tracks it until completion', async () => {
  const { promise: blocked, resolve: finish } = Promise.withResolvers<void>()
  const todo = { id: 1, sync_id: 'todo', content: 'original' }
  const writes = []
  const { LinkedTaskItem, todoReferenceStore, flushEditorSaves } = await loadRenderer(`
    export { LinkedTaskItem } from './src/components/editor/extensions/LinkedTaskItem.ts'
    export { todoReferenceStore } from './src/hooks/useTodoReferences.ts'
    export { flushEditorSaves } from './src/utils/editorSaveRegistry.ts'
  `, async (channel, _id, patch) => {
    if (channel === 'todo:getAll') return [todo]
    assert.equal(channel, 'todo:update')
    writes.push(patch.content)
    await blocked
    Object.assign(todo, patch)
    return todo
  })
  const makeDoc = text => ({ descendants(fn) {
    fn({ type: { name: 'taskItem' }, attrs: { todoRef: 'todo' }, firstChild: { textContent: text } }, 1)
  } })
  const editor = { state: { doc: makeDoc(todo.content) } }
  const extension = { options: { linking: true }, editor, storage: {} as any }
  const { onCreate, onTransaction, onDestroy } = LinkedTaskItem.config
  onCreate.call(extension)
  todoReferenceStore.setState({ todos: [todo] })
  const before = editor.state.doc
  editor.state.doc = makeDoc('renamed')
  onTransaction.call(extension, {
    transaction: { docChanged: true, before, doc: editor.state.doc, steps: [], getMeta() {} },
  })
  onDestroy.call(extension)
  assert.deepEqual(writes, ['renamed'])
  assert.equal(extension.storage.seenText.get('todo'), 'original')
  let flushed = false
  const flush = flushEditorSaves().then(() => { flushed = true })
  await Promise.resolve()
  assert.equal(flushed, false)
  finish()
  await flush
  assert.equal(todo.content, 'renamed')
  assert.equal(extension.storage.seenText.get('todo'), 'renamed')
})
