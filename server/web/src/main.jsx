import { StrictMode, useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { t } from './i18n.js'
import { api, newId, store } from './store.js'
import { Icon } from './icons.jsx'
import { NotePage } from './note.jsx'
import { TodoList, TodoSheet } from './todo.jsx'
import { NoteList } from './list.jsx'
import { Settings, applyTheme } from './settings.jsx'

applyTheme()

/** 地址栏的 # 后面就是当前页面，这样 iPhone 的侧滑返回和浏览器后退都能用 */
export function useRoute() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  const [, tab = 'notes', id = ''] = hash.split('/')
  return { tab: tab === 'todos' ? 'todos' : 'notes', id: decodeURIComponent(id), edit: hash.endsWith('/edit') }
}
const go = (path, replace) => { if (replace) location.replace(`#/${path}`); else location.hash = `/${path}` }
const leave = (tab) => { if (history.state?.inside || history.length > 1) history.back(); else go(tab, true) }

/** iPhone 弹出键盘时页面高度不变，底部的栏会被挡住，自己量出键盘高度 */
function trackKeyboard() {
  const viewport = window.visualViewport
  if (!viewport) return
  const update = () => {
    const hidden = window.innerHeight - viewport.height - viewport.offsetTop
    document.documentElement.style.setProperty('--keyboard', `${hidden > 80 ? Math.round(hidden) : 0}px`)
    document.documentElement.classList.toggle('keyboard', hidden > 80)
  }
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
}
trackKeyboard()

function Login() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    if (!password || busy) return
    setBusy(true)
    try { await store.login(password) } catch (failure) { setError(failure.message); setBusy(false) }
  }
  return (
    <form className="login" onSubmit={submit}>
      <img src="/logo.png" alt="Flota" />
      <input type="text" name="username" autoComplete="username" value="flota" readOnly hidden />
      <input className={`field${error ? ' wrong' : ''}`} type="password" name="password" autoComplete="current-password" autoFocus
        aria-label={t('密码')} placeholder={t('密码')} value={password} onChange={(event) => { setPassword(event.target.value); setError('') }} />
      <button className="primary" disabled={!password || busy}>{t('登录')}</button>
      <p role="alert">{error}</p>
    </form>
  )
}

function Capture({ tab }) {
  const [text, setText] = useState('')
  const submit = (event) => {
    event.preventDefault()
    const value = text.trim()
    if (!value) { if (tab === 'notes') go(`notes/${newId()}/edit`); return }
    if (tab === 'notes') store.editNote(newId(), { title: '', content: value, tags: '' }, { now: true })
    else store.editTodo(newId(), { content: value })
    setText('')
  }
  return (
    <form className="capture glass" onSubmit={submit}>
      <input value={text} onChange={event => setText(event.target.value)} enterKeyHint="done" autoComplete="off"
        aria-label={tab === 'notes' ? t('记录一个想法…') : t('添加一条待办…')} placeholder={tab === 'notes' ? t('记录一个想法…') : t('添加一条待办…')} />
      {(tab === 'notes' || text.trim()) && (
        <button className={text.trim() ? 'send' : ''} aria-label={text.trim() ? t('完成') : t('新建笔记')}><Icon name={text.trim() ? 'check' : 'plus'} /></button>
      )}
    </form>
  )
}

function Toast({ notice }) {
  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => store.tell(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])
  if (!notice) return null
  return (
    <div className="toast glass" role="status" key={notice.key}>
      <span>{notice.message}</span>
      {notice.undo && <button onClick={() => { notice.undo(); store.tell(null) }}>{t('撤销')}</button>}
    </div>
  )
}

function App() {
  const view = useSyncExternalStore(store.subscribe, store.snapshot)
  const { tab, id, edit } = useRoute()
  const [query, setQuery] = useState(null)
  const [found, setFound] = useState(null)
  const [sheet, setSheet] = useState(null)

  // 冲突后内容去了副本，正在看的页面跟着过去
  useEffect(() => {
    if (store.moved && store.moved.from === id) { const { to } = store.moved; store.moved = null; go(`notes/${to}/edit`, true) }
  }, [view, id])

  useEffect(() => {
    if (!query?.trim() || tab !== 'notes') { setFound(null); return undefined }
    let live = true
    const timer = setTimeout(() => {
      api('GET', `/api/search?q=${encodeURIComponent(query.trim())}`).then(({ ids }) => { if (live) setFound(new Set(ids)) }, () => { if (live) setFound(null) })
    }, 180)
    return () => { live = false; clearTimeout(timer) }
  }, [query, tab])

  if (view.session === 'loading') return null
  if (view.session === 'login') return <Login />

  const words = (query || '').toLowerCase().split(/\s+/).filter(Boolean)
  const matches = text => words.every(word => text.toLowerCase().includes(word))
  const notes = words.length ? view.notes.filter(note => found?.has(note.id) || matches(`${note.title} ${note.tags} ${note.excerpt}`)) : view.notes
  const todos = words.length ? view.todos.filter(todo => matches(`${todo.content} ${todo.tags} ${todo.description || ''}`)) : view.todos
  const switchTab = (next) => { if (next !== tab) go(next, true); else document.querySelector('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' }) }
  const openTitle = (title) => { const note = view.notes.find(item => item.title.trim() === title.trim()); if (note) go(`notes/${note.id}`) }
  const showTag = (tag) => { go('notes'); setQuery(tag) }

  return (
    <div className={`app${id ? ' has-note' : ''}`}>
      <section className="side" inert={id && !matchMedia('(min-width: 900px)').matches ? '' : undefined}>
        <header className="top">
          {query === null ? (
            <>
              <button className="round glass" aria-label={t('设置')} onClick={() => setSheet({ settings: true })}>
                <Icon name="settings" />{(!view.online || view.pending > 0) && <i className={view.online ? 'dot' : 'dot off'} />}
              </button>
              <nav className="tabs glass" data-tab={tab}>
                {[['notes', '笔记'], ['todos', '待办']].map(([key, label]) => (
                  <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => switchTab(key)}>{t(label)}</button>
                ))}
              </nav>
              <button className="round glass" aria-label={t('搜索')} onClick={() => setQuery('')}><Icon name="search" /></button>
            </>
          ) : (
            <div className="searchbar glass">
              <Icon name="search" size={19} />
              <input autoFocus type="search" enterKeyHint="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('搜索')} aria-label={t('搜索')} />
              <button aria-label={t('关闭')} onClick={() => setQuery(null)}><Icon name="close" size={19} /></button>
            </div>
          )}
        </header>
        <main className="scroll" key={tab}>
          {tab === 'notes'
            ? <NoteList notes={notes} active={id} searching={words.length > 0} open={noteId => go(`notes/${noteId}`, !!id)} />
            : <TodoList todos={todos} searching={words.length > 0} open={todo => setSheet({ todo: todo.id })} />}
        </main>
        <Capture tab={tab} />
      </section>
      <section className="detail">
        {tab === 'notes' && id
          ? <NotePage key={id} id={id} note={view.notes.find(note => note.id === id)} startEditing={edit} back={() => leave('notes')} openNote={noteId => go(`notes/${noteId}`)} openTitle={openTitle} showTag={showTag} />
          : <img className="blank" src="/logo.png" alt="" />}
      </section>
      {sheet?.settings && <Settings view={view} close={() => setSheet(null)} />}
      {sheet?.todo && <TodoSheet todo={view.todos.find(todo => todo.id === sheet.todo)} close={() => setSheet(null)} />}
      <Toast notice={view.notice} />
    </div>
  )
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
store.start()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
