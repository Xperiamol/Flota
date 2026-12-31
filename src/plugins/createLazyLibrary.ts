export function createLazyLibrary<T>(load: () => T | PromiseLike<T>) {
  let value: T | null = null
  let loadingPromise: Promise<T> | null = null
  const listeners = new Set<() => void>()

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
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
