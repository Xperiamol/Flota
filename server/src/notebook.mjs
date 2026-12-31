import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
// 与桌面端共用同一份指纹算法：差一个字节，所有设备都会以为数据变了
import hashes from '../../electron/services/sync/utils/hash.js'
import { isLockedContent } from '../../electron/utils/notePrivacy.mjs'
import { HttpError, stat } from './files.mjs'

const NOTE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/
// 扩展名来自索引文件，会拼进路径
const NOTE_EXTENSIONS = new Set(['.md', '.wb'])
const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/heic': '.heic', 'image/avif': '.avif' }
const TODO_FIELDS = {
  content: 'string', description: 'string', tags: 'string', done: 'boolean',
  due_date: 'date', end_date: 'date', has_time: 'flag', is_important: 'flag', is_urgent: 'flag',
  repeat_type: 'string', repeat_days: 'string', repeat_interval: 'number',
  completions: 'string', is_deleted: 'flag',
}
const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex')

/** 与桌面端 native/flota-core/src/sync/hash.rs 的 note_hash 相同 */
export function markdownHash(content) {
  if (!content.startsWith('---\n')) return md5(content)
  const body = content.slice(4)
  const end = body.indexOf('\n---')
  if (end < 0) return md5(content)
  const kept = body.slice(0, end).split('\n').filter(line => !line.trimStart().startsWith('updated_at:'))
  return md5(`---\n${kept.join('\n')}\n---${body.slice(end + 4)}`)
}

const time = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const parsed = value ? Date.parse(/[TZ]/.test(value) ? value : `${String(value).replace(' ', 'T')}Z`) : 0
  return Number.isFinite(parsed) ? parsed : 0
}

