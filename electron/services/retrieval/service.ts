import storeModule = require('./store')
const { createRetrievalStore } = storeModule
import indexerModule = require('./indexer')
const { createIndexer } = indexerModule
import nativeCoreModule = require('../nativeCore')
const { quantizeVector } = nativeCoreModule

function createRetrievalService({
  getDb, recordings, isEnabled, pollMs = 5000,
  embedder = () => null,
  setIntervalFn = setInterval, clearIntervalFn = clearInterval,
  setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout
}) {
  let started = false
  let current
  let timer
  let unsubscribe
  let vectorTimer
  let vectorRunning = false

  function safely(operation, action) {
    try {
      return action()
    } catch {
      console.warn('Retrieval service could not ' + operation)
    }
  }

  function reset() {
    const previous = current
    current = undefined
    safely('stop indexing', () => previous?.indexer?.stop())
  }

  function connect() {
    const db = safely('get database', getDb)
    if (db === current?.db) return current
    reset()
    if (!db) return

    const store = createRetrievalStore(db, { loadTranscripts: content => recordings.forNote(content) })
    if (isEnabled() === false) {
      store.remove()
      current = { db }
      return current
    }
    try {
      store.install()
    } catch (error) {
      safely('remove unusable index', () => store.remove())
      throw error
    }
    const indexer = createIndexer({
      async drain(options) {
        try {
          return await store.drain(options)
        } catch {
          throw new Error('Retrieval index could not drain the queue')
        }
      }
    })
    current = { db, store, indexer }
    indexer.schedule()
    return current
  }

  function poll() {
    if (!started) return
    safely('poll queue', () => {
      const previous = current
      const state = connect()
      if (state?.indexer && state === previous &&
          state.db.prepare('SELECT 1 FROM retrieval_queue LIMIT 1').get()) state.indexer.schedule()
    })
  }

  function onRecordingChanged(name) {
    if (!started) return
    safely('queue recording references', () => {
      const state = connect()
      if (!state?.store) return
      const ids = state.db.prepare("SELECT id FROM notes WHERE instr(content, 'audio/' || ?) > 0").pluck().all(name)
      state.store.touch(ids)
    })
  }

  async function buildVectors() {
    if (!started || vectorRunning) return
    vectorRunning = true
    try {
      const state = connect()
      const provider = embedder()
      if (!state?.store || !provider) return
      const valid = () => started && current === state && embedder()?.model === provider.model
      while (valid()) {
        const rows = state.store.pendingVectors(provider.model, 8)
        if (!rows.length) break
        const embedded = []
        for (const row of rows) {
          if (!valid()) return
          const text = ((row.titleText ?? '') + '\n' + (row.bodyText ?? '')).slice(0, 1200)
          const embedding = await provider.embed(text, { background: true })
          if (!valid()) return
          const vector = quantizeVector(embedding)
          if (!vector) throw new Error('Unusable note vector')
          embedded.push({ ...row, vector })
          await new Promise(resolve => setImmediate(resolve))
        }
        if (valid()) state.store.saveVectors(provider.model, embedded)
      }
    } catch {
      if (started) console.warn('Retrieval service could not build note vectors')
    } finally {
      vectorRunning = false
    }
  }

  function scheduleVectors(delay) {
    vectorTimer = setTimeoutFn(() => {
      if (!started) return
      scheduleVectors(5 * 60 * 1000)
      return buildVectors()
    }, delay)
    vectorTimer?.unref?.()
  }

  async function vectorCandidates(query, limit, timeoutMs) {
    if (!started) return []
    let timeout
    try {
      const state = connect()
      const provider = embedder()
      if (!state?.store || !provider) return []
      const deadline = new Promise(resolve => {
        timeout = setTimeout(() => resolve(null), timeoutMs)
      })
      const vector = await Promise.race([provider.embed(query, { background: false }), deadline])
      if (!vector || !started || connect() !== state || embedder()?.model !== provider.model) return []
      return state.store.semantic(provider.model, vector, { limit })
    } catch {
      return []
    } finally {
      clearTimeout(timeout)
    }
  }

  function start() {
    if (started) return
    started = true
    const state = safely('initialize index', connect)
    if (state && !state.store) return
    unsubscribe = safely('subscribe to recordings', () => recordings.subscribe(onRecordingChanged))
    timer = safely('start queue polling', () => setIntervalFn(poll, pollMs))
    scheduleVectors(30 * 1000)
  }

  function stop() {
    started = false
    if (vectorTimer != null) clearTimeoutFn(vectorTimer)
    vectorTimer = undefined
    const previousTimer = timer
    const previousUnsubscribe = unsubscribe
    timer = undefined
    unsubscribe = undefined
    if (previousTimer != null) safely('clear queue polling', () => clearIntervalFn(previousTimer))
    reset()
    safely('unsubscribe from recordings', () => previousUnsubscribe?.())
  }

  function search(query, opts) {
    if (!started) return []
    return safely('search index', () => connect()?.store?.search(query, opts)) ?? []
  }

  async function searchHybrid(query, { limit = 20, timeoutMs = 5000 }: { limit?: any; timeoutMs?: any } = {}) {
    const vector = query.trim() ? await vectorCandidates(query, limit, timeoutMs) : []
    return search(query, { limit, vector })
  }

  async function related(query, { limit = 8 }: { limit?: any } = {}) {
    if (Array.from(query.replace(/\s/g, '')).length < 2) return []
    const candidates = await vectorCandidates(query, limit, 5000)
    const floor = Math.max(0.33, (candidates[0]?.similarity ?? 0) - 0.15)
    return candidates.filter(({ similarity }) => similarity >= floor)
      .map(({ localNoteId, similarity }) => ({ noteId: Number(localNoteId), similarity }))
  }

  return { start, stop, search, searchHybrid, related }
}

export = { createRetrievalService }
