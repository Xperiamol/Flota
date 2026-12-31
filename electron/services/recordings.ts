// Immutable revisions keep concurrent offline transcriptions from overwriting each other.
import fs = require('node:fs')
import path = require('node:path')
import cryptoModule = require('node:crypto')
const { randomUUID } = cryptoModule
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule
const folder = 'recordings-v1'
const audio = /^(?:app:\/\/)?audio\/([A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(?:mp3|m4a|wav|aac|ogg|opus|flac|webm))$/i
const nameOf = src => audio.exec(src)?.[1]
function references(content) {
  const names = new Set<string>()
  for (const m of String(content || '').matchAll(/!\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    const name = nameOf(m[1])
    if (name) names.add(name)
  }
  return [...names]
}
function validate(name, doc) {
  if (!nameOf('audio/' + name) || doc?.version !== 1 || doc.audio !== 'audio/' + name ||
      !/^\d{13}-[a-f0-9-]{36}$/.test(doc.revision) || typeof doc.text !== 'string' ||
      !doc.text.trim() || doc.text.length > 500000 || !Array.isArray(doc.segments) ||
      doc.segments.length > 20000 || JSON.stringify(doc).length > 2000000) throw Error(tr('转写文件格式不正确'))
  let last = -1
  for (const s of doc.segments) {
    if (!Number.isInteger(s.startMs) || s.startMs < 0 || s.startMs < last ||
        !Number.isInteger(s.endMs) || s.endMs <= s.startMs || s.endMs > 2147483647 ||
        typeof s.text !== 'string' || !s.text.trim()) throw Error(tr('转写时间段无效'))
    last = s.startMs
  }
  return doc
}
function createStore(root) {
  const dir = path.join(root, folder)
  const cache = new Map()
  const listeners = new Set<(name: string) => void>()
  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  function read(name) {
    if (!name || !nameOf('audio/' + name)) return null
    if (cache.has(name)) return cache.get(name)
    try {
      const item = validate(name, JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8')))
      cache.set(name, item)
      return item
    } catch { return null }
  }
  function put(name, doc) {
    validate(name, doc)
    const old = read(name)
    if (old && old.revision >= doc.revision) return old
    fs.mkdirSync(dir, { recursive: true })
    const target = path.join(dir, name + '.json')
    fs.writeFileSync(target + '.tmp', JSON.stringify(doc), { mode: 0o600 })
    fs.renameSync(target + '.tmp', target)
    cache.set(name, doc)
    for (const listener of [...listeners]) {
      try {
        listener(name)
      } catch {
        console.warn('Recording change listener failed')
      }
    }
    return doc
  }
  function save(src, data) {
    const name = nameOf(src)
    if (!name || !fs.existsSync(path.join(root, 'audio', name))) throw Error(tr('请先同步录音文件'))
    const time = Math.max(Date.now(), Number(read(name)?.revision.slice(0, 13) || 0) + 1)
    return put(name, { version: 1, audio: 'audio/' + name, revision: time + '-' + randomUUID(),
      text: data.text, segments: data.segments || [] })
  }
  async function sync(client, remoteRoot, contents) {
    const names = new Set<string>(contents.flatMap(references))
    const stats: { uploaded: number; downloaded: number; failures?: { name: string; message: string }[] } = { uploaded: 0, downloaded: 0 }
    if (!names.size) return stats
    const remote = remoteRoot.replace(/\/?$/, '/') + folder + '/'
    if (!await client.exists(remote)) await client.createDirectory(remote)
    const versions = new Map()
    for (const entry of await client.list(remote, 1)) {
      const m = /^(.+)\.(\d{13}-[a-f0-9-]{36})\.json$/.exec(entry.href.split('/').pop())
      if (m && names.has(m[1]) && m[2] > (versions.get(m[1]) || '')) versions.set(m[1], m[2])
    }
    for (const name of names) {
      try {
        const local = read(name)
        const rev = versions.get(name) || ''
        const base = remote + name + '.'
        if (local && local.revision > rev) {
          await client.uploadJson(base + local.revision + '.json', local)
          stats.uploaded++
        } else if (rev && rev > (local?.revision || '')) {
          const doc = await client.downloadJson(base + rev + '.json')
          if (doc?.revision !== rev) throw Error(tr('转写版本不匹配'))
          put(name, doc)
          stats.downloaded++
        }
      } catch (error) {
        (stats.failures ||= []).push({ name, message: error.message })
      }
    }
    return stats
  }
  /** 转写里提到这段话的录音 */
  function matching(query) {
    const needle = query.toLowerCase()
    let files = []
    try { files = fs.readdirSync(dir) } catch { /* 还没有转写 */ }
    return new Set(files.filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))
      .filter(name => read(name)?.text.toLowerCase().includes(needle)))
  }
  return { matching, read, put, save, sync, subscribe, forNote: content => references(content).map(read).filter(Boolean) }
}
let instance
function store() {
  return instance ||= createStore(require('../utils/userDataPath').getUserDataPath())
}
export = { createStore, store, nameOf, references, validate }