/** 列表里那两行摘要：去掉 Markdown 记号 */
export function excerptOf(content, title = '') {
  const text = content.slice(0, 1200)
    .replace(/^---\n[\s\S]*?\n---\n?/, '')
    .replace(/```[^\n]*\n?/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>\n]*>/g, '')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/(\*\*|__|~~|==|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const heading = title.trim()
  return (heading && text.startsWith(heading) ? text.slice(heading.length).trim() : text).slice(0, 160)
}

/** 网页端直接读写同步目录，相当于多了一台设备。 */
export class Notebook {
  constructor({ files, folder, deviceId, now = Date.now }) {
    Object.assign(this, { files, deviceId, now })
    this.root = path.join(files.root, folder)
    // 正文只留摘要，按版本号失效
    this.summaries = new Map()
  }

  file(...parts) { return path.join(this.root, ...parts) }

  async readJson(name, missing) {
    let text
    try { text = await fs.readFile(this.file(name), 'utf8') } catch (error) {
      if (error.code === 'ENOENT') return missing
      throw error
    }
    try { return JSON.parse(text) } catch { throw new HttpError(500, `${name} 已损坏，未做任何改动`) }
  }

  async readManifest() {
    const manifest = await this.readJson('manifest.json', { version: 3, last_synced_at: 0, device_id: this.deviceId, files: {} })
    if (manifest?.version !== 3 || !manifest.files || typeof manifest.files !== 'object') {
      throw new HttpError(500, 'manifest.json 格式异常，未做任何改动')
    }
    return manifest
  }

  async writeManifest(manifest) {
    manifest.last_synced_at = this.now()
    manifest.device_id = this.deviceId
    await this.files.writeText(this.file('manifest.json'), JSON.stringify(manifest))
  }

  async readTodos() {
    const todos = await this.readJson('todos.json', [])
    if (!Array.isArray(todos)) throw new HttpError(500, 'todos.json 格式异常，未做任何改动')
    return todos
  }

  noteFile(id, entry) { return this.file('notes', id + (entry.ext || '.md')) }

  isNote(id, entry) { return id !== 'global_todos' && id !== 'global_settings' && NOTE_ID.test(id) && !!entry && (!entry.ext || NOTE_EXTENSIONS.has(entry.ext)) }

  async summary(id, entry) {
    const info = await stat(this.noteFile(id, entry))
    if (!info) return null
    const version = `${info.ino}-${info.mtimeNs}`
    const cached = this.summaries.get(id)
    if (cached?.version === version) return cached
    const canvas = entry.ext === '.wb'
    const content = canvas ? '' : await fs.readFile(this.noteFile(id, entry), 'utf8')
    const locked = isLockedContent(content)
    const image = locked ? null : /!\[[^\]]*\]\(<?(?:app:\/\/)?(images\/[^)\s>]+)/.exec(content)?.[1] || null
    const next = {
      version, locked, image,
      excerpt: locked || canvas ? '' : excerptOf(content, entry.meta?.title || ''),
      // 搜索用；锁定的笔记只剩密文，不参与
      text: locked || canvas ? '' : content.toLowerCase(),
    }
    this.summaries.set(id, next)
    return next
  }

  describe(id, entry, summary) {
    const meta = entry.meta || {}
    return {
      id,
      title: meta.title || '',
      tags: meta.tags || '',
      pinned: !!meta.is_pinned,
      favorite: !!meta.is_favorite,
      canvas: entry.ext === '.wb',
      created: entry.c || entry.t,
      updated: entry.t,
      hash: entry.h,
      locked: summary.locked,
      excerpt: summary.excerpt,
      image: summary.image,
    }
  }

  async state() {
    const manifest = await this.readManifest()
    const notes = []
    const alive = new Set()
    for (const [id, entry] of Object.entries(manifest.files)) {
      if (!this.isNote(id, entry) || entry.d === 1) continue
      const summary = await this.summary(id, entry)
      if (!summary) continue
      alive.add(id)
      notes.push(this.describe(id, entry, summary))
    }
    for (const id of this.summaries.keys()) if (!alive.has(id)) this.summaries.delete(id)
    notes.sort((a, b) => b.pinned - a.pinned || b.updated - a.updated)
    const todos = (await this.readTodos()).filter(todo => todo && !todo.is_deleted)
    return { notes, todos }
  }

  async search(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)
    if (!words.length) return []
    const { notes } = await this.state()
    return notes.flatMap((note) => {
      const text = this.summaries.get(note.id)?.text || ''
      const head = `${note.title}\n${note.tags}`.toLowerCase()
      if (!words.every(word => head.includes(word) || text.includes(word))) return []
      return [{ id: note.id, inTitle: words.every(word => head.includes(word)) }]
    }).sort((a, b) => b.inTitle - a.inTitle).slice(0, 200).map(({ id }) => id)
  }

  requireId(id) {
    if (!NOTE_ID.test(id)) throw new HttpError(400, 'Bad id')
    return id
  }

  async note(id) {
    const manifest = await this.readManifest()
    const entry = manifest.files[this.requireId(id)]
    if (!this.isNote(id, entry) || entry.d === 1) throw new HttpError(404, '笔记不存在')
    const summary = await this.summary(id, entry)
    if (!summary) throw new HttpError(404, '笔记还没有同步完')
    const content = entry.ext === '.wb' ? '' : await fs.readFile(this.noteFile(id, entry), 'utf8')
    // 按正文实算：另一台设备可能刚写完正文、还没更新索引
    return { ...this.describe(id, entry, summary), content, hash: entry.ext === '.wb' ? entry.h : markdownHash(content) }
  }

  /**
   * @param {{base?: string, title?: string, content?: string, tags?: string, pinned?: boolean, favorite?: boolean, deleted?: boolean}} patch
   *   base：开始编辑时的正文指纹。和现在对不上，说明别处改过，返回 409 而不是覆盖
   *   attempt：上次发送后没收到回复的正文。现在存着的就是它，说明那次其实成功了
   */
  saveNote(id, patch) {
    this.requireId(id)
    if (id === 'global_todos' || id === 'global_settings') throw new HttpError(400, 'Bad id')
    for (const key of ['title', 'content', 'tags', 'base', 'attempt']) {
      if (patch[key] !== undefined && typeof patch[key] !== 'string') throw new HttpError(400, `Bad ${key}`)
    }
    return this.files.queue.run(async () => {
      const manifest = await this.readManifest()
      const old = Object.hasOwn(manifest.files, id) ? manifest.files[id] : undefined
      if (old && !this.isNote(id, old)) throw new HttpError(400, 'Bad entry')
      if (!old && patch.content === undefined) throw new HttpError(404, '笔记不存在')
      if (old && old.d === 1 && patch.deleted !== false) throw new HttpError(410, '笔记已在别处删除')
      const now = Math.max(this.now(), (old?.t || 0) + 1)
      const entry = old ? structuredClone(old) : { v: 1, c: now, ext: '.md', d: 0, h: '', meta: { note_type: 'markdown', category: '', is_favorite: 0, is_pinned: 0, tags: '', title: '' } }
      entry.meta ||= {}
      const canvas = entry.ext === '.wb'
      // 画布的指纹包含标题，网页也不编辑画布内容
      if (canvas && (patch.content !== undefined || patch.title !== undefined)) throw new HttpError(400, '画布只能在电脑上编辑')

      if (patch.content !== undefined) {
        const file = this.noteFile(id, entry)
        let current = null
        try { current = await fs.readFile(file, 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
        const currentHash = current === null ? null : markdownHash(current)
        const nextHash = markdownHash(patch.content)
        if (current !== null && currentHash !== patch.base && currentHash !== nextHash && current !== patch.attempt) throw new HttpError(409, '这篇笔记在别处改过')
        if (current !== null && isLockedContent(current) && !isLockedContent(patch.content)) throw new HttpError(400, '锁定的笔记不能在这里改')
        if (current !== patch.content) await this.files.writeText(file, patch.content)
        entry.h = nextHash
      }
      if (patch.title !== undefined) entry.meta.title = patch.title
      if (patch.tags !== undefined) entry.meta.tags = patch.tags
      if (patch.pinned !== undefined) entry.meta.is_pinned = patch.pinned ? 1 : 0
      if (patch.favorite !== undefined) entry.meta.is_favorite = patch.favorite ? 1 : 0
      if (patch.deleted !== undefined) entry.d = patch.deleted ? 1 : 0
      entry.t = now
      entry.dev = this.deviceId
      manifest.files[id] = entry
      await this.writeManifest(manifest)
      return { id, updated: entry.t, hash: entry.h }
    })
  }

  /** 新建或修改一条待办，只碰传进来的字段 */
  saveTodo(id, patch) {
    this.requireId(id)
    const clean = {}
    for (const [key, kind] of Object.entries(TODO_FIELDS)) {
      const value = patch[key]
      if (value === undefined) continue
      const ok = kind === 'date' ? value === null || (typeof value === 'string' && DATE.test(value))
        : kind === 'flag' ? [0, 1, true, false].includes(value)
          : kind === 'number' ? Number.isInteger(value) && value > 0 && value < 1000
            : typeof value === kind && String(value).length < 20000
      if (!ok) throw new HttpError(400, `Bad ${key}`)
      clean[key] = kind === 'flag' ? Number(value) : value
    }
    return this.files.queue.run(async () => {
      const [manifest, todos] = [await this.readManifest(), await this.readTodos()]
      const index = todos.findIndex(todo => todo?.id === id)
      if (index < 0 && !clean.content?.trim()) throw new HttpError(400, '待办没有内容')
      const old = todos[index] || {
        id, content: '', description: '', tags: '', done: false, created_at: this.now(),
        due_date: null, end_date: null, focus_time_seconds: 0, is_important: 0, is_urgent: 0,
        repeat_type: 'none', repeat_days: '', repeat_interval: 1, next_due_date: null, is_recurring: 0,
        parent_todo_id: null, completions: '[]', item_type: 'todo', has_time: 0,
        is_deleted: 0, deleted_at: null, completed_at: null,
      }
      const now = Math.max(this.now(), time(old.updated_at) + 1)
      const todo = { ...old, ...clean, updated_at: now }
      if (clean.done !== undefined && clean.done !== old.done) todo.completed_at = clean.done ? now : null
      if (clean.is_deleted !== undefined) todo.deleted_at = clean.is_deleted ? now : null
      if (index < 0) todos.push(todo)
      else todos[index] = todo
      const previous = manifest.files.global_todos
      await this.files.writeText(this.file('todos.json'), JSON.stringify(todos))
      manifest.files.global_todos = {
        v: 1, t: Math.max(now, (previous?.t || 0) + 1), h: hashes.calculateTodosHash(todos), d: 0, ext: '.json', dev: this.deviceId,
      }
      await this.writeManifest(manifest)
      return todo
    })
  }

  async saveImage(tempFile, contentType) {
    const extension = IMAGE_TYPES[String(contentType || '').split(';')[0].trim().toLowerCase()]
    if (!extension) throw new HttpError(415, '不支持这种图片')
    const name = `${this.now()}_${randomBytes(16).toString('hex')}${extension}`
    await fs.mkdir(this.file('images'), { recursive: true })
    await fs.rename(tempFile, this.file('images', name))
    return `images/${name}`
  }

  static newId() { return randomUUID() }
}
