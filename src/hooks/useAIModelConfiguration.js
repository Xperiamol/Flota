import { useCallback, useEffect, useRef, useState } from 'react'
import { isAIModelReady } from '../utils/aiCore/modelReadiness.mjs'

export default function useAIModelConfiguration() {
  const [modelReady, setModelReady] = useState(null)
  const [visionEnabled, setVisionEnabled] = useState(false)
  const configureButtonRef = useRef(null)
  const focusWhenLoaded = useRef(false)

  useEffect(() => {
    let request = 0
    const load = async () => {
      const id = ++request
      let config
      try {
        const result = await window.electronAPI?.ai?.getConfig?.()
        if (result?.success) config = result.data
      } catch {
        // Leave chat unavailable until the configuration can be read.
      }
      if (id !== request) return
      setModelReady(isAIModelReady(config))
      setVisionEnabled(config?.visionEnabled === true || config?.visionEnabled === 'true')
    }
    load()
    window.addEventListener('flota:settings-updated', load)
    window.addEventListener('focus', load)
    return () => {
      request += 1
      focusWhenLoaded.current = false
      window.removeEventListener('flota:settings-updated', load)
      window.removeEventListener('focus', load)
    }
  }, [])

  useEffect(() => {
    if (modelReady === null || !focusWhenLoaded.current) return
    focusWhenLoaded.current = false
    if (!modelReady) configureButtonRef.current?.focus()
  }, [modelReady])

  const canSendWithModel = useCallback(() => {
    if (modelReady) return true
    if (modelReady === null) focusWhenLoaded.current = true
    else window.requestAnimationFrame(() => configureButtonRef.current?.focus())
    return false
  }, [modelReady])

  return { modelReady, visionEnabled, configureButtonRef, canSendWithModel }
}
