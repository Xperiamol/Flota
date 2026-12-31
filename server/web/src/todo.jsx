import { useState } from 'react'
import { t } from './i18n.js'
import { store } from './store.js'
import { Icon } from './icons.jsx'
import { Sheet } from './sheet.jsx'
import { tagsOf } from './list.jsx'
import { dayLabel, dueDay, dueTime, group, isDone, priority, repeatLabel, repeats, todayKey, toggle } from './todos.js'

const GROUPS = [['overdue', '已逾期'], ['today', '今天'], ['next', '接下来'], ['none', '没有日期']]

function TodoRow({ todo, open }) {
  const done = isDone(todo)
  const day = dueDay(todo)
  const level = priority(todo)
  const time = dueTime(todo)
  return (
    <div className={`todo${done ? ' done' : ''}`}>
      <button className="circle" role="checkbox" aria-checked={done} aria-label={todo.content} onClick={() => { const patch = toggle(todo); if (patch) store.editTodo(todo.id, patch) }}><Icon name="check" size={15} /></button>
      <button className="todo-body" onClick={() => open(todo)}>
        <span className="todo-title">{todo.content}</span>
        <span className="chips">
          {level && <em className={level.color}>{level.label}</em>}
          {day && <em className={!done && day < todayKey() ? 'red' : 'teal'}>{dayLabel(day)}{time && ` ${time}`}</em>}
          {repeats(todo) && <em className="gray"><Icon name="repeat" size={12} />{repeatLabel(todo)}</em>}
          {tagsOf(todo.tags).map(tag => <em className="violet" key={tag}>#{tag}</em>)}
        </span>
      </button>
    </div>
  )
}

export function TodoList({ todos, searching, open }) {
  const [showDone, setShowDone] = useState(false)
  const groups = group(todos)
  if (!todos.length) return <p className="empty">{searching ? t('没有找到') : t('没有待办')}</p>
  return (
    <>
      {GROUPS.filter(([key]) => groups[key].length).map(([key, label]) => (
        <div className="group" key={key}>
          <h2>{t(label)}</h2>
          <div className="todos">{groups[key].map(todo => <TodoRow key={todo.id} todo={todo} open={open} />)}</div>
        </div>
      ))}
      {groups.done.length > 0 && (
        <div className="group">
          <button className={`fold${showDone || searching ? ' open' : ''}`} aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{t('已完成')} {groups.done.length}<Icon name="chevron" size={15} /></button>
          {(showDone || searching) && <div className="todos">{groups.done.map(todo => <TodoRow key={todo.id} todo={todo} open={open} />)}</div>}
        </div>
      )}
    </>
  )
}

export function TodoSheet({ todo, close }) {
  const [form, setForm] = useState(() => todo && ({
    content: todo.content, description: todo.description || '', tags: todo.tags || '', day: dueDay(todo), time: dueTime(todo), is_important: Number(!!todo.is_important), is_urgent: Number(!!todo.is_urgent),
  }))
  const [initial] = useState(form)
  if (!form) return null
  const change = patch => setForm(old => ({ ...old, ...patch }))
  const save = () => {
    const patch = {}
    for (const key of ['content', 'description', 'tags', 'is_important', 'is_urgent']) if (form[key] !== initial[key]) patch[key] = form[key]
    if (patch.content !== undefined && !patch.content.trim()) delete patch.content
    if (form.day !== initial.day || form.time !== initial.time) {
      patch.due_date = form.day ? form.day + (form.time ? `T${form.time}:00` : '') : null
      patch.has_time = Number(!!(form.day && form.time))
      if (!form.day && repeats(todo)) patch.repeat_type = 'none'
    }
    if (Object.keys(patch).length) store.editTodo(todo.id, patch)
  }
  return (
    <Sheet label={t('编辑')} close={() => { if (!form.removed) save(); close() }}>
      {dismiss => (
        <>
          <textarea className="todo-input" rows={2} value={form.content} aria-label={t('待办')} onChange={event => change({ content: event.target.value.replace(/\n/g, ' ') })} />
          <div className="toggles">
            <button className="red" aria-pressed={!!form.is_important} onClick={() => change({ is_important: form.is_important ? 0 : 1 })}>{t('重要')}</button>
            <button className="blue" aria-pressed={!!form.is_urgent} onClick={() => change({ is_urgent: form.is_urgent ? 0 : 1 })}>{t('紧急')}</button>
          </div>
          <div className="rows">
            <label className="row"><span>{t('日期')}</span><input type="date" value={form.day} onChange={event => change({ day: event.target.value })} /></label>
            {form.day && <label className="row"><span>{t('时间')}</span><input type="time" value={form.time} onChange={event => change({ time: event.target.value })} /></label>}
            <label className="row"><span>{t('标签')}</span><input value={form.tags} placeholder={t('用逗号分开')} onChange={event => change({ tags: event.target.value.replace(/，/g, ',') })} /></label>
          </div>
          <textarea className="field" rows={3} value={form.description} placeholder={t('备注')} aria-label={t('备注')} onChange={event => change({ description: event.target.value })} />
          <div className="sheet-actions">
            <button className="danger" onClick={() => {
              setForm(old => ({ ...old, removed: true }))
              store.editTodo(todo.id, { is_deleted: 1 })
              store.tell(t('待办已删除'), () => store.editTodo(todo.id, { ...todo, is_deleted: 0 }))
              dismiss()
            }}><Icon name="trash" />{t('删除')}</button>
            <button className="primary" onClick={dismiss}>{t('完成')}</button>
          </div>
        </>
      )}
    </Sheet>
  )
}
