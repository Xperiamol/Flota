import { useState } from 'react'
import { t } from './i18n.js'
import { store } from './store.js'
import { Sheet } from './sheet.jsx'

const THEMES = [['', '跟随系统'], ['light', '浅色'], ['dark', '深色']]
const saved = () => { try { return localStorage.getItem('theme') || '' } catch { return '' } }
export function applyTheme(theme = saved()) {
  document.documentElement.dataset.theme = theme
  // 状态栏颜色也要跟着手动选的主题走
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const dark = theme ? theme === 'dark' : meta.media.includes('dark')
    meta.content = dark ? '#161618' : '#eef4f5'
  }
}

const isApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches

export function Settings({ view, close }) {
  const [theme, setTheme] = useState(saved)
  const [copied, setCopied] = useState('')
  const choose = (next) => {
    setTheme(next)
    try { localStorage.setItem('theme', next) } catch { /* 无痕模式 */ }
    applyTheme(next)
  }
  const copy = (value) => {
    navigator.clipboard?.writeText(value).then(() => { setCopied(value); setTimeout(() => setCopied(''), 1500) }, () => {})
  }
  const leave = () => {
    if (view.pending && !confirm(t('还有修改没有发送，退出会丢失。仍要退出吗？'))) return
    store.logout().catch(error => store.tell(error.message))
  }
  const rows = view.dav ? [['同步地址', `${location.origin}/dav`], ['用户名', view.dav.user], ['同步目录', view.dav.folder]] : []
  return (
    <Sheet label={t('设置')} close={close}>
      <h1>{t('设置')}</h1>
      <div className="rows">
        <div className="row"><span>{t('主题')}</span>
          <span className="segment">{THEMES.map(([key, label]) => <button key={key} aria-pressed={theme === key} onClick={() => choose(key)}>{t(label)}</button>)}</span>
        </div>
      </div>
      {rows.length > 0 && <div className="rows">
        {rows.map(([label, value]) => <button className="row" key={label} onClick={() => copy(value)}><span>{t(label)}</span><b>{copied === value ? t('已复制') : value}</b></button>)}
      </div>}
      <div className="rows">
        {!view.online && <div className="row"><span>{t('离线')}</span></div>}
        {view.pending > 0 && <div className="row"><span>{t('待发送')}</span><b>{view.pending}</b></div>}
        {isApple && !installed() && <button className="row" onClick={() => alert(t('点按分享按钮，再选“添加到主屏幕”'))}><span>{t('添加到主屏幕')}</span></button>}
        <button className="row danger" onClick={leave}><span>{t('退出登录')}</span></button>
      </div>
    </Sheet>
  )
}
