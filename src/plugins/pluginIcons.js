import { useEffect, useSyncExternalStore } from 'react'
import { createLazyLibrary } from './createLazyLibrary.mjs'

const library = createLazyLibrary(() => import('./pluginIconLibrary').then(m => m.default))
export const getPluginIcons = library.get
export const loadPluginIcons = library.ensure
export function usePluginIcons(enabled) {
  useEffect(() => {
    if (!enabled) return
    library.ensure().catch(error => console.warn('[PluginIcons] failed to load icon library:', error))
  }, [enabled])
  return useSyncExternalStore(library.subscribe, library.get)
}
