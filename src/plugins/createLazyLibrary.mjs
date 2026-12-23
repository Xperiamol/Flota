export function createLazyLibrary(load) {
  let value = null
  let loadingPromise = null
  const listeners = new Set()

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (_) {}
    }
  }

  return {
    get() {
      return value
    },
    ensure() {
      if (value !== null) return Promise.resolve(value)
      if (loadingPromise) return loadingPromise

      loadingPromise = Promise.resolve().then(load).then((loaded) => {
        value = loaded
        loadingPromise = null
        notify()
        return value
      }).catch((error) => {
        loadingPromise = null
        throw error
      })

      return loadingPromise
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
