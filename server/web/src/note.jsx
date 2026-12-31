import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { openNote } from '../../../src/utils/noteVault.ts'
import { t } from './i18n.js'
import { api, store } from './store.js'
import { Icon } from './icons.jsx'
import { dateLabel, tagsOf } from './list.jsx'

const loadContent = () => import('./content.jsx')
const Content = lazy(loadContent)
// 排版组件较大，首屏之后再取；取过一次断网也能用
if ('requestIdleCallback' in window) requestIdleCallback(loadContent)
else setTimeout(loadContent, 1500)

function Locked({ content, onOpen }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const submit = async (event) => {
    event.preventDefault()
    // 浏览器只在 HTTPS 下提供解密接口；密码和明文都不离开这台设备
    if (!crypto.subtle) { setError(t('解锁需要通过 HTTPS 访问')); return }
    try { onOpen(await openNote(content, password)) } catch { setError(t('密码不对')) }
  }
  return (
    <form className="locked" onSubmit={submit}>
      <Icon name="lock" size={34} />
      <input className={`field${error ? ' wrong' : ''}`} type="password" autoComplete="off" value={password} placeholder={t('密码')} aria-label={t('密码')} onChange={(event) => { setPassword(event.target.value); setError('') }} />
      <button className="primary" disabled={!password}>{t('解锁')}</button>
      <p role="alert">{error}</p>
    </form>
  )
}

const TOOLS = [
  ['heading', '标题', { line: '## ' }], ['bold', '粗体', { wrap: '**' }], ['list', '列表', { line: '- ' }],
  ['task', '勾选', { line: '- [ ] ' }], ['quote', '引用', { line: '> ' }],
]

