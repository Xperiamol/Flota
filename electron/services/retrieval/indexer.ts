function createIndexer(store, {
  delayMs = 500, batch = 20, setTimer = setTimeout, clearTimer = clearTimeout
}: { delayMs?: any; batch?: any; setTimer?: any; clearTimer?: (timer: any) => void } = {}) {
  let timer = null
  let running = false
  let rerun = false
  let stopped = false
  const waiters = []

  function settle() {
    if (timer !== null || running) return
    for (const resolve of waiters.splice(0)) resolve()
  }

  async function run() {
    timer = null
    if (stopped) return
    running = true
    try {
      do {
        rerun = false
        try {
          while (!stopped && (await store.drain({ limit: batch })).remaining > 0) {
            await new Promise(resolve => setImmediate(resolve))
          }
        } catch (error) {
          console.warn('Retrieval indexer drain failed', error)
        }
        if (!stopped && rerun) await new Promise(resolve => setImmediate(resolve))
      } while (!stopped && rerun)
    } finally {
      running = false
      settle()
    }
  }

  function schedule() {
    if (stopped) return
    if (running) {
      rerun = true
      return
    }
    if (timer !== null) clearTimer(timer)
    timer = setTimer(run, delayMs)
  }

  function stop() {
    stopped = true
    if (timer !== null) clearTimer(timer)
    timer = null
    settle()
  }

  function idle() {
    if (timer === null && !running) return Promise.resolve()
    return new Promise(resolve => waiters.push(resolve))
  }

  return { schedule, stop, idle }
}

export = { createIndexer }
