import { spaceKey } from './noteVault.mjs'

let reported

/** 密码箱只存在界面的本机存储里。主进程清理图片前要知道有没有，因为它看不到里面引用了哪些图片。 */
export function reportVaultInUse(inUse = Boolean(window.localStorage.getItem(spaceKey))) {
  if (reported === inUse) return
  reported = inUse
  window.electronAPI?.settings?.set('vault_in_use', inUse)
}
