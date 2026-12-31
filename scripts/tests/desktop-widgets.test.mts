import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'

const require = createRequire(import.meta.url)
const DesktopWidgets = require('../../electron/services/widgets/DesktopWidgets.js')

const memoryDAO = () => { const store = new Map(); return { get: (k) => (store.has(k) ? { value: store.get(k) } : null), set: (k, v) => store.set(k, v) } }

class FakeWindow extends EventEmitter {
  declare bounds: any
  declare destroyed: boolean
  declare focused: number
  declare onTop: boolean
  declare restored: number
  declare inactiveShows: number
  declare ignoreMouse: boolean
  declare forward: boolean
  declare sent: any[]

  constructor(bounds) { super(); this.bounds = { x: 0, y: 0, width: 340, height: 300, ...bounds }; this.destroyed = false; this.focused = 0; this.onTop = false; this.restored = 0; this.inactiveShows = 0 }
  setAlwaysOnTop(value) { this.onTop = value }
  setBounds(bounds) { this.bounds = { ...this.bounds, ...bounds } }
  setIgnoreMouseEvents(ignore, options) { this.ignoreMouse = ignore; this.forward = Boolean(options?.forward) }
  restore() { this.restored++ }
  showInactive() { this.inactiveShows++ }
  isDestroyed() { return this.destroyed }
  getBounds() { return { ...this.bounds } }
  show() {}
  focus() { this.focused++ }
  // 和真实窗口一样，关闭是异步完成的
  close() { this.emit('close'); setImmediate(() => { this.destroyed = true; this.emit('closed') }) }
  // 系统销毁（如 Windows 上作为所有者的桌面窗口没了）：不会先收到 close
  destroy() { this.destroyed = true; this.emit('closed') }
  get webContents() { return { send: (channel, data) => { (this.sent ||= []).push([channel, data]) } } }
}

const setup = ({ instances = { i1: ['compact', 'medium', 'full'], i2: ['medium', 'full'] }, deleted = [], platform = 'win32' }: { instances?: Record<string, string[]>, deleted?: string[], platform?: string } = {}) => {
  const native = []
  const opened = []
  const windowManager = {
    widgetWindows: new Map(),
    async createWidgetWindow(id, options) {
      const win = new FakeWindow(options.bounds)
      this.widgetWindows.set(id, win)
      win.on('closed', () => { if (this.widgetWindows.get(id) === win) this.widgetWindows.delete(id) })
      opened.push({ id, ...options })
      return {}
    },
  }
  const widgetService = {
    getInstance(id) {
      if (!instances[id]) throw new Error('实例不存在')
      return { instance: { id, deletedAt: deleted.includes(id) ? 1 : null }, widget: { manifest: { sizes: instances[id] } } }
    },
  }
  const screen = { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1440, height: 900 } }], getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }) }
  const settingDAO = memoryDAO()
  const manager = new DesktopWidgets({ settingDAO, windowManager, widgetService, screen, logger: { warn() {} }, platform, reopenDelayMs: 10, nativeLayer: (win, on) => { native.push(on); win.onDesktop = on; return true } })
  return { manager, windowManager, opened, settingDAO, native }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

test('pin opens a desktop window in card size, remembers it, and pinning again just focuses it', async () => {
  const { manager, opened, windowManager } = setup()
  const res = await manager.pin('i1', { size: 'compact' })
  assert.deepEqual(res, { pinned: true, size: 'compact', key: 'i1' })
  assert.equal(opened[0].desktop, true)
  assert.equal(opened[0].size, 'compact')
  assert.equal(opened[0].alwaysOnTop, false)
  assert.ok(opened[0].bounds.x > 1000, 'new widgets start near the top-right of the screen')
  assert.equal(manager.list().length, 1)
  const again = await manager.pin('i1', { size: 'compact' })
  assert.deepEqual(again, { reused: true, key: 'i1' })
  assert.equal(windowManager.widgetWindows.get('i1').focused, 1)
  assert.equal(opened.length, 1)
})

