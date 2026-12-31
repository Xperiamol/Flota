// CalDAV 双向同步：只传改过的一边，不丢说明、不重复建待办、不空刷修改时间
// 默认用内存里的日历；CALDAV_URL=<日历地址> CALDAV_USER= CALDAV_PASSWORD= 时连真实服务器（日历会被写入）
const assert = require('node:assert/strict')
const print = console.log.bind(console)
console.log = () => {}
const Module = require('node:module')
const load = Module._load
Module._load = function (request, ...rest) {
  const loaded = load.call(this, request, ...rest)
  return request === 'electron' ? { ...loaded, ipcMain: { handle() {}, on() {} } } : loaded
}

/** 只实现同步用到的三个方法 */
const memoryClient = () => {
  const files = new Map<string, { data: string, etag: string }>()
  let version = 0
  const put = (url: string, data: string) => { files.set(url, { data, etag: `"${++version}"` }); return { ok: true, status: 201 } }
  return {
    fetchCalendarObjects: async () => [...files].map(([url, file]) => ({ url, ...file })),
    createCalendarObject: async ({ calendar, filename, iCalString }) => put(calendar.url + filename, iCalString),
    updateCalendarObject: async ({ calendarObject: { url, data, etag } }) =>
      files.get(url)?.etag === etag ? put(url, data) : { ok: false, status: 412 }
  }
}

