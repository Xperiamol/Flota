import { locale, t } from './i18n.js'
import { Icon } from './icons.jsx'

const dayKey = date => date.toDateString()
export function dateLabel(time) {
  const date = new Date(time)
  const now = new Date()
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (dayKey(date) === dayKey(now)) return t('今天')
  if (dayKey(date) === dayKey(yesterday)) return t('昨天')
  return date.toLocaleDateString(locale, { month: 'long', day: 'numeric', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}
const clock = time => new Date(time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
export const tagsOf = tags => String(tags || '').split(',').map(tag => tag.trim()).filter(Boolean)

function NoteCard({ note, active, open }) {
  const canvasImage = note.canvas ? `images/whiteboard-preview/${note.id}.png` : note.image
  return (
    <button className={`card${active ? ' active' : ''}`} onClick={() => open(note.id)}>
      <span className="card-text">
        {(note.title || !note.excerpt) && <strong>{note.title || t('无标题')}</strong>}
        {note.excerpt && <span className="excerpt">{note.excerpt}</span>}
        <span className="meta">
          {note.locked && <Icon name="lock" size={14} />}
          {tagsOf(note.tags).slice(0, 3).map(tag => <em key={tag}>#{tag}</em>)}
          <time>{clock(note.updated)}</time>
        </span>
      </span>
      {canvasImage && <img src={`/files/${canvasImage.split('/').map(encodeURIComponent).join('/')}`} alt="" loading="lazy" onError={(event) => { event.target.remove() }} />}
    </button>
  )
}

export function NoteList({ notes, active, searching, open }) {
  if (!notes.length) return <p className="empty">{searching ? t('没有找到') : t('还没有笔记')}</p>
  const groups = []
  for (const note of notes) {
    const label = note.pinned ? t('置顶笔记') : dateLabel(note.updated)
    if (groups.at(-1)?.label !== label) groups.push({ label, notes: [] })
    groups.at(-1).notes.push(note)
  }
  return groups.map(group => (
    <div className="group" key={group.label}>
      <h2>{group.label}</h2>
      {group.notes.map(note => <NoteCard key={note.id} note={note} active={note.id === active} open={open} />)}
    </div>
  ))
}