test('falls back to a supported size; unknown or trashed instances cannot be pinned', async () => {
  const { manager, opened } = setup({ deleted: ['i3'], instances: { i1: ['compact', 'medium'], i2: ['medium', 'full'], i3: ['compact'] } })
  await manager.pin('i2', { size: 'compact' })
  assert.equal(opened[0].size, 'medium')
  await assert.rejects(manager.pin('nope'), /实例不存在/)
  await assert.rejects(manager.pin('i3'), /实例不存在/)
})

test('moving, resizing and toggling on-top are remembered', async () => {
  const { manager, windowManager } = setup()
  await manager.pin('i1', { size: 'compact' })
  const win = windowManager.widgetWindows.get('i1')
  win.bounds = { x: 200, y: 150, width: 360, height: 280 }
  win.emit('moved'); win.emit('resized')
  await wait(450)
  assert.deepEqual(manager.list()[0].bounds, { x: 200, y: 150, width: 360, height: 280 })
  win.emit('always-on-top-changed', {}, true)
  assert.equal(manager.list()[0].layer, 'top')
})

test('closing with × removes it from the desktop; quitting the app keeps it for next launch', async () => {
  let ctx = setup()
  await ctx.manager.pin('i1')
  ctx.windowManager.widgetWindows.get('i1').close()
  await wait(5)
  assert.equal(ctx.manager.list().length, 0)

  ctx = setup()
  await ctx.manager.pin('i1')
  await ctx.manager.pin('i2')
  ctx.manager.markQuitting()
  for (const win of [...ctx.windowManager.widgetWindows.values()]) win.close()
  await wait(5)
  assert.equal(ctx.manager.list().length, 2)
})

test('restore on launch: reopens at saved position with saved size and on-top, skips deleted ones, honours the setting', async () => {
  const first = setup()
  await first.manager.pin('i1', { size: 'compact' })
  const win = first.windowManager.widgetWindows.get('i1')
  win.bounds = { x: 300, y: 200, width: 360, height: 280 }
  win.emit('moved')
  win.emit('always-on-top-changed', {}, true)
  await wait(450)
  await first.manager.pin('i2')
  const saved = first.settingDAO

  // next launch, i2 has since been deleted
  const second = setup({ instances: { i1: ['compact', 'medium'] } })
  second.manager.settingDAO = saved
  assert.equal(await second.manager.restoreAll(), 1)
  assert.deepEqual(second.opened[0].bounds, { x: 300, y: 200, width: 360, height: 280 })
  assert.equal(second.opened[0].alwaysOnTop, true)
  assert.equal(second.opened[0].layer, 'top')
  assert.equal(second.opened[0].inactive, true, 'restore does not steal focus')
  assert.equal(second.opened[0].size, 'compact')
  assert.equal(second.manager.list().length, 1, 'deleted instance dropped from the list')

  const third = setup()
  third.manager.settingDAO = saved
  third.manager.setRestoreOnLaunch(false)
  assert.equal(await third.manager.restoreAll(), 0)
  assert.equal(third.opened.length, 0)
  assert.equal(third.manager.getRestoreOnLaunch(), false)
})

test('a saved position on a disconnected monitor is moved back on screen', async () => {
  const ctx = setup()
  ctx.settingDAO.set('desktop_widgets', JSON.stringify([{ instanceId: 'i1', size: 'compact', bounds: { x: 3000, y: 100, width: 340, height: 300 } }]))
  await ctx.manager.restoreAll()
  assert.ok(ctx.opened[0].bounds.x < 1440)
})

test('switching between card and expanded keeps it pinned and reopens at the new size', async () => {
  const { manager, opened, windowManager } = setup()
  await manager.pin('i1', { size: 'compact' })
  await manager.setSize('i1', 'medium')
  assert.equal(manager.list().length, 1)
  assert.equal(manager.list()[0].size, 'medium')
  assert.equal(opened.at(-1).size, 'medium')
  assert.equal(opened.at(-1).bounds.height, DesktopWidgets.DEFAULT_BOUNDS.medium.height)
  assert.equal(opened.length, 2, 'a new window really opened instead of reusing the closing one')
  assert.equal(windowManager.widgetWindows.get('i1').destroyed, false)
})

