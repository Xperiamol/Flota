import assert from 'node:assert/strict'
import test from 'node:test'
import { isAIModelReady } from '../../src/utils/aiCore/modelReadiness.ts'

test('chat and settings require AI to be enabled and credentials to be configured', () => {
  assert.equal((isAIModelReady as any)(), false)
  assert.equal(isAIModelReady({ enabled: false, apiKey: 'test' }), false)
  assert.equal(isAIModelReady({ enabled: true, provider: 'openai', apiUrl: 'http://example.test' }), false)
  assert.equal(isAIModelReady({ enabled: true, apiKey: 'test' }), true)
  assert.equal(isAIModelReady({ enabled: true, provider: 'custom', apiUrl: 'http://example.test' }), true)
})
