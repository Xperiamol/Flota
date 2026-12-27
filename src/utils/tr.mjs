import english from '../locales/en-US.ui.mjs'

const STORAGE_KEY = 'flota-language'
const inBrowser = typeof window !== 'undefined' && typeof localStorage !== 'undefined'

// 很多文案是模块加载时就定下的常量，所以语言只在启动时读一次，切换语言靠重载窗口（见 initI18n）。
// Node 里（单元测试）固定中文。
function startupLanguage() {
  if (!inBrowser) return 'zh-CN'
  return localStorage.getItem(STORAGE_KEY) || (/^zh\b/i.test(navigator.language || '') ? 'zh-CN' : 'en-US')
}

export const uiLanguage = startupLanguage()

export const rememberLanguage = (language) => { if (inBrowser) localStorage.setItem(STORAGE_KEY, language) }

/** 给 toLocaleDateString 等用 */
export const locale = () => uiLanguage

export function tr(source, ...args) {
  const text = uiLanguage === 'zh-CN' ? source : english[source] ?? source
  return args.length ? text.replace(/\{(\d+)\}/g, (all, i) => (i < args.length ? String(args[i] ?? '') : all)) : text
}