test('layers: new desktop cards sit on the desktop layer; switching to top applies and is remembered', async () => {
  const { manager, windowManager, opened } = setup()
  await manager.pin('i1')
  assert.equal(opened[0].layer, 'desktop')
  assert.equal(opened[0].alwaysOnTop, false)
  manager.setLayer('i1', 'top')
  assert.equal(windowManager.widgetWindows.get('i1').onTop, true)
  assert.equal(manager.list()[0].layer, 'top')
  assert.throws(() => manager.setLayer('i1', 'bottom'), /layer 只能是/)
})

test('desktop layer: "show desktop" minimising it brings it straight back without stealing focus; top layer is left alone', async () => {
  const { manager, windowManager } = setup()
  await manager.pin('i1')
  const win = windowManager.widgetWindows.get('i1')
  win.emit('minimize')
  await wait(5)
  assert.equal(win.restored, 1)
  assert.equal(win.inactiveShows, 1)
  manager.setLayer('i1', 'top')
  win.emit('minimize')
  await wait(5)
  assert.equal(win.restored, 1)
})

test('built-in home cards can be pinned, restored and removed like widgets', async () => {
  const { manager, opened, windowManager, settingDAO } = setup()
  const res = await manager.pin({ cardId: 'todo-today' })
  assert.equal(res.key, 'home:todo-today')
  assert.equal(opened[0].cardId, 'todo-today')
  assert.equal(opened[0].size, 'compact')
  await assert.rejects(manager.pin({ cardId: 'not-a-card' }), /没有这张首页卡片/)
  assert.equal((await manager.pin({ cardId: 'todo-today' })).reused, true)
  assert.deepEqual(await manager.setSize('home:todo-today', 'medium'), manager.list()[0], 'built-in cards keep their single size')

  const next = setup()
  next.manager.settingDAO = settingDAO
  assert.equal(await next.manager.restoreAll(), 1)
  assert.equal(next.opened[0].cardId, 'todo-today')
  next.manager.unpin('home:todo-today')
  assert.equal(next.manager.list().length, 0)
})

test('old records that only stored alwaysOnTop are read as layers', () => {
  const { manager, settingDAO } = setup()
  settingDAO.set('desktop_widgets', JSON.stringify([{ instanceId: 'i1', size: 'compact', alwaysOnTop: true }, { instanceId: 'i2', size: 'medium', alwaysOnTop: false }]))
  assert.deepEqual(manager.list().map((entry) => [entry.key, entry.layer]), [['i1', 'top'], ['i2', 'desktop']])
})

test('show desktop: the desktop layer is attached to the desktop natively, top layer is detached (Windows)', async () => {
  const { manager, windowManager } = setup()
  await manager.pin('i1')
  const win = windowManager.widgetWindows.get('i1')
  assert.equal(win.onDesktop, true)
  manager.setLayer('i1', 'top')
  assert.equal(win.onDesktop, false)
  manager.setLayer('i1', 'desktop')
  assert.equal(win.onDesktop, true)
})

test('show desktop on macOS: cards stay put in both layers', async () => {
  const { manager, windowManager } = setup({ platform: 'darwin' })
  await manager.pin('i1')
  manager.setLayer('i1', 'top')
  assert.equal(windowManager.widgetWindows.get('i1').onDesktop, true)
})

test('a card destroyed by the system (explorer restart) is put back instead of being removed', async () => {
  const { manager, windowManager, opened } = setup()
  await manager.pin('i1')
  windowManager.widgetWindows.get('i1').destroy()
  await wait(30)
  assert.equal(manager.list().length, 1)
  assert.equal(opened.length, 2)
  assert.equal(opened[1].inactive, true)
})

