import type { ElectronAPI } from './electron-api'

declare global {
  interface Window {
    /** 网页版和测试页里没有 */
    electronAPI?: ElectronAPI
    [flotaGlobal: `__flota${string}`]: any
    __saveBeforeClose?: any
    __flushEditorSaves?: any
    FlotaUI?: any
    FlotaPlugin?: any
    webkitAudioContext?: typeof AudioContext
  }
}
export {}
