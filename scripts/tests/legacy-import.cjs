// 旧版（V1）备份要把笔记、待办和设置都真正写进来；CalDAV 按远程编号能找回本地待办
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const print = console.log.bind(console)
console.log = () => {}
const Module = require('node:module')
const load = Module._load
Module._load = function (request, ...rest) {
  const loaded = load.call(this, request, ...rest)
  return request === 'electron' ? { ...loaded, ipcMain: { handle() {}, on() {} } } : loaded
}

;(async () => {
  const manager = require('../../electron/dao/DatabaseManager').getInstance()
  await manager.initialize()
  const NoteService = require('../../electron/services/NoteService')
  const TodoService = require('../../electron/services/TodoService')
  const SettingsService = require('../../electron/services/SettingsService')
  const DataImportService = require('../../electron/services/DataImportService')
  const CalDAVSyncService = require('../../electron/services/CalDAVSyncService')
  const todos = new TodoService()
  const settings = new SettingsService()
  const service = new DataImportService(new NoteService(), settings, {}, todos)

  const filePath = path.join(fs.mkdtempSync(path.join(os.homedir(), 'legacy-')), 'v1.json')
  fs.writeFileSync(filePath, JSON.stringify({
    version: '1.0',
    data: {
      notes: [{ id: 1, text: '旧笔记' }],
      todos: [
        { id: 1, text: '重要且紧急', done: false, ddl: '2026-03-04', quadrant: 1 },
        { id: 2, text: '已经做完', done: true, ddl: null, quadrant: null }
      ],
      settings: { theme: 'dark', backgroundBlur: 7, customColors: { primaryColor: '#123456' } }
    }
  }))
  const result = await service.importNotes({ filePath })
  assert.equal(result.success, true, result.error)
  assert.deepEqual(result.data.details.settings, { success: true, error: null })
  assert.equal(result.data.details.todos.successCount, 2)

  const all = todos.getAllTodos()
  const urgent = all.find((todo) => todo.content === '重要且紧急')
  const done = all.find((todo) => todo.content === '已经做完')
  assert.ok(urgent && done, '待办没有写进数据库')
  assert.deepEqual([urgent.is_important, urgent.is_urgent, urgent.is_completed, urgent.due_date], [1, 1, 0, '2026-03-04'])
  assert.equal(done.is_completed, 1)

  const { data } = await settings.getAllSettings()
  assert.equal(data.primaryColor, '#123456')
  assert.equal(data.backgroundBlur, 7)

  const lookup = Object.assign(Object.create(CalDAVSyncService.prototype), {
    syncMappings: new Map([[`todo_${urgent.id}`, 'remote-1']]),
    todoDAO: todos.todoDAO
  })
  assert.equal(lookup.findTodoByUid('remote-1').content, '重要且紧急')

  print('RESULT legacy import ok')
  process.exit(0)
})().catch((error) => {
  print('ERROR', error.stack)
  process.exit(1)
})
