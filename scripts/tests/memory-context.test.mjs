import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { enrichContextPackageWithMemories } = require('../../electron/services/aichat/memoryContext')
const { buildContextSection } = require('../../electron/services/aichat/systemPrompt')
test('general questions use a smaller, stricter search', async () => {
  let options
  const service = { isAvailable: () => true, searchMemories: async (_id, _query, opts) => { options = opts; return [] } }
  const result = await enrichContextPackageWithMemories({ memories: [{ content: 'old' }] }, service, { query: '解释一下量子计算', scene: 'chat_panel' })
  assert.equal(options.threshold, 0.45)
  assert.equal(options.limit, 3)
  assert.deepEqual(options.layers, ['profile', 'semantic'])
  assert.equal(result.memories, undefined)
})
test('personal references recall stable relevant layers when needed', async () => {
  let request
  const service = { isAvailable: () => true, searchMemories: async (_id, query, options) => { request = { query, options }; return [{ content: '用户偏好简洁' }] } }
  const result = await enrichContextPackageWithMemories({}, service, { query: '你记得我的偏好吗', scene: 'chat_panel' })
  assert.equal(result.memories.length, 1)
  assert.ok(!request.options.layers.includes('episodic'))
})

test('short queries without an open note do not recall memories', async () => {
  let calls = 0
  const service = { isAvailable: () => true, searchMemories: async () => { calls++; return [] } }
  await enrichContextPackageWithMemories({}, service, { query: ' 记忆 ', scene: 'chat_panel' })
  assert.equal(calls, 0)
})
test('recall excludes only content already injected as profile', async () => {
  const profiles = Array.from({ length: 9 }, (_, i) => ({ content: `偏好 ${i}` }))
  const service = {
    isAvailable: () => true,
    getProfileMemories: async () => profiles,
    searchMemories: async () => [{ content: '偏好 7' }, { content: '偏好 8' }, { content: '其他' }],
  }
  const result = await enrichContextPackageWithMemories({}, service, { query: '记得什么偏好', scene: 'chat_panel' })
  assert.deepEqual(result.memories.map(m => m.content), ['偏好 8', '其他'])
})

test('related memory lines show their recording date', () => {
  const context = buildContextSection({ memories: [{
    content: '用户偏好简洁', created_at: Date.UTC(2026, 11, 1),
    memory_layer: 'profile', score: 0.84,
  }] })
  assert.match(context, /1\. 用户偏好简洁（记于 2026-12-01）/)
  assert.doesNotMatch(context, /profile|相关度/)
})
