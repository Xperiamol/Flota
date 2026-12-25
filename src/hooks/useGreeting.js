import { useEffect, useMemo, useState } from 'react'
import { fetchTodos } from '../api/todoAPI'
import { usePrefsStore } from '../store/usePrefsStore'
import { useStore } from '../store/useStore'
import { buildGreetingDetails, greetingTitle, isGreetingVisible } from '../utils/greeting.mjs'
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
  try { return new Set(JSON.parse(localStorage.getItem(HANDLED_KEY) || '[]')) } catch { return new Set() }
}

function readAI() {
  try { return JSON.parse(localStorage.getItem(AI_KEY) || 'null') } catch { return null }
}

export default function useGreeting({ enabled = true } = {}) {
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
      setTodos(null)
      try {
        const result = toListResult(await fetchTodos())
        if (active && request === sequence) setTodos(result)
      } catch {
        if (active && request === sequence) setTodos(null)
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
  const basis = details?.line
  const context = JSON.stringify([
    details?.facts.today.map(({ todo }) => [todo.id, todo.updated_at, todo.due_date]),
    details?.facts.recentNotes.map(({ note }) => [note.id, note.updated_at]),
  ])
  const ready = enabled && aiGreeting && todos !== null && !searching
  const aiLine = ready && cached?.day === day && cached.basis === basis && cached.context === context
    ? cached.text : null

  useEffect(() => {
    if (!ready || !window.electronAPI?.ai?.dailyGreeting || day !== toDateKey(new Date())) return
    const existing = readAI()
    if (existing?.day === day) {
      if (existing.text && (existing.basis !== basis || existing.context !== context)) {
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
        ? { day, text, basis, context } : { day, text: null, basis: null }
      localStorage.setItem(AI_KEY, JSON.stringify(entry))
      setCached(entry)
    })
    return () => { active = false }
  }, [ready, day, basis, context])

  const { title, line, suggestions, target } = details || {
    title: greetingTitle({ now, name, christmas }), line: '', suggestions: EMPTY,
  }
  return { title, line, suggestions, target, aiLine, now }
}
