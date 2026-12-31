import { useEffect, useMemo, useState } from 'react'
import { fetchTodos } from '../api/todoAPI'
import { usePrefsStore } from '../store/usePrefsStore'
import { useStore } from '../store/useStore'
import { buildGreetingDetails, greetingTitle, isGreetingVisible } from '../utils/greeting.ts'
import { toDateKey, toListResult } from '../utils/todoDisplayUtils'

const HANDLED_KEY = 'flota.followups.handled'
const AI_KEY = 'flota.greeting.ai'
const EMPTY = []
let inFlight
let lastSearchQuery = useStore.getState().searchQuery
let lastSearchResults = lastSearchQuery.trim() ? useStore.getState().notes : undefined
let lastNotes = lastSearchResults ? EMPTY : useStore.getState().notes

useStore.subscribe((state, previous) => {
  if (state.searchQuery.trim()) {
    if (state.notes === previous.notes) return
    const privateNotes = new Set(state.notes.filter(note => !isGreetingVisible(note)).map(note => note.id))
    // A removal from the same search may be a delete, so remove it from the snapshot too.
    if (lastSearchQuery === state.searchQuery && lastSearchResults) {
      const remaining = new Set(state.notes.map(note => note.id))
      lastSearchResults.forEach(note => { if (!remaining.has(note.id)) privateNotes.add(note.id) })
    }
    lastSearchResults = state.notes
    lastSearchQuery = state.searchQuery
    if (privateNotes.size) lastNotes = lastNotes.filter(note => !privateNotes.has(note.id))
  } else if (state.notes !== lastSearchResults) {
    lastNotes = state.notes
  }
})

function readHandled() {
  try { return new Set<string>(JSON.parse(localStorage.getItem(HANDLED_KEY) || '[]')) } catch { return new Set<string>() }
}

function readAI() {
  try { return JSON.parse(localStorage.getItem(AI_KEY) || 'null') } catch { return null }
}

// AI 那句可能提到的笔记被删除或上锁后，整句作废
const notesStillVisible = (ids, notes) => (ids || EMPTY).every(id => isGreetingVisible(notes.find(note => note.id === id)))

export default function useGreeting({ enabled = true }: { enabled?: boolean } = {}) {
  const notes = useStore(state => state.searchQuery.trim() || state.notes === lastSearchResults ? lastNotes : state.notes)
  const searching = useStore(state => Boolean(state.searchQuery.trim()) || state.notes === lastSearchResults)
  const name = useStore(state => state.userName)
  const christmas = useStore(state => state.christmasMode)
  const aiGreeting = usePrefsStore(state => state.aiGreeting)
  const [todos, setTodos] = useState(null)
  const [now, setNow] = useState(() => new Date())
  const [handled, setHandled] = useState(readHandled)
  const [cached, setCached] = useState(readAI)

  useEffect(() => {
    let active = true
    let sequence = 0
    const refreshTodos = async () => {
      const request = ++sequence
      try {
        const result = toListResult(await fetchTodos())
        if (active && request === sequence) setTodos(result)
      } catch {
        if (active && request === sequence) setTodos(previous => previous || EMPTY)
      }
    }
    const tick = () => {
      setNow(new Date())
      setHandled(previous => {
        const next = readHandled()
        return previous.size === next.size && [...next].every(key => previous.has(key)) ? previous : next
      })
    }
    tick()
    if (enabled) refreshTodos()
    const unsubscribe = enabled ? window.electronAPI?.todos?.onChanged?.(refreshTodos) : undefined
    const timer = window.setInterval(tick, 60_000)
    window.addEventListener('focus', tick)
    return () => {
      active = false
      unsubscribe?.()
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [enabled])

  useEffect(() => {
    const sync = event => {
      if (event.key === AI_KEY) setCached(readAI())
      if (event.key === HANDLED_KEY) setHandled(readHandled())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  const details = useMemo(() => enabled ? buildGreetingDetails({
    now, name, notes, todos: todos || EMPTY, handled, christmas,
  }) : null, [now, name, notes, todos, handled, christmas, enabled])
  const day = toDateKey(now)
  // 只有关于待办的那句会过时；换一篇笔记写不影响 AI 说过的话
  const basis = details?.target?.filterBy ? details.line : 'calm'
  const context = JSON.stringify(details?.facts.today.map(({ todo }) => [todo.id, todo.due_date]))
  const ready = enabled && aiGreeting && todos !== null && !searching
  const aiLine = ready && cached?.day === day && cached.basis === basis && cached.context === context && notesStillVisible(cached.noteIds, notes)
    ? cached.text : null

  useEffect(() => {
    if (!ready || !window.electronAPI?.ai?.dailyGreeting || day !== toDateKey(new Date())) return
    const existing = readAI()
    if (existing?.day === day) {
      if (existing.text && (existing.basis !== basis || existing.context !== context || !notesStillVisible(existing.noteIds, notes))) {
        const expired = { day, text: null, basis: null }
        localStorage.setItem(AI_KEY, JSON.stringify(expired))
        setCached(expired)
      } else {
        setCached(existing)
      }
      return
    }
    if (inFlight?.day !== day) {
      inFlight = {
        day,
        basis,
        context,
        noteIds: details.facts.recentNotes.slice(0, 5).map(({ note }) => note.id),
        promise: window.electronAPI.ai.dailyGreeting().catch(() => null),
      }
    }
    const request = inFlight
    let active = true
    request.promise.then(text => {
      if (!active || !text) return
      const current = readAI()
      if (current?.day === day) {
        setCached(current)
        return
      }
      const entry = request.basis === basis && request.context === context
        ? { day, text, basis, context, noteIds: request.noteIds } : { day, text: null, basis: null }
      localStorage.setItem(AI_KEY, JSON.stringify(entry))
      setCached(entry)
    })
    return () => { active = false }
  }, [ready, day, basis, context, notes])

  // 待办读到之前先不说话，免得先显示一句再换掉
  const { title, line, suggestions, target } = (todos && details) || {
    title: greetingTitle({ now, name, christmas }), line: '\u00a0', suggestions: EMPTY,
  }
  return { title, line, suggestions, target, aiLine, now, loaded: todos !== null }
}
