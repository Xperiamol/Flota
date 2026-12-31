import * as db from './db.js'
import { t } from './i18n.js'
import { excerptOf } from '../../src/excerpt.mjs'

const SAVE_DELAY = 700
const POLL = 30_000
export const newId = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0')).join('')

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

export async function api(method, url, body, headers = {}) {
  let response
  try {
    response = await fetch(url, { method, headers: { 'X-Flota': '1', ...headers }, body: body instanceof Blob ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(body instanceof Blob ? 120_000 : 20_000) })
  } catch { throw new ApiError(0, t('连不上服务器')) }
  const value = await response.json().catch(() => null)
  if (!response.ok || value === null) throw new ApiError(response.ok ? 0 : response.status, value?.message || t('连不上服务器'))
  return value
}

/** 轮到这个标签页负责发送没发完的修改；锁一直拿到页面关闭。没有这个接口（非 HTTPS）时照旧 */
const ownDrafts = () => new Promise((resolve) => {
  if (!navigator.locks) return resolve()
  navigator.locks.request('flota-drafts', () => { resolve(); return new Promise(() => {}) }).catch(resolve)
})

/**
 * 每次修改都先落到本机的 draft:/todo:，发送成功才删掉。
 * 断网、关掉页面、服务器重启都不会丢内容。
 */
class Store {
  constructor() {
    this.session = 'loading'
    this.server = { notes: [], todos: [] }
    this.drafts = new Map()
    this.todoPatches = new Map()
    this.online = true
    this.listeners = new Set()
    this.timers = new Map()
    this.sending = new Map()
    // 刚删掉的笔记，撤销时要用原来的标题和摘要显示
    this.removed = new Map()
    this.notice = null
    this.rebuild()
  }

