const assert = require('node:assert/strict')
const path = require('node:path')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const Mem0Service = require('../../electron/services/Mem0Service')
const { MemoryExtractor } = require('../../electron/services/aichat/memoryExtractor')
const { add_memory, update_memory } = require('../../electron/services/aichat/tools/handlers/memories')

const userId = 'current_user'
const retention = 30 * 86400000

async function checkLifecycle(memory) {
  const quote = '我长期习惯用中文交流，回答时请尽量简洁。'
  const conversationId = 'fixture-conversation'
  const content = '用户偏好简洁的中文回答'
  const extractor = new MemoryExtractor({
    mem0Service: memory,
    generate: async () => ({ content: JSON.stringify({
      operations: [{ op: 'add', layer: 'profile', content, durable: true, confidence: .95, evidence: quote }],
    }) }),
  })
  const before = Date.now()
  const [{ id: first }] = await extractor.processTurn({
    conversationId, messages: [{ role: 'user', content: quote }],
  })
  const [{ metadata }] = await memory.getMemories(userId)
  assert.equal(metadata.evidence.quote, quote)
  assert.equal(metadata.evidence.conversationId, conversationId)
  assert.ok(metadata.evidence.at >= before && metadata.evidence.at <= Date.now())

  const deps = { mem0Service: memory }
  const runtime = { conversationId }
  const added = JSON.parse(await add_memory({ content: '用户每周会整理阅读笔记' }, runtime, deps))
  assert.equal(added.success, true)
  const toolMemory = (await memory.getMemories(userId)).find(row => row.id === added.id)
  assert.equal(toolMemory.metadata.evidence.conversationId, conversationId)
  assert.ok(toolMemory.metadata.evidence.at >= before)
  assert.equal(toolMemory.metadata.evidence.quote, undefined)

  const second = JSON.parse(await update_memory({ id: first, content: '用户偏好详尽的中文回答' }, runtime, deps))
  assert.equal(second.success, true)
  assert.notEqual(second.id, first)
  const finalContent = '用户偏好先给结论再展开的中文回答'
  const edited = await memory.updateMemory(second.id, finalContent)
  assert.deepEqual(edited, { success: true, id: edited.id, updated: true })
  assert.notEqual(edited.id, second.id)
  const third = edited.id
  const history = memory.getMemoryHistory(third)
  assert.deepEqual(history.map(row => row.id), [second.id, first])
  assert.equal(history[0].content, '用户偏好详尽的中文回答')
  assert.equal(history[0].metadata.evidence.conversationId, conversationId)
  assert.deepEqual(history[1].metadata.evidence, metadata.evidence)
  const current = (await memory.getMemories(userId)).find(row => row.id === third)
  assert.equal(current.source, 'user_manual')
  assert.equal(current.metadata.evidence, undefined)

  assert.deepEqual(memory.forgetMemory(third), { success: true, restorable: true })
  const forgotten = memory.getForgottenMemories(userId)
  assert.deepEqual(forgotten.map(row => row.id), [third])
  assert.equal(forgotten[0].expires_at, forgotten[0].updated_at + retention)
  assert.deepEqual(await memory.addMemory(userId, finalContent, { skipForgotten: true }),
    { success: false, forgotten: true })
  assert.deepEqual(await memory.addMemory(userId, finalContent + '。', { skipForgotten: true }),
    { success: false, forgotten: true })
  const explicit = await memory.addMemory(userId, finalContent)
  assert.equal(explicit.success, true)
  assert.notEqual(explicit.id, third)
  assert.deepEqual(memory.restoreMemory(third), { restored: true })
  assert.deepEqual(memory.restoreMemory(third), { restored: false })
  assert.deepEqual(memory.getForgottenMemories(userId), [])
  assert.ok((await memory.getMemories(userId)).some(row => row.id === third))

  assert.deepEqual(await memory.updateMemory(third, '用户偏好分点的中文回答', { inPlace: true }),
    { success: true, id: third, updated: true })

  memory.forgetMemory(third)
  assert.deepEqual(memory.purgeMemory(third), { success: true })
  const exists = memory.db.prepare('SELECT 1 FROM mem0_memories WHERE id = ?')
  for (const id of [first, second.id, third]) assert.equal(exists.get(id), undefined)
  assert.ok(exists.get(explicit.id))

  memory.forgetMemory(explicit.id)
  memory.db.prepare('UPDATE mem0_memories SET updated_at = ? WHERE id = ?').run(Date.now() - retention - 1000, explicit.id)
  assert.deepEqual(memory.getForgottenMemories(userId), [])
  assert.deepEqual(memory.restoreMemory(explicit.id), { restored: false })
  await memory.cleanupMemories(userId)
  assert.equal(exists.get(explicit.id), undefined)
}