;(async () => {
  const manager = require('../../electron/dao/DatabaseManager').getInstance()
  await manager.initialize()
  const db = manager.getDatabase()
  const TodoDAO = require('../../electron/dao/TodoDAO')
  const CalDAVSyncService = require('../../electron/services/CalDAVSyncService')
  const todos = new TodoDAO()
  const calendarUrl = process.env.CALDAV_URL || 'https://calendar.test/me/'
  const config = {
    enabled: true, serverUrl: new URL('/', calendarUrl).href, calendarUrl, syncInterval: '30', syncDirection: 'bidirectional',
    username: process.env.CALDAV_USER || 'me', password: process.env.CALDAV_PASSWORD || 'me'
  }
  const fake = memoryClient()
  const start = async () => {
    const service = new CalDAVSyncService()
    await service.saveConfig(config)
    service.stopAutoSync()
    if (!process.env.CALDAV_URL) service.davClient = fake
    return service
  }
  let service = await start()
  let notified = 0
  const sync = async () => {
    service.onTodosChanged = () => { notified++ }
    const result = await service.syncNow()
    assert.deepEqual(result.errors, [])
    return [result.localToRemote, result.remoteToLocal]
  }
  /** 模拟在日历 App 里改动：直接改服务器上的条目 */
  const editRemote = async (match: string, change: (text: string) => string) => {
    const client = await service.initClient()
    const objects = await client.fetchCalendarObjects({
      calendar: { url: calendarUrl }, urlFilter: Boolean,
      filters: [{ 'comp-filter': { _attributes: { name: 'VCALENDAR' }, 'comp-filter': { _attributes: { name: 'VTODO' } } } }]
    })
    const found = objects.find((object) => object.data.includes(match))
    assert.ok(found, `日历里没有 ${match}`)
    const response = await client.updateCalendarObject({ calendarObject: { ...found, data: change(found.data) } })
    assert.ok(response.ok, `HTTP ${response.status}`)
  }

  const lockedId = '11111111-2222-4333-8444-555555555555'
  db.prepare("INSERT INTO notes (sync_id, title, content, note_type) VALUES (?, '私密', 'FLOTA-LOCK-1:x', 'markdown')").run(lockedId)
  const secret = `看 [私密](app://note/${lockedId})`
  const plain = todos.create({ content: '买菜', description: '第一行\n第二行，逗号;分号', due_date: '2026-03-04', is_important: 1, is_urgent: 1 })
  const timed = todos.create({ content: '开会', due_date: '2026-03-04T02:30:00.000Z' })
  const linked = todos.create({ content: '带加锁链接', description: secret })
  const repeating = todos.create({ content: '每天喝水', repeat_type: 'daily', due_date: '2026-03-04' })
  const done = todos.create({ content: '已经做完', is_completed: 1 })
  db.prepare("UPDATE todos SET updated_at = '2026-01-01 00:00:00'").run()
  const touched = () => db.prepare("SELECT content FROM todos WHERE updated_at <> '2026-01-01 00:00:00' ORDER BY id").all().map((todo) => todo.content)

  assert.deepEqual(await sync(), [5, 0])
  assert.deepEqual(await sync(), [0, 0], '没有改动时不应再传')
  assert.deepEqual(touched(), [], '同步不该刷新修改时间')
  await editRemote('SUMMARY:已经做完', (text) => { assert.match(text, /STATUS:COMPLETED/); return text })
  await editRemote('SUMMARY:买菜', (text) => { assert.match(text, /DUE;VALUE=DATE:20260304/); return text })
  assert.deepEqual((await sync())[0], 0)

  // 日历里改 → 本机跟着改
  await editRemote('SUMMARY:买菜', (text) => text.replace('SUMMARY:买菜', 'SUMMARY:买菜和水果').replace('NEEDS-ACTION', 'COMPLETED').replace('DATE:20260304', 'DATE:20260305')
    .replace('END:VTODO', 'BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:x\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VTODO'))
  await editRemote('SUMMARY:带加锁链接', (text) => text.replace('NEEDS-ACTION', 'COMPLETED').replace(/DESCRIPTION:[^\r]*/, 'DESCRIPTION:日历里改过'))
  await editRemote('SUMMARY:每天喝水', (text) => text.replace('NEEDS-ACTION', 'COMPLETED'))
  assert.deepEqual(await sync(), [0, 2])
  assert.equal(notified, 1)
  const get = (todo) => todos.findById(todo.id)
  assert.deepEqual([get(plain).content, get(plain).is_completed, get(plain).due_date, get(plain).description, get(plain).is_urgent],
    ['买菜和水果', 1, '2026-03-05', '第一行\n第二行，逗号;分号', 1])
  assert.deepEqual([get(linked).is_completed, get(linked).description], [1, secret], '加锁链接不能丢')
  assert.equal(get(repeating).is_completed, 0, '重复待办按天完成，不能整条标完')
  assert.equal(get(timed).due_date, '2026-03-04T02:30:00.000Z')
  assert.deepEqual(await sync(), [0, 0])

  // 本机改 → 日历跟着改，日历 App 加的提醒还在；两边都改以本机为准
  todos.update(plain.id, { content: '买菜改', is_completed: 0, is_urgent: 0 })
  await editRemote('SUMMARY:开会', (text) => text.replace('SUMMARY:开会', 'SUMMARY:远程改的'))
  todos.update(timed.id, { content: '本机改的' })
  assert.deepEqual(await sync(), [2, 0])
  await editRemote('SUMMARY:买菜改', (text) => {
    assert.match(text, /BEGIN:VALARM/)
    assert.match(text, /STATUS:NEEDS-ACTION/)
    assert.doesNotMatch(text, /URGENT|\nCOMPLETED:/)
    return text
  })
  await editRemote('SUMMARY:本机改的', (text) => text)

  // 日历里新建的导入一次；别的设备传的、早做完的不导入；重启后不重复
  const client = await service.initClient()
  const add = async (uid: string, lines: string[]) => {
    const response = await client.createCalendarObject({ calendar: { url: calendarUrl }, filename: `${uid}.ics`,
      iCalString: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//t//t//EN', ...lines.includes('ZONE') ? ['BEGIN:VTIMEZONE', 'TZID:Asia/Tokyo', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'END:STANDARD', 'END:VTIMEZONE'] : [],
        'BEGIN:VTODO', `UID:${uid}`, 'DTSTAMP:20260101T000000Z', ...lines.filter((line) => line !== 'ZONE'), 'END:VTODO', 'END:VCALENDAR', ''].join('\r\n') })
    assert.ok(response.ok, `HTTP ${response.status}`)
  }
  await add('outside-1', ['ZONE', 'SUMMARY:日历里新建', 'PRIORITY:1', 'DUE;TZID=Asia/Tokyo:20260304T090000'])
  await add('outside-2', ['SUMMARY:早就做完', 'STATUS:COMPLETED'])
  await add('Flota-todo-9-1@Flota.app', ['SUMMARY:另一台电脑的待办'])
  assert.deepEqual(await sync(), [0, 1])
  const imported = db.prepare("SELECT * FROM todos WHERE content = '日历里新建'").get()
  assert.deepEqual([imported.is_important, imported.due_date], [1, '2026-03-04T00:00:00.000Z'])
  service = await start()
  assert.deepEqual(await sync(), [0, 0])

  // 本机删掉的不会被日历带回来
  todos.softDelete(done.id)
  assert.deepEqual(await sync(), [0, 0])
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM todos WHERE is_deleted = 0').get().n, 5)

  print('RESULT caldav sync ok')
  process.exit(0)
})().catch((error) => {
  print('ERROR', error.stack)
  process.exit(1)
})