  subscribe = (listener) => { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  snapshot = () => this.view

  rebuild() {
    const notes = new Map(this.server.notes.map(note => [note.id, note]))
    for (const [id, draft] of this.drafts) {
      const base = notes.get(id) || this.removed.get(id)
      if (draft.deleted) { notes.delete(id); continue }
      if (!base && draft.content === undefined) continue
      notes.set(id, {
        id, title: '', tags: '', pinned: false, favorite: false, canvas: false, locked: false, excerpt: '', image: null, created: draft.updated,
        ...base, ...Object.fromEntries(['title', 'tags', 'pinned', 'favorite'].filter(key => draft[key] !== undefined).map(key => [key, draft[key]])),
        ...(draft.content !== undefined ? { excerpt: excerptOf(draft.content, draft.title ?? base?.title) } : {}),
        updated: draft.updated,
      })
    }
    const todos = new Map(this.server.todos.map(todo => [todo.id, todo]))
    for (const [id, patch] of this.todoPatches) {
      const next = { id, content: '', tags: '', done: false, repeat_type: 'none', completions: '[]', created_at: patch.updated_at, ...todos.get(id), ...patch }
      if (next.is_deleted) todos.delete(id)
      else todos.set(id, next)
    }
    this.view = {
      session: this.session, online: this.online, pending: this.drafts.size + this.todoPatches.size, dav: this.server.dav, notice: this.notice,
      notes: [...notes.values()].sort((a, b) => b.pinned - a.pinned || b.updated - a.updated),
      todos: [...todos.values()],
    }
  }

  emit() { this.rebuild(); this.listeners.forEach(listener => listener()) }
  tell(message, undo) { this.notice = message ? { message, undo, key: Date.now() } : null; this.emit() }

  async start() {
    try {
      const state = await db.get('state')
      if (state) { this.server = state; this.session = 'ready' }
      // 开了两个标签页时只由一个来发，否则同一份会发两遍、多出一篇冲突副本；那个关掉后另一个接手
      await Promise.race([ownDrafts().then(() => this.adoptDrafts()), new Promise(resolve => setTimeout(resolve, 400))])
      this.emit()
    } catch { /* 无痕模式等场景存不了本机：直接在线使用 */ }
    await this.refresh()
    this.enterFull()
    if (this.session === 'loading') { this.session = 'login'; this.emit() }
    addEventListener('online', () => this.refresh())
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.flushAll(); else this.refresh() })
    addEventListener('pagehide', () => this.flushAll())
    setInterval(() => { if (!document.hidden) this.refresh() }, POLL)
  }

  /** 上次没发完的修改。这个页面里已经在改的以页面上的为准 */
  async adoptDrafts() {
    const [drafts, patches] = await Promise.all([db.entries('draft:'), db.entries('todo:')])
    for (const [id, draft] of drafts) if (!this.drafts.has(id)) this.drafts.set(id, draft)
    for (const [id, patch] of patches) if (!this.todoPatches.has(id)) this.todoPatches.set(id, patch)
    this.emit()
    if (this.session === 'ready') this.flushAll()
  }

  handleError(error) {
    if (error.status === 401) this.session = 'login'
    else if (error.status === 0) this.online = false
    this.emit()
  }

  refresh(force = false) {
    if (this.session === 'login' && !force) return Promise.resolve()
    return (this.refreshing ||= (async () => {
      try {
        await this.flushAll()
        const state = await api('GET', '/api/state')
        this.server = state
        this.online = true
        this.session = 'ready'
        this.emit()
        db.set('state', state).catch(() => {})
        this.prefetch()
      } catch (error) { this.handleError(error) } finally { this.refreshing = null }
    })())
  }

  /** 最近的笔记提前下载好，断网也能看 */
  async prefetch() {
    if (this.prefetching) return
    this.prefetching = true
    try {
      for (const note of this.server.notes.filter(item => !item.canvas).slice(0, 40)) {
        const cached = await db.get(`note:${note.id}`)
        if (cached?.hash !== note.hash) await this.fetchNote(note.id)
      }
      const alive = new Set(this.server.notes.map(note => note.id))
      for (const [id] of await db.entries('note:')) if (!alive.has(id) && !this.drafts.has(id)) await db.del(`note:${id}`)
    } catch { /* 下次刷新再继续 */ } finally { this.prefetching = false }
  }

  async fetchNote(id) {
    const { content, hash } = await api('GET', `/api/notes/${id}`)
    const body = { content, hash }
    db.set(`note:${id}`, body).catch(() => {})
    return body
  }

  /** 正文：没发出去的修改 > 与列表一致的缓存 > 服务器 > 旧缓存 */
  async body(id) {
    const draft = this.drafts.get(id)
    if (draft?.content !== undefined) return { content: draft.content, hash: draft.base }
    const cached = await db.get(`note:${id}`).catch(() => null)
    if (cached && cached.hash === this.server.notes.find(note => note.id === id)?.hash) return cached
    try { return await this.fetchNote(id) } catch (error) {
      if (error.status === 401) this.handleError(error)
      if (cached && error.status === 0) return cached
      throw error
    }
  }

  async login(password) {
    await api('POST', '/api/login', { password })
    navigator.storage?.persist?.()
    await this.refresh(true)
    this.enterFull()
  }

  /** 电脑上直接用完整版；还有没发出去的修改时留在这里发完。/?light 可以留在轻量版 */
  enterFull() {
    if (!this.server?.full || !this.online || this.session !== 'ready' || this.drafts.size || this.todoPatches.size) return
    if (new URLSearchParams(location.search).has('light')) return
    if (matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)').matches) location.replace('/full/')
  }

  async logout() {
    await api('POST', '/api/logout')
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.drafts.clear()
    this.todoPatches.clear()
    this.removed.clear()
    this.server = { notes: [], todos: [] }
    this.session = 'login'
    this.emit()
    await db.clear().catch(() => {})
    if (globalThis.caches) await caches.delete('flota-files-1')
  }

  /** @param base 开始编辑时的正文指纹；只在改正文时需要 */
  editNote(id, patch, { base, now = false } = {}) {
    const old = this.drafts.get(id)
    const draft = { ...old, ...patch, updated: Date.now(), revision: (old?.revision || 0) + 1 }
    if (patch.content !== undefined && old?.content === undefined) draft.base = base
    this.drafts.set(id, draft)
    this.emit()
    db.set(`draft:${id}`, draft).catch(() => {})
    this.schedule(`note:${id}`, () => this.sendNote(id), now)
  }

  editTodo(id, patch, { now = true } = {}) {
    const next = { ...this.todoPatches.get(id), ...patch, updated_at: Date.now() }
    this.todoPatches.set(id, next)
    this.emit()
    db.set(`todo:${id}`, next).catch(() => {})
    this.schedule(`todo:${id}`, () => this.sendTodo(id), now)
  }

  schedule(key, action, now) {
    clearTimeout(this.timers.get(key))
    if (now) { this.timers.delete(key); action(); return }
    this.timers.set(key, setTimeout(() => { this.timers.delete(key); action() }, SAVE_DELAY))
  }

  flushAll() {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    return Promise.all([...[...this.drafts.keys()].map(id => this.sendNote(id)), ...[...this.todoPatches.keys()].map(id => this.sendTodo(id))])
  }

  /** 同一条内容一次只发一个请求；发送期间又改了，发完接着发 */
  once(key, action) {
    if (this.sending.has(key)) return this.sending.get(key)
    const task = action().finally(() => this.sending.delete(key))
    this.sending.set(key, task)
    return task
  }

  sendNote(id) {
    return this.once(`note:${id}`, async () => {
      while (this.drafts.has(id)) {
        const { revision, updated, ...patch } = this.drafts.get(id)
        void updated
        try {
          const saved = await api('PUT', `/api/notes/${id}`, patch)
          this.online = true
          this.applySaved(id, patch, saved)
          const latest = this.drafts.get(id)
          if (latest && latest.revision !== revision) {
            // 发送期间又打了字：新的修改以刚存好的版本为起点
            const rest = { ...latest, base: saved.hash, attempt: undefined }
            this.drafts.set(id, rest)
            await db.set(`draft:${id}`, rest).catch(() => {})
            continue
          }
          await this.dropDraft(id)
        } catch (error) {
          if ((error.status === 409 || error.status === 410) && patch.content !== undefined) { await this.keepCopy(id, patch); return }
          if ([400, 404, 410, 413].includes(error.status)) {
            // 重试也不会成功。只改了置顶之类的可以放弃；有正文就留在本机
            if (patch.content === undefined) await this.dropDraft(id)
            this.tell(t('有内容没有保存成功'))
            return
          }
          // 可能已经存进去了，只是没收到回复。记下这次发的内容，重试时不当成别处的修改
          const latest = this.drafts.get(id)
          if (error.status === 0 && patch.content !== undefined && latest) {
            const marked = { ...latest, attempt: patch.content }
            this.drafts.set(id, marked)
            await db.set(`draft:${id}`, marked).catch(() => {})
          }
          this.handleError(error)
          return
        }
      }
    })
  }

  async dropDraft(id) {
    this.drafts.delete(id)
    await db.del(`draft:${id}`).catch(() => {})
    this.emit()
  }

  applySaved(id, patch, saved) {
    const known = this.server.notes.find(note => note.id === id) || this.removed.get(id)
    if (patch.deleted && known) this.removed.set(id, known)
    const view = this.view.notes.find(note => note.id === id)
    const rest = this.server.notes.filter(note => note.id !== id)
    this.server = { ...this.server, notes: patch.deleted ? rest : [{ ...known, ...view, updated: saved.updated, hash: saved.hash }, ...rest] }
    if (patch.content !== undefined) db.set(`note:${id}`, { content: patch.content, hash: saved.hash }).catch(() => {})
  }

  /** 两边都改了：别处的版本留在原笔记里，这边的内容另存一篇，谁也不丢 */
  async keepCopy(id, patch) {
    const title = patch.title ?? this.server.notes.find(note => note.id === id)?.title ?? ''
    const copy = newId()
    const { tags = '' } = patch
    this.editNote(copy, { title: title + t('（冲突副本）'), content: patch.content, tags }, { now: true })
    await this.dropDraft(id)
    await db.del(`note:${id}`).catch(() => {})
    this.moved = { from: id, to: copy }
    this.tell(t('这篇笔记在别处改过，你的修改已另存一份'))
  }

  sendTodo(id) {
    return this.once(`todo:${id}`, async () => {
      while (this.todoPatches.has(id)) {
        const patch = this.todoPatches.get(id)
        try {
          const saved = await api('PUT', `/api/todos/${id}`, patch)
          this.online = true
          this.server = { ...this.server, todos: [...this.server.todos.filter(todo => todo.id !== id), ...(saved.is_deleted ? [] : [saved])] }
          if (this.todoPatches.get(id) !== patch) continue
        } catch (error) {
          if (error.status !== 400) { this.handleError(error); return }
          this.tell(t('有内容没有保存成功'))
        }
        this.todoPatches.delete(id)
        await db.del(`todo:${id}`).catch(() => {})
        this.emit()
      }
    })
  }
}

export const store = new Store()
