import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { WindowReleaser } = createRequire(import.meta.url)('../../electron/services/windowReleaser.js')

const fakeWindow = ({ answer = { view: 'notes', noteId: 3 } }: { answer?: any } = {}) => {
  const handlers = {}
  const win = {
    visible: false,
    destroyed: false,
    on: (event, fn) => { handlers[event] = fn },
    emit: (event) => handlers[event]?.(),
    isVisible: () => win.visible,
    isDestroyed: () => win.destroyed,
    webContents: { executeJavaScript: async () => (typeof answer === 'function' ? answer(win) : answer) },
  }
  return win
}

const setup = (win, extra = {}) => {
  const calls = []
  const releaser = new WindowReleaser({
    getWindow: () => win,
    isEnabled: () => true,
    isBusy: () => false,
    flush: async () => { calls.push('flush') },
    destroy: () => { calls.push('destroy'); win.destroyed = true },
    delayMs: 60_000,
    logger: { warn: () => {} },
    ...extra,
  })
  releaser.attach(win)
  return { releaser, calls }
}

test('saves first, then destroys a hidden window and remembers where it was', async (t) => {
  const win = fakeWindow()
  const { releaser, calls } = setup(win)
  t.after(() => releaser.cancel())
  releaser.schedule()
  assert.equal(await releaser.tryRelease(), true)
  assert.deepEqual(calls, ['flush', 'destroy'])
  assert.equal(releaser.released, true)
  assert.deepEqual(releaser.takeSnapshot(), { view: 'notes', noteId: 3 })
  assert.equal(releaser.takeSnapshot(), null)
})

test('keeps the window when saving fails, and tries again later', async (t) => {
  const win = fakeWindow()
  const { releaser, calls } = setup(win, { flush: async () => { throw new Error('磁盘已满') } })
  t.after(() => releaser.cancel())
  releaser.schedule()
  assert.equal(await releaser.tryRelease(), false)
  assert.deepEqual(calls, [])
  assert.notEqual(releaser.timer, null)
})

test('keeps the window when the page or the main process is busy', async (t) => {
  for (const extra of [{}, { isBusy: () => true }]) {
    const win = fakeWindow({ answer: null })
    const { releaser, calls } = setup(win, extra)
    t.after(() => releaser.cancel())
    releaser.schedule()
    assert.equal(await releaser.tryRelease(), false)
    assert.ok(!calls.includes('destroy'))
  }
})

test('does nothing when turned off or when the window came back', async (t) => {
  const off = setup(fakeWindow(), { isEnabled: () => false })
  assert.equal(await off.releaser.tryRelease(), false)
  assert.deepEqual(off.calls, [])

  // 问界面的那一刻窗口又被叫出来了
  const win = fakeWindow({ answer: (w) => { w.visible = true; w.emit('show'); return { view: 'notes' } } })
  const back = setup(win)
  t.after(() => back.releaser.cancel())
  back.releaser.schedule()
  assert.equal(await back.releaser.tryRelease(), false)
  assert.ok(!back.calls.includes('destroy'))
  assert.equal(back.releaser.timer, null)
})