function Editor({ value, onChange, focus }) {
  const area = useRef(null)
  const picker = useRef(null)
  const selection = useRef(null)
  useLayoutEffect(() => {
    const element = area.current
    const scroller = element.closest('.note-scroll')
    const top = scroller.scrollTop
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`
    scroller.scrollTop = top
  }, [value])
  useLayoutEffect(() => {
    if (selection.current) { area.current.setSelectionRange(...selection.current); selection.current = null }
  })
  useEffect(() => { if (focus) area.current.focus({ preventScroll: true }) }, [focus])

  const replace = (start, end, text, from, to = from) => {
    selection.current = [from, to]
    onChange(value.slice(0, start) + text + value.slice(end))
    area.current.focus({ preventScroll: true })
  }
  const apply = ({ line, wrap }) => {
    const { selectionStart: start, selectionEnd: end } = area.current
    if (wrap) {
      const picked = value.slice(start, end)
      if (picked.length >= 4 && picked.startsWith(wrap) && picked.endsWith(wrap)) replace(start, end, picked.slice(2, -2), start, end - 4)
      else replace(start, end, wrap + picked + wrap, start + 2, end + 2)
      return
    }
    const from = value.lastIndexOf('\n', start - 1) + 1
    const next = value.indexOf('\n', Math.max(start, end - 1))
    const to = next < 0 ? value.length : next
    const lines = value.slice(from, to).split('\n')
    const remove = lines.every(text => text.startsWith(line))
    const text = lines.map(item => (remove ? item.slice(line.length) : line + item.replace(/^(?:#{1,6} |> |- \[[ xX]\] |[-*+] )/, ''))).join('\n')
    replace(from, to, text, lines.length > 1 ? from : from + text.length, from + text.length)
  }
  /** 列表里回车自动接着写下一项，空的一项再回车就退出列表 */
  const enter = (event) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey) return
    const { selectionStart: at, selectionEnd: end } = area.current
    const from = value.lastIndexOf('\n', at - 1) + 1
    const match = /^(\s*)(?:([-*+]) (\[[ xX]\] )?|(\d+)([.)]) |(> ))/.exec(value.slice(from, at))
    if (!match || at !== end) return
    event.preventDefault()
    if (from + match[0].length === at) { replace(from, at, '', from); return }
    const mark = match[2] ? `${match[1]}${match[2]} ${match[3] ? '[ ] ' : ''}` : match[4] ? `${match[1]}${Number(match[4]) + 1}${match[5]} ` : match[0]
    replace(at, at, `\n${mark}`, at + 1 + mark.length)
  }
  const upload = async (file) => {
    if (!file) return
    const at = area.current.selectionEnd
    try {
      const { path } = await api('POST', '/api/images', file, { 'Content-Type': file.type })
      const current = area.current.value
      const position = Math.min(at, current.length)
      const text = `${position && current[position - 1] !== '\n' ? '\n' : ''}![](${path})\n`
      selection.current = [position + text.length, position + text.length]
      onChange(current.slice(0, position) + text + current.slice(position))
    } catch (error) { store.tell(error.status === 0 ? t('图片没有上传成功') : error.message) }
  }
  return (
    <>
      <textarea ref={area} className="editor" value={value} placeholder={t('写点什么…')} aria-label={t('写点什么…')} onKeyDown={enter}
        onChange={event => onChange(event.target.value)}
        onPaste={(event) => { const image = [...event.clipboardData.files].find(file => file.type.startsWith('image/')); if (image) { event.preventDefault(); upload(image) } }} />
      <div className="toolbar glass" onPointerDown={event => event.preventDefault()}>
        {TOOLS.map(([name, label, action]) => <button key={name} aria-label={t(label)} onClick={() => apply(action)}><Icon name={name} /></button>)}
        <button aria-label={t('图片')} onClick={() => picker.current.click()}><Icon name="image" /></button>
        <input ref={picker} type="file" accept="image/*" hidden onChange={(event) => { upload(event.target.files[0]); event.target.value = '' }} />
      </div>
    </>
  )
}

function Menu({ note, content, close, back }) {
  useEffect(() => {
    const escape = (event) => { if (event.key === 'Escape') close() }
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [close])
  const items = [
    ['pin', note.pinned ? '取消置顶' : '置顶', () => store.editNote(note.id, { pinned: !note.pinned }, { now: true })],
    ['heart', note.favorite ? '取消收藏' : '收藏', () => store.editNote(note.id, { favorite: !note.favorite }, { now: true })],
    ...(content === null ? [] : [['copy', '复制全文', () => navigator.clipboard?.writeText(content).then(() => store.tell(t('已复制')), () => {})]]),
    ['trash', '删除', () => {
      back()
      store.editNote(note.id, { deleted: true }, { now: true })
      store.tell(t('笔记已删除'), () => store.editNote(note.id, { deleted: false }, { now: true }))
    }, 'danger'],
  ]
  return (
    <>
      <div className="menu-back" onClick={close} />
      <div className="menu glass" role="menu">
        {items.map(([icon, label, action, tone]) => <button key={icon} role="menuitem" className={tone} onClick={() => { close(); action() }}><Icon name={icon} size={19} />{t(label)}</button>)}
      </div>
    </>
  )
}

export function NotePage({ id, note, startEditing, back, openNote: open, openTitle, showTag }) {
  const fresh = useRef(!note)
  const [body, setBody] = useState(() => (note ? null : { content: '', hash: undefined }))
  const [title, setTitle] = useState(note?.title || '')
  const [tags, setTags] = useState(note?.tags || '')
  const [editing, setEditing] = useState(startEditing || !note)
  const [unlocked, setUnlocked] = useState(null)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(false)
  const touched = useRef(false)

  // 别处更新了，而这里没有正在改的内容：换成新的
  const hash = note?.hash
  useEffect(() => {
    if (!note || note.canvas || (touched.current && store.drafts.has(id))) return undefined
    if (body && body.hash === hash) return undefined
    let live = true
    store.body(id).then((next) => { if (live && !(touched.current && store.drafts.has(id))) { setBody(next); setUnlocked(null); setError('') } }, (failure) => { if (live && !body) setError(failure.status === 0 ? t('这篇笔记还没有下载到这台设备') : failure.message) })
    return () => { live = false }
  // body 变化不需要重新读取
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, hash])
  useEffect(() => { if (note && !store.drafts.has(id)) { setTitle(note.title); setTags(note.tags) } }, [id, note?.title, note?.tags]) // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (patch) => {
    touched.current = true
    if (patch.title !== undefined) setTitle(patch.title)
    if (patch.tags !== undefined) setTags(patch.tags)
    if (patch.content !== undefined) setBody(old => ({ ...old, content: patch.content }))
    if (fresh.current) {
      // 空白的新笔记什么都不留；第一次有内容时三个字段一起存
      const next = { title, tags, content: body.content, ...patch }
      if (!next.title.trim() && !next.content.trim()) return
      fresh.current = false
      store.editNote(id, next)
    } else store.editNote(id, patch, { base: body?.hash })
  }

  const toggleEditing = () => {
    if (editing) {
      store.flushAll()
      // 新笔记的地址以 /edit 结尾；写完就去掉，刷新或从主屏幕重开时直接是阅读
      history.replaceState(history.state, '', location.hash.replace(/\/edit$/, ''))
    }
    setEditing(!editing)
  }

  const locked = !!note?.locked && !!body && !editing
  const shown = unlocked || (body && { title, tags, content: body.content })
  const readOnly = note?.canvas || note?.locked
  return (
    <article className="note">
      <header className="note-top">
        <button className="round glass back" aria-label={t('返回')} onClick={back}><Icon name="back" /></button>
        <span className="spacer" />
        {!readOnly && body && (
          <button className="round glass" aria-label={editing ? t('完成') : t('编辑')} onClick={toggleEditing}><Icon name={editing ? 'check' : 'edit'} /></button>
        )}
        {note && <button className="round glass" aria-label={t('更多')} aria-expanded={menu} onClick={() => setMenu(true)}><Icon name="more" /></button>}
        {menu && note && <Menu note={note} content={note.canvas || (note.locked && !unlocked) ? null : shown?.content ?? null} close={() => setMenu(false)} back={back} />}
      </header>
      <div className="note-scroll">
        <div className={`paper${editing ? ' editing' : ''}`}>
          {editing && !readOnly
            ? <input className="note-title" value={title} placeholder={t('标题')} aria-label={t('标题')} enterKeyHint="next" onChange={event => edit({ title: event.target.value })} />
            : (title || note?.canvas) && <h1 className="note-title">{title || t('无标题')}</h1>}
          {editing && !readOnly
            ? <input className="note-tags" value={tags} placeholder={t('标签，用逗号分开')} aria-label={t('标签，用逗号分开')} autoCapitalize="off" onChange={event => edit({ tags: event.target.value.replace(/，/g, ',') })} />
            : note && <p className="note-meta"><time>{dateLabel(note.updated)}</time>{tagsOf(shown?.tags ?? tags).map(tag => <button key={tag} onClick={() => showTag(tag)}>#{tag}</button>)}</p>}
          {error && <p className="empty">{error}</p>}
          {note?.canvas && <img className="canvas" src={`/files/images/whiteboard-preview/${encodeURIComponent(id)}.png`} alt={title} />}
          {locked && !unlocked && <Locked content={body.content} onOpen={setUnlocked} />}
          {editing && !readOnly && body && <Editor value={body.content} focus={startEditing || !note} onChange={content => edit({ content })} />}
          {!editing && !note?.canvas && shown && (!note?.locked || unlocked) && (
            <Suspense fallback={null}>
              <Content markdown={shown.content} onChange={readOnly ? null : content => edit({ content })} onOpenNote={open} onOpenTitle={openTitle} onTag={showTag} />
            </Suspense>
          )}
        </div>
      </div>
    </article>
  )
}
