// 密码箱会话的应用内单例：接上本机存储、关闭前落盘和自动锁定。
import { useSyncExternalStore } from 'react'
import { createVaultSession, VAULT_IDLE_MS, VAULT_HIDDEN_MS } from '../utils/vaultSession.mjs'
import { reportVaultInUse } from '../utils/vaultPresence'
import { registerEditorSaver } from '../utils/editorSaveRegistry'

export const vaultSession = createVaultSession({ storage: window.localStorage })

// 新建密码箱后立刻让图片清理停手，不等下次启动
vaultSession.subscribe(() => { if (vaultSession.getState().status === 'unlocked') reportVaultInUse(true) })

registerEditorSaver(() => vaultSession.flush(), 0, () => vaultSession.isDirty())

// 切出窗口复制一段东西很常见，所以失焦不锁；闲置或长时间不可见才锁。
let hiddenAt = 0
let hiddenTimer = null
const lockIfStale = () => {
  if (vaultSession.getState().status !== 'unlocked') return
  if (vaultSession.idleFor() >= VAULT_IDLE_MS || (hiddenAt && Date.now() - hiddenAt >= VAULT_HIDDEN_MS)) vaultSession.lock()
}
setInterval(lockIfStale, 15_000)
document.addEventListener('visibilitychange', () => {
  clearTimeout(hiddenTimer)
  if (document.hidden) {
    hiddenAt = Date.now()
    hiddenTimer = setTimeout(lockIfStale, VAULT_HIDDEN_MS)
  } else {
    lockIfStale()
    hiddenAt = 0
  }
})

export const useVault = () => useSyncExternalStore(vaultSession.subscribe, vaultSession.getState)
