const { createRetrievalStore } = require('./store')
const { createIndexer } = require('./indexer')

function createRetrievalService({
  getDb, recordings, isEnabled, pollMs = 5000,
  setIntervalFn = setInterval, clearIntervalFn = clearInterval
}) {
  let started = false
  let current
  let timer
  let unsubscribe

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

  function start() {
    if (started) return
    started = true
    const state = safely('initialize index', connect)
    if (state && !state.store) return
    unsubscribe = safely('subscribe to recordings', () => recordings.subscribe(onRecordingChanged))
    timer = safely('start queue polling', () => setIntervalFn(poll, pollMs))
  }

  function stop() {
    started = false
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

  return { start, stop, search }
}

module.exports = { createRetrievalService }