async function checkSourceVisibility(memory) {
  const db = memory.db
  db.prepare("INSERT INTO notes (id, title, content) VALUES (31, '测试笔记', '正文')").run()
  const options = { sourceKey: 'note:31' }
  const bound = content => memory._insertMemory(userId, content, [1, 0, 0], 'knowledge', 'artifact', 'user_note', options)
  const artifact = bound('来自笔记的索引')
  assert.deepEqual(await memory.updateMemory(artifact, '修改后的索引'), { success: true, id: artifact, updated: true })
  assert.deepEqual(memory.getMemoryHistory(artifact), [])
  assert.deepEqual(memory.forgetMemory(artifact), { success: true, restorable: false })
  assert.equal(db.prepare('SELECT 1 FROM mem0_memories WHERE id = ?').get(artifact), undefined)

  const active = bound('当前笔记内容')
  const predecessor = bound('旧笔记内容')
  const forgotten = bound('已忘记的笔记内容')
  const free = await memory.addMemory(userId, '独立于笔记的记忆')
  const mark = db.prepare('UPDATE mem0_memories SET superseded_by = ? WHERE id = ?')
  mark.run(active, predecessor)
  mark.run(-1, forgotten)
  const mixed = bound('独立记忆链里的笔记内容')
  mark.run(free.id, mixed)
  assert.deepEqual(memory.getMemoryHistory(active).map(row => row.id), [predecessor])
  assert.deepEqual(memory.getForgottenMemories(userId).map(row => row.id), [forgotten])

  db.prepare('UPDATE notes SET is_deleted = 1 WHERE id = 31').run()
  assert.deepEqual(memory.getMemoryHistory(active), [])
  assert.deepEqual(memory.getMemoryHistory(free.id), [])
  assert.deepEqual(memory.getForgottenMemories(userId), [])
  assert.deepEqual(memory.restoreMemory(forgotten), { restored: false })

  // 保留测试行，独立验证读取也会拦截上锁后的残留记忆。
  db.exec('DROP TRIGGER clear_locked_note_memories_update')
  db.prepare("UPDATE notes SET is_deleted = 0, content = 'FLOTA-LOCK-1:test' WHERE id = 31").run()
  assert.deepEqual(memory.getMemoryHistory(active), [])
  assert.deepEqual(memory.getMemoryHistory(free.id), [])
  assert.deepEqual(memory.getForgottenMemories(userId), [])
  assert.deepEqual(memory.restoreMemory(forgotten), { restored: false })
}

async function main() {
  const manager = getInstance()
  const dbPath = path.join(process.env.HOME, 'memory-lifecycle.sqlite')
  await manager.initialize(dbPath)
  const memory = new Mem0Service(dbPath, process.env.HOME)
  await memory.initDatabase()
  memory.initialized = true
  memory.embedder = {}
  memory.textToVector = async () => [1, 0, 0]
  try {
    await checkLifecycle(memory)
    await checkSourceVisibility(memory)
  } finally {
    memory.close()
    manager.close()
  }
  console.log('RESULT ok')
}

main().catch(error => { console.log('ERROR ' + error.stack); process.exitCode = 1 })
