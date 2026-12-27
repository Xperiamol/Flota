const english = require('../locales/en-US.main')

// 语言未知（单元测试、worker 线程）时固定中文
let mainLanguage = 'zh-CN'

function setMainLanguage(language) {
  mainLanguage = typeof language === 'string' && /^en\b/i.test(language) ? 'en-US' : 'zh-CN'
}

function getMainLanguage() {
  return mainLanguage
}

function tr(source, ...args) {
  if (typeof source !== 'string') return source
  const text = mainLanguage === 'zh-CN'
    ? source
    : (Object.prototype.hasOwnProperty.call(english, source) ? english[source] : source)
  return args.length ? text.replace(/\{(\d+)\}/g, (all, i) => (i < args.length ? String(args[i] ?? '') : all)) : text
}

module.exports = { tr, setMainLanguage, getMainLanguage }
