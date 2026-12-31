import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import Module from 'node:module'

const require = createRequire(import.meta.url)

test('retrieval setting handlers validate values and restart the service after saving', async () => {
  const handlers = new Map()
  const originalLoad = Module._load
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) } }
    return originalLoad.call(this, request, ...rest)
  }

  try {
    delete require.cache[require.resolve('../../electron/ipc/retrievalHandlers.js')]
    delete require.cache[require.resolve('../../electron/ipc/helpers.js')]
    const { registerRetrievalHandlers } = require('../../electron/ipc/retrievalHandlers.js')
    let setting
    const calls = []
    registerRetrievalHandlers({
      clipSettingDAO: {
        get: () => setting ?? null,
        set: (key, value, type) => { setting = { key, value, type } },
        delete: () => { setting = undefined }
      },
      retrieval: {
        stop: () => calls.push('stop'),
        start: () => calls.push('start')
      }
    })

    assert.equal(await handlers.get('retrieval:get-enabled')(), true)
    assert.deepEqual(await handlers.get('retrieval:set-enabled')(null, 'false'), {
      success: false,
      enabled: true,
      error: 'enabled must be a boolean'
    })
    assert.equal(setting, undefined)
    assert.deepEqual(await handlers.get('retrieval:set-enabled')(null, false), {
      success: true,
      enabled: false
    })
    assert.deepEqual(setting, {
      key: 'retrieval_index_enabled',
      value: false,
      type: 'boolean'
    })
    assert.deepEqual(calls, ['stop', 'start'])
    assert.equal(await handlers.get('retrieval:get-enabled')(), false)
  } finally {
    Module._load = originalLoad
  }
})
