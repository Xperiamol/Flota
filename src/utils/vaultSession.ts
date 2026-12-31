// 密码箱的解锁会话。明文只活在这里（内存），落盘的永远是密文；
// 绝不能进笔记 store、数据库、AI、搜索索引。
import { tr } from './tr.ts'
import {
  openVaultFile, sealNote, openLocalSpace, saveLocalSpace, hasSpaceRecovery,
  enableSpaceRecovery, resetSpacePassword, spaceKey,
} from './noteVault.ts'

export const VAULT_IDLE_MS = 5 * 60 * 1000
export const VAULT_HIDDEN_MS = 60 * 1000

export const isEmptyEntry = entry => !entry.title.trim() && !entry.content.trim()
const sameEntry = (a, b) => a.title === b.title && a.content === b.content && JSON.stringify(a.tags) === JSON.stringify(b.tags)
const locked = () => ({ status: 'locked', notes: [], save: 'idle', error: '' })

export function createVaultSession({ storage, saveDelay = 800, now = Date.now }) {
  let state = locked()
  let secret = null // { password, dataKey }
  let stored = ''   // 本会话最后读到/写入的密文，用来发现别处的改动
  let version = 0
  let savedVersion = 0
  let saveTimer = null
  let queue = Promise.resolve()
  let lastActivity = 0
  const listeners = new Set<() => void>()

  const read = () => storage.getItem(spaceKey) || ''
  const set = patch => { state = { ...state, ...patch }; listeners.forEach(listener => listener()) }
  const requireUnlocked = () => { if (!secret) throw Error(tr('密码箱已锁定')) }
  const isDirty = () => Boolean(secret) && version !== savedVersion

  // 所有写盘串行执行，避免两次加密交错后旧内容盖掉新内容
  const serial = task => {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  function write(next) {
    if (read() !== stored) throw Error(tr('密码箱内容已在别处更改，请锁定后重新打开'))
    storage.setItem(spaceKey, next)
    stored = next
  }

  async function persist() {
    if (!isDirty()) return
    const target = version
    set({ save: 'saving', error: '' })
    try {
      write(await saveLocalSpace(stored, state.notes.filter(n => !isEmptyEntry(n)), secret.dataKey))
      savedVersion = target
      set({ save: version === savedVersion ? 'saved' : 'pending' })
    } catch (error) {
      const message = error.name === 'QuotaExceededError' ? tr('本机存储空间不足，改动还没保存') : error.message || tr('保存失败')
      set({ save: 'error', error: message })
      throw Error(message)
    }
  }

  function flush() {
    clearTimeout(saveTimer)
    return serial(persist)
  }

  function changed(notes) {
    version += 1
    lastActivity = now()
    set({ notes, save: 'pending' })
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => flush().catch(() => {}), saveDelay)
  }

  function open(value, password, dataKey, notes) {
    stored = value
    secret = { password, dataKey }
    version = savedVersion = 0
    lastActivity = now()
    set({ status: 'unlocked', notes, save: 'idle', error: '' })
  }

  async function unlock(password) {
    const value = read()
    if (!value) throw Error(tr('还没有创建密码箱'))
    let opened
    try { opened = await openLocalSpace(value, password) }
    catch { throw Error(tr('密码错误')) }
    open(value, password, opened.dataKey, opened.notes)
  }

  async function create(password) {
    if (read()) throw Error(tr('密码箱已经存在'))
    if (password.length < 10) throw Error(tr('密码至少 10 位'))
    const value = await saveLocalSpace('', [], password)
    storage.setItem(spaceKey, value)
    open(value, password, password, [])
  }

  async function lock() {
    if (state.status !== 'unlocked') return true
    set({ status: 'locking' })
    // 让页面先卸载编辑器：它卸载时会把防抖中的最后几个字交上来
    await new Promise(resolve => setTimeout(resolve, 0))
    try { await flush() }
    catch {
      set({ status: 'unlocked' })
      return false
    }
    clearTimeout(saveTimer)
    secret = null
    stored = ''
    state = locked()
    listeners.forEach(listener => listener())
    return true
  }

  function add(entry = {}) {
    requireUnlocked()
    const time = now()
    const note = { id: crypto.randomUUID(), title: '', content: '', tags: [], createdAt: time, updatedAt: time, ...entry }
    changed([note, ...state.notes])
    return note.id
  }

  function update(id, patch) {
    if (!secret) return
    const current = state.notes.find(n => n.id === id)
    if (!current || Object.entries(patch).every(([key, value]) => current[key] === value)) return
    changed(state.notes.map(n => (n.id === id ? { ...n, ...patch, updatedAt: now() } : n)))
  }

  function remove(id) {
    requireUnlocked()
    if (!state.notes.some(n => n.id === id)) return Promise.resolve()
    changed(state.notes.filter(n => n.id !== id))
    return flush()
  }

  /** 导入手机导出的加密文件；同 id 但内容不同的另存一份，不覆盖本机内容 */
  async function importFile(text, filePassword) {
    requireUnlocked()
    let imported
    try { imported = await openVaultFile(text, filePassword) }
    catch { throw Error(tr('文件密码错误，或文件不是密码箱导出的')) }
    requireUnlocked()
    const merged = [...state.notes]
    let added = 0
    for (const note of imported) {
      const old = merged.find(item => item.id === note.id)
      // 重复导入同一个文件时，之前另存的那份已经在了
      if (old && merged.some(item => sameEntry(item, note))) continue
      merged.push(old ? { ...note, id: crypto.randomUUID() } : note)
      added += 1
    }
    if (added) {
      changed(merged)
      await flush()
    }
    return added
  }

  /** 给手机导入用的便携格式：只含笔记，用本机密码加密 */
  async function exportFile() {
    requireUnlocked()
    await flush()
    return sealNote(state.notes.filter(n => !isEmptyEntry(n)), secret.password)
  }

  async function enableRecovery(code) {
    requireUnlocked()
    await flush()
    await serial(async () => {
      const next = await enableSpaceRecovery(stored, secret.password, code)
      const { dataKey } = await openLocalSpace(next, secret.password)
      write(next)
      secret = { ...secret, dataKey }
      listeners.forEach(listener => listener())
    })
  }

  async function resetPassword(code, password) {
    const value = read()
    let next
    try { next = await resetSpacePassword(value, code, password) }
    catch { throw Error(tr('恢复码不正确')) }
    if (read() !== value) throw Error(tr('密码箱内容已变化，请重试'))
    storage.setItem(spaceKey, next)
  }

  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    getState: () => state,
    exists: () => Boolean(read()),
    hasRecovery: () => hasSpaceRecovery(read()),
    isDirty,
    touch() { lastActivity = now() },
    idleFor: () => now() - lastActivity,
    /** 解锁期间才有；「移入密码箱」要用它给原笔记加密 */
    password: () => { requireUnlocked(); return secret.password },
    unlock, create, lock, add, update, remove, flush, importFile, exportFile, enableRecovery, resetPassword,
  }
}