test('appearance: defaults, clamping, live push to open cards, and rebuilding windows when blur is toggled', async () => {
  const { manager, windowManager, opened } = setup({ platform: 'darwin' })
  assert.deepEqual(manager.getAppearance(), { ...DesktopWidgets.DEFAULT_APPEARANCE, blurSupported: true })
  assert.equal(DesktopWidgets.DEFAULT_APPEARANCE.clickThrough, false)
  await manager.pin('i1')
  assert.equal(opened[0].appearance.opacity, DesktopWidgets.DEFAULT_APPEARANCE.opacity)
  const win = windowManager.widgetWindows.get('i1')
  const next = await manager.setAppearance({ opacity: 5, scale: 0.1 })
  assert.equal(next.opacity, 1)
  assert.equal(next.scale, 0.7)
  assert.deepEqual(win.sent.at(-1), [DesktopWidgets.APPEARANCE_EVENT, next])
  assert.equal(opened.length, 1, 'opacity and scale do not reopen the window')
  assert.equal(win.bounds.width, Math.round(DesktopWidgets.DEFAULT_BOUNDS.compact.width * 0.7 / DesktopWidgets.DEFAULT_APPEARANCE.scale), 'width follows the scale')
  await manager.setAppearance({ blur: false })
  assert.equal(opened.length, 2, 'blur needs a new window')
  assert.equal(opened[1].appearance.blur, false)
  assert.equal(manager.list().length, 1, 'reopening keeps the card pinned')
})

test('blur is only offered where the system supports it', () => {
  assert.equal(DesktopWidgets.blurSupported('darwin', '24.0.0'), true)
  assert.equal(DesktopWidgets.blurSupported('win32', '10.0.22631'), true)
  assert.equal(DesktopWidgets.blurSupported('win32', '10.0.19045'), false)
  assert.equal(DesktopWidgets.blurSupported('linux', '6.1'), false)
  const { manager } = setup({ platform: 'linux' })
  assert.equal(manager.getAppearance().blur, false)
})

test('click-through only works without blur; the title strip takes the mouse back while hovered', async () => {
  const { manager, windowManager, opened } = setup({ platform: 'darwin' })
  await manager.pin('i1')
  let win = windowManager.widgetWindows.get('i1')
  assert.equal(win.ignoreMouse, false)
  await manager.setAppearance({ clickThrough: true })
  assert.equal(win.ignoreMouse, false, 'blurred cards never pass clicks through')
  assert.equal(manager.setMouseCapture(win, false), false)
  await manager.setAppearance({ blur: false })
  win = windowManager.widgetWindows.get('i1')
  assert.equal(opened.at(-1).appearance.clickThrough, true)
  assert.equal(win.ignoreMouse, true)
  assert.equal(win.forward, true, 'mouse moves are still forwarded so the page can find the title strip')
  assert.equal(manager.setMouseCapture(win, true), true)
  assert.equal(win.ignoreMouse, false)
  manager.setMouseCapture(win, false)
  assert.equal(win.ignoreMouse, true)
  await manager.setAppearance({ clickThrough: false })
  assert.equal(win.ignoreMouse, false)
  assert.equal(manager.setMouseCapture({ isDestroyed: () => false }, false), false, 'other windows are ignored')
})

test('click-through: the cursor position is tracked and sent to the card under it; leaving restores pass-through', async () => {
  const { manager, windowManager } = setup({ platform: 'darwin' })
  let cursor = { x: 0, y: 0 }
  manager.screen = { ...manager.screen, getCursorScreenPoint: () => cursor }
  await manager.pin('i1')
  const win = windowManager.widgetWindows.get('i1')
  win.bounds = { x: 100, y: 100, width: 300, height: 200 }
  await manager.setAppearance({ blur: false, clickThrough: true })
  const card = windowManager.widgetWindows.get('i1')
  card.bounds = { x: 100, y: 100, width: 300, height: 200 }
  assert.ok(manager.pointerTimer, 'tracking starts when click-through is on')
  cursor = { x: 150, y: 130 }
  manager._pollPointer()
  assert.deepEqual(card.sent.at(-1), [DesktopWidgets.POINTER_EVENT, { inside: true, x: 50, y: 30 }])
  manager.setMouseCapture(card, true)
  assert.equal(card.ignoreMouse, false)
  cursor = { x: 900, y: 900 }
  manager._pollPointer()
  assert.deepEqual(card.sent.at(-1), [DesktopWidgets.POINTER_EVENT, { inside: false }])
  assert.equal(card.ignoreMouse, true, 'leaving the card passes clicks through again')
  await manager.setAppearance({ clickThrough: false })
  assert.equal(manager.pointerTimer, null, 'tracking stops when click-through is off')
  manager.markQuitting()
})
