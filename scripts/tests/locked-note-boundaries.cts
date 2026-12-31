const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const NoteService = require('../../electron/services/NoteService')
const TagService = require('../../electron/services/TagService')
const MCPServer = require('../../electron/services/MCPServer')
const PluginManager = require('../../electron/services/PluginManager')
const WidgetService = require('../../electron/services/widgets/WidgetService')
const ClipService = require('../../electron/services/clipper/ClipService')
const AIChatService = require('../../electron/services/aichat')
const Mem0Service = require('../../electron/services/Mem0Service')
const HistoricalDataMigrationService = require('../../electron/services/HistoricalDataMigrationService')
const { getUserDataPath } = require('../../electron/utils/userDataPath')
const { read_whiteboard } = require('../../electron/services/aichat/tools/handlers/canvas')
const { create_todo, search_todos } = require('../../electron/services/aichat/tools/handlers/todos')
const TodoDAO = require('../../electron/dao/TodoDAO')
const { buildContextSection } = require('../../electron/services/aichat/systemPrompt')
const { filterNoteContext, hasLockedNoteHistory } = require('../../electron/services/aichat/noteContext')
const handlers = require('../../electron/services/aichat/tools/handlers/notes')

async function main() {
  const manager = getInstance()
  const dbPath = path.join(process.env.HOME, 'privacy.sqlite')
  await manager.initialize(dbPath)
  const noteService = new NoteService()
  const { noteDAO } = noteService
  const locked = (await noteService.createNote({
    title: 'private title',
    tags: ['private-tag', 'common-tag'],
    content: 'FLOTA-LOCK-1:' + 'envelope'.repeat(60),
    meta: { source: { type: 'clip', urlKey: 'https://example.test' } }
  })).data
  const normal = (await noteService.createNote({
    title: 'public title',
    tags: ['common-tag'],
    content: 'ordinary body'
  })).data
  const { id, sync_id: syncId } = locked
  const services = { noteService, noteDAO, tagService: new TagService(), getCurrentNote: () => noteDAO.findById(id) }
  const mcp = new MCPServer(services)
  const widget = new WidgetService({ noteService })
  widget.resolveContext = () => ({})
  widget.assertPermission = () => {}
  const rpc = (method, args) => widget.handleRpc({}, method, args)
  const plugin = Object.create(PluginManager.prototype)
  let reply
  Object.assign(plugin, {
    services, pluginWorkers: new Map([['test', { postMessage: value => { reply = value } }]]),
    pluginStates: new Map([['test', { permissions: { 'notes:read:full': true } }]]),
    assertPermission() {}, logger: { info() {}, error() {} }
  })
  const plug = async (scope, action, payload?) => {
    await plugin.handleRpc('test', { requestId: 1, scope, action, payload })
    return reply
  }
  const absent = value => assert.doesNotMatch(JSON.stringify(value), /private title|private-tag|FLOTA-LOCK-1:/)
  const failures = []
  const check = async (name, fn) => {
    try {
      await fn()
      assert.deepEqual(noteDAO.findById(id), locked, 'protected note should remain unchanged')
    } catch (error) {
      failures.push(`${name}: ${error.message}`)
      noteDAO.getDB().prepare('UPDATE notes SET title = ?, content = ?, tags = ?, is_deleted = 0 WHERE id = ?')
        .run(locked.title, locked.content, locked.tags, id)
    }
  }
  await check('share targets cover locked notes without hiding public namesakes', async () => {
    const target = noteDAO.findSharePrivateTargets().find(row => row.id === locked.id)
    assert.ok(target, 'locked note must be listed')
    const title = locked.title
    assert.equal(target.title, title)
    const twin = (await noteService.createNote({ title, content: 'public' })).data
    assert.equal(noteDAO.findSharePrivateTargets().find(row => row.id === locked.id).title, null)
    noteDAO.getDB().prepare('DELETE FROM notes WHERE id = ?').run(twin.id)
  })
  await check('current note handlers', async () => {
    for (const [name, args] of [
      ['get_current_note', {}], ['read_current_note', {}],
      ['search_in_current_note', { query: 'envelope' }], ['summarize_current_note_section', {}]
    ] as [string, any][]) {
      const result = JSON.parse(await handlers[name](args, {}, services))
      absent(result)
      assert.ok(result.error, name)
    }
  })
  await check('images need an unlocked current note with a matching reference', async () => {
    const dir = path.join(getUserDataPath(), 'images')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'fixture.png'), 'fixture-image')
    const args = { path: 'images/fixture.png' }
    const result = JSON.parse(await handlers.read_note_image(args, {}, services))
    assert.ok(result.error)
    const publicImage = await handlers.read_note_image(args, {}, {
      getCurrentNote: () => ({ id: normal.id, content: '![](images/fixture.png)' })
    })
    assert.match(JSON.parse(publicImage).delivered_image, /^data:image\/png;base64,/)
  })
  await check('prompt context', () => {
    const result = buildContextSection({ currentNote: locked, relatedNotes: [locked, normal] })
    absent(result)
    assert.match(result, /public title/)
    const staleSnapshot = { ...locked, content: 'old plain text' }
    absent(filterNoteContext({ currentNote: staleSnapshot, relatedNotes: [staleSnapshot] }, noteId => noteDAO.findById(noteId)))
    assert.equal(hasLockedNoteHistory([{
      role: 'toolResult', toolName: 'read_note',
      content: [{ type: 'text', text: JSON.stringify(staleSnapshot) }]
    }], [], noteId => noteDAO.findById(noteId)), true)
  })
  await check('Agent proposal and writes', async () => {
    const chat = Object.assign(Object.create(AIChatService.prototype), { noteDAO })
    assert.ok(chat._prepareNoteEdit({ id, content: 'overwrite' }).error)
    assert.ok(JSON.parse(await handlers.edit_note({ id, title: 'overwrite' }, {}, services)).error)
    const batch = JSON.parse(await handlers.edit_notes({ edits: [{ id, tags: 'overwrite' }] }, {}, services))
    assert.equal(batch.failed, 1)
    const delayed = JSON.parse(await chat._executeTool('edit_note', { id, title: 'confirmed' }, { requireConfirmation: false }))
    assert.ok(delayed.error)
    const canvas = JSON.parse(await read_whiteboard({ note_id: id }, {}, services))
    assert.match(canvas.error, /不存在/)
    const canvasUpdate = JSON.parse(await chat._executeTool('update_whiteboard', { target_note_id: id, canvas: {} }))
    assert.equal(canvasUpdate.success, false)
  })
  await check('MCP lookups and search', async () => {
    assert.equal((await mcp.getNote({ id })).success, false)
    for (const result of [
      await mcp.listNotes({ pageSize: 1 }), await mcp.searchNotes({ keyword: 'title', limit: 1 }),
      await mcp.getNotesByTag({ tag: 'common-tag' })
    ]) {
      absent(result)
      assert.match(JSON.stringify(result), /public title/)
    }
  })
  await check('MCP writes including vault-token payload', async () => {
    assert.equal((await mcp.updateNote({ id, title: 'overwrite' })).success, false)
    assert.equal((await mcp.updateNote({ id, content: 'overwrite', expectedVaultContent: locked.content })).success, false)
  })
  await check('widget list and direct IDs', async () => {
    absent(await rpc('notes.list', { withContent: true }))
    assert.deepEqual(await rpc('notes.list', { source: 'clip', withContent: true }), [])
    assert.equal(await rpc('notes.get', { id: syncId }), null)
    await assert.rejects(rpc('notes.update', { id, title: 'overwrite' }))
    assert.equal((await rpc('notes.get', { id: normal.id })).title, normal.title)
  })
  await check('plugin reads, counts, updates and deletes', async () => {
    absent(await plug('notes', 'list', { includeLocked: true }))
    assert.equal((await plug('notes', 'findById', { id })).result, null)
    assert.equal((await plug('analytics', 'notesStats', {})).result.total, 1)
    assert.equal((await plug('notes', 'update', { id, data: { tags: 'overwrite' } })).success, false)
    assert.equal((await plug('notes', 'delete', { id })).success, false)
  })
  await check('tag catalog and internal files', async () => {
    const tags = await mcp.listTags()
    absent(tags)
    assert.match(JSON.stringify(tags), /common-tag/)
    absent(await plug('tags', 'list'))
    const internal = path.join(getUserDataPath(), 'images', 'fixture.png')
    const alias = path.join(process.env.HOME, 'private-alias.png')
    fs.symlinkSync(internal, alias)
    assert.equal((await plug('filesystem', 'readFile', { filePath: alias })).success, false)
    widget.dialog = { showOpenDialog: async () => ({ filePaths: [alias] }) }
    await assert.rejects(rpc('files.pick', {}), /内部文件不可访问/)
  })
  await check('clip duplicate and inference', async () => {
    let calls = 0
    const clip = new ClipService({
      noteService, aiService: { getConfig: async () => ({ success: true, data: { enabled: true, apiKey: 'fixture' } }) },
      getChatService: () => ({ _generatePlainText: async () => { calls++; return { content: '' } } })
    })
    const duplicate = await clip.saveClip({ url: 'https://example.test', kind: 'bookmark' })
    assert.equal(duplicate.duplicate, true)
    absent(duplicate)
    await clip.enrichWithAI(id, { summary: true, tags: true })
    assert.equal(calls, 0)
  })
  await check('annotation backend', async () => {
    const chat = Object.assign(Object.create(AIChatService.prototype), {
      noteDAO, _generatePlainText: async () => { throw Error('unexpected model call') }, logger: { warn() {} }
    })
    assert.equal((await chat.autoAnnotate(locked)).success, true)
  })
  await check('linked tasks retain the user title and omit private link labels', async () => {
    const todoDAO = new TodoDAO()
    todoDAO.create({ content: 'User task', description: `Keep this. [private title](app://note/${syncId})` })
    const args = { query: 'User task' }
    const [todo] = JSON.parse(await search_todos(args, {}, { todoDAO }))
    assert.equal(todo.content, 'User task')
    assert.match(todo.description, /Keep this/)
    absent(todo)
    const result = JSON.parse(await create_todo({
      content: 'Another user task', source_note_id: syncId, embed_in_note: true
    }, {}, { ...services, todoDAO }))
    assert.equal(result.success, true)
    assert.equal(result.embedded, false)
    absent(result)
  })
  await check('background memory indexing', async () => {
    const indexed = []
    const indexer = new HistoricalDataMigrationService({
      getSourceIndex: () => new Map(),
      upsertSourceMemory: async (_user, key, content) => {
        indexed.push({ key, content })
        return { added: true }
      }
    })
    indexer.config.settleMinutes = 0
    await indexer._syncNotes('fixture')
    absent(indexed)
    assert.deepEqual(indexed.map(row => row.key), [`note:${normal.id}`])
  })
  await check('memory lock transition and startup cleanup', async () => {
    const mem0 = new Mem0Service(dbPath, process.env.HOME)
    await mem0.initDatabase()
    mem0.initialized = true
    mem0.textToVector = async () => new Float32Array([1, 0])
    const db = manager.getDatabase()
    const insert = db.prepare(`INSERT INTO mem0_memories
      (user_id, content, metadata, source_key, memory_layer, created_at, updated_at, superseded_by)
      VALUES ('fixture', ?, ?, ?, ?, ?, ?, ?)`)
    const addMemory = (text, source, layer = 'artifact', superseded = null, metadata = {}) =>
      insert.run(text, JSON.stringify(metadata), source, layer, Date.now(), Date.now(), superseded)
    const newNote = (await noteService.createNote({ title: 'newly locked', content: 'was a public note' })).data
    const source = `note:${newNote.id}`
    try {
      const old = addMemory('derivedmarker old', source, 'profile')
      const replacement = await mem0.supersedeMemory('fixture', Number(old.lastInsertRowid), 'derivedmarker newest')
      assert.ok(replacement.id)
      addMemory('derivedmarker superseded', source, 'artifact', 777)
      addMemory('derivedmarker unlinked', null)
      assert.match(JSON.stringify(await mem0.getProfileMemories('fixture')), /derivedmarker newest/)
      assert.ok((await mem0.searchMemories('fixture', 'derivedmarker', { touch: false })).some(row => row.source_key === source))
      assert.equal((await noteService.updateNote(newNote.id, { content: locked.content })).success, true)
      assert.equal(db.prepare('SELECT count(*) AS count FROM mem0_memories WHERE source_key = ?').get(source).count, 0)
      assert.deepEqual(await mem0.getProfileMemories('fixture'), [])
      assert.deepEqual((await mem0.getMemories('fixture')).map(row => row.content), ['derivedmarker unlinked'])
      assert.deepEqual((await mem0.searchMemories('fixture', 'derivedmarker', { touch: false })).map(row => row.content), ['derivedmarker unlinked'])
      // Simulate an older database with linked rows that predate the cleanup triggers.
      db.exec('DROP TRIGGER clear_late_locked_note_memory')
      addMemory('derivedmarker legacy', null, 'artifact', 777, { source: 'user_note', note_id: newNote.id })
      assert.deepEqual((await mem0.getMemories('fixture')).map(row => row.content), ['derivedmarker unlinked'])
      mem0.close()
      db.close()
      await manager.initialize(dbPath)
      assert.deepEqual(manager.getDatabase().prepare('SELECT content FROM mem0_memories').all(), [{ content: 'derivedmarker unlinked' }])
      const unlocked = await noteService.updateNote(newNote.id, { content: 'restored', expectedVaultContent: locked.content })
      assert.equal(unlocked.data.content, 'restored')
    } finally {
      if (mem0.db) mem0.close()
    }
  })
  await check('trashed and purged notes stay out of AI history, memories and plugins', async () => {
    const trash = (await noteService.createNote({ title: 'trashed title', content: 'body in Trash' })).data
    const mem0 = new Mem0Service(dbPath, process.env.HOME)
    await mem0.initDatabase()
    mem0.initialized = true
    try {
      manager.getDatabase().prepare(`INSERT INTO mem0_memories (user_id, content, metadata, source_key, memory_layer, created_at, updated_at)
        VALUES ('trashcase', 'memory from Trash', '{}', ?, 'artifact', ?, ?)`).run(`note:${trash.id}`, Date.now(), Date.now())
      noteDAO.softDelete(trash.id)
      assert.deepEqual(await mem0.getMemories('trashcase'), [], 'memories of a trashed note')
      const result = text => [{ role: 'toolResult', toolName: 'read_note', content: [{ type: 'text', text }] }]
      const lookup = noteId => noteDAO.findByIdIncludeDeleted(noteId)
      assert.equal(hasLockedNoteHistory(result(JSON.stringify({ id: trash.id, content: 'body in Trash' })), [], lookup), true, 'trashed')
      assert.equal(hasLockedNoteHistory(result('{"id":987654,"content":"purged"}'), [], lookup), true, 'purged')
      assert.equal(hasLockedNoteHistory(result('{"results":[{"id":987654,"success":false}]}'), [], lookup), false, 'failed lookup')
      assert.equal(hasLockedNoteHistory(result(JSON.stringify({ id: normal.id })), [], lookup), false, 'live note')
      for (const [action, scope, payload] of [['list', 'notes', { includeDeleted: true }], ['filter', 'search', { conditions: { includeDeleted: true } }]]) {
        assert.doesNotMatch(JSON.stringify(await plug(scope, action, payload)), new RegExp(`trashed title|"noteIds":\\[[^\\]]*\\b${trash.id}\\b`), action)
      }
    } finally {
      mem0.close()
    }
  })
  if (failures.length) throw Error(failures.join('\n'))
  console.log('RESULT locked note boundaries passed')
}

main().catch(error => console.error('ERROR', error.stack))
