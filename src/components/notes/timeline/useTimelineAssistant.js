import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createTodo, toggleTodoComplete, updateTodo } from '../../../api/todoAPI'
import { isLockedContent } from '../../../../electron/utils/notePrivacy.mjs'
import { followUpToTodo } from '../../../utils/followUps.mjs'
import { notifyError, notifySuccess, notifyWithAction } from '../../../utils/notify'
import { toDateKey } from '../../../utils/todoDisplayUtils'
import TimeZoneUtils from '../../../utils/timeZoneUtils'
import {
  PREFS_KEY, REPLIES_KEY, buildAssistantItems, buildReplyMessages, digestAt,
  parseReply, readPrefs, readReplies, saveReply, shouldRequestReply, sourceKeyOf, weekAt, writePrefs,
  canRequestReply, effectivePace, hintFamily, hintFeedback, readHintState, recordHint, setHintPace, writeHintState,
} from '../../../utils/timelineAssistant.mjs'

const HANDLED_KEY = 'flota.followups.handled'
const PREFS_EVENT = 'timeline:assistant-prefs'
const REPLY_EVENT = 'timeline:assistant-reply'
const requested = new Set()
const inFlight = new Set()
const converting = new Set()
const HANDLED_EVENT = 'timeline:assistant-handled'

function readHandled() {
  try { return new Set(JSON.parse(localStorage.getItem(HANDLED_KEY) || '[]')) } catch { return new Set() }
}

export default function useTimelineAssistant({ items, notes, todos, refreshTodos, onTodoUpdated }) {
  const [prefs, setPrefs] = useState(() => readPrefs(localStorage))
  const [hintState, setHintState] = useState(() => readHintState(localStorage))
  const [replies, setReplies] = useState(() => readReplies(localStorage))
  const [handled, setHandled] = useState(readHandled)
  const [aiReady, setAiReady] = useState(false)
  const [pending, setPending] = useState(() => new Set(inFlight))
  const [clock, setClock] = useState(() => {
    const now = new Date()
    return { now, digestTime: digestAt(localStorage, now), weekTime: weekAt(localStorage, now) }
  })
  const updatingTodos = useRef(new Set())

  useEffect(() => {
    const syncHandled = () => setHandled(readHandled())
    window.addEventListener(HANDLED_EVENT, syncHandled)
    const syncPrefs = () => {
      setPrefs(readPrefs(localStorage))
      setHintState(readHintState(localStorage))
    }
    const syncStorage = ({ key }) => {
      if (key === PREFS_KEY || key === 'flota.timeline.assistant-state' || key === null) syncPrefs()
      if (key === REPLIES_KEY || key === null) setReplies(readReplies(localStorage))
      if (key === HANDLED_KEY || key === null) setHandled(readHandled())
    }
    const syncReply = ({ detail }) => {
      if (detail?.at != null) {
        setReplies(detail.replies)
      }
      setPending(new Set(inFlight))
    }
    window.addEventListener(PREFS_EVENT, syncPrefs)
    window.addEventListener(REPLY_EVENT, syncReply)
    window.addEventListener('storage', syncStorage)
    return () => {
      window.removeEventListener(HANDLED_EVENT, syncHandled)
      window.removeEventListener(PREFS_EVENT, syncPrefs)
      window.removeEventListener(REPLY_EVENT, syncReply)
      window.removeEventListener('storage', syncStorage)
    }
  }, [])

  useEffect(() => {
    let active = true
    let sequence = 0
    async function refreshConfig() {
      const current = ++sequence
      try {
        const result = await window.electronAPI?.ai?.getConfig()
        const config = result?.success && result.data
        if (active && current === sequence) {
          setAiReady(Boolean(config?.enabled && (config.apiKey || (config.provider === 'custom' && config.apiUrl))))
        }
      } catch {
        if (active && current === sequence) setAiReady(false)
      }
    }
    refreshConfig()
    window.addEventListener('focus', refreshConfig)
    return () => {
      active = false
      window.removeEventListener('focus', refreshConfig)
    }
  }, [])

  useEffect(() => {
    const tomorrow = new Date(clock.now.getFullYear(), clock.now.getMonth(), clock.now.getDate() + 1)
    const timer = window.setTimeout(() => {
      const now = new Date()
      setClock({ now, digestTime: digestAt(localStorage, now), weekTime: weekAt(localStorage, now) })
    }, Math.max(0, tomorrow.getTime() - Date.now()))
    return () => window.clearTimeout(timer)
  }, [clock])

  const assistantItems = useMemo(() => {
    const cards = buildAssistantItems({ items, notes, todos, handled, replies, prefs, hintState, aiReady, ...clock })
    if (pending.size && effectivePace(prefs, hintState, 'reply') !== 'off') {
      for (const item of items) {
        const sourceKey = sourceKeyOf(item)
        if (pending.has(sourceKey) && !isLockedContent(item.raw?.content)) {
          cards.push({ id: `assistant:pending:${sourceKey}`, type: 'assistant', kind: 'pending', time: item.time + 2, sourceKey })
        }
      }
    }
    return cards
  }, [items, notes, todos, handled, replies, prefs, hintState, aiReady, clock, pending])

  const shown = useCallback((item) => {
    if (item.kind === 'pending' || item.kind === 'invite') return
    const family = hintFamily(item)
    const state = readHintState(localStorage)
    const current = state[family] || {}
    const next = recordHint(current, item.id, readPrefs(localStorage)[family])
    if (current === next) return
    if (item.kind === 'due') next.lastDay = item.id.split(':').at(-1)
    if (item.kind === 'week') next.lastWeek = item.key.split(':').at(-1)
    writeHintState(localStorage, { ...state, [family]: next })
    window.dispatchEvent(new Event(PREFS_EVENT))
  }, [])

  function feedback(item, adopted) {
    const family = hintFamily(item)
    const state = readHintState(localStorage)
    const next = hintFeedback(state[family] || {}, item.id, adopted, readPrefs(localStorage)[family])
    writeHintState(localStorage, { ...state, [family]: next })
    window.dispatchEvent(new Event(PREFS_EVENT))
  }

  function changePace(item, pace, message) {
    const family = hintFamily(item)
    const previous = readPrefs(localStorage)
    const previousState = readHintState(localStorage)[family] || {}
    if (pace === 'today') {
      const state = readHintState(localStorage)
      writeHintState(localStorage, { ...state, [family]: { ...previousState, hiddenDay: toDateKey(new Date()) } })
    } else {
      setHintPace(localStorage, family, pace)
    }
    window.dispatchEvent(new Event(PREFS_EVENT))
    if (message) notifyWithAction(message, { label: '撤销', onClick: () => {
      writePrefs(localStorage, { [family]: previous[family], ...(family === 'reply' ? { replyAsked: previous.replyAsked } : {}) })
      writeHintState(localStorage, { ...readHintState(localStorage), [family]: previousState })
      window.dispatchEvent(new Event(PREFS_EVENT))
    } })
  }

  function markHandled(entries, done = true) {
    const next = readHandled()
    for (const { key } of entries) {
      if (done) next.add(key)
      else next.delete(key)
    }
    try { localStorage.setItem(HANDLED_KEY, JSON.stringify([...next].slice(-500))) } catch { /* Keep the current view responsive. */ }
    setHandled(next)
    window.dispatchEvent(new Event(HANDLED_EVENT))
  }

  async function convert(entry, item) {
    if (converting.has(entry.key)) return
    converting.add(entry.key)
    await new Promise((resolve) => setTimeout(resolve, 400))
    markHandled([entry])
    try {
      await createTodo(followUpToTodo(entry))
      feedback(item, true)
      // 时间轴默认不显示未到时间的待办，卡片消失后要说一声东西去哪了
      notifySuccess(entry.label ? `已建待办 · ${entry.label}` : '已建待办')
      await refreshTodos()
      onTodoUpdated?.()
    } catch (error) {
      markHandled([entry], false)
      notifyError(error?.message || '建待办失败')
    } finally {
      converting.delete(entry.key)
    }
  }

  async function changeTodo(id, action, message, done, item) {
    if (updatingTodos.current.has(id)) return
    updatingTodos.current.add(id)
    try {
      await action()
      feedback(item, true)
      if (done) notifySuccess(done)
      await refreshTodos()
      onTodoUpdated?.()
    } catch (error) {
      notifyError(error?.message || message)
    } finally {
      updatingTodos.current.delete(id)
    }
  }

  function postpone(todo, item) {
    return changeTodo(todo.id, () => {
      const due = TimeZoneUtils.toDate(todo.due_date)
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      due.setFullYear(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate())
      const due_date = TimeZoneUtils.isDateOnly(todo.due_date) ? toDateKey(tomorrow) : due.toISOString()
      return updateTodo(todo.id, { due_date })
    }, '推迟待办失败', '已推到明天', item)
  }

  function chooseReply(reply) {
    setHintPace(localStorage, 'reply', reply)
    window.dispatchEvent(new CustomEvent(PREFS_EVENT))
  }

  function dismiss(item) {
    feedback(item, false)
    if (item.kind === 'reply') setReplies(saveReply(localStorage, item.sourceKey, null))
    if (item.kind === 'followup') markHandled(item.entries)
    if (item.kind === 'week') markHandled([item])
  }

  const requestReply = useCallback(async ({ sourceKey, text }) => {
    const ai = window.electronAPI?.ai
    const now = new Date()
    const day = toDateKey(now)
    const prefs = readPrefs(localStorage)
    const state = readHintState(localStorage)
    const pace = effectivePace(prefs, state, 'reply')
    const count = state.reply?.requestDay === day ? state.reply.requestCount : 0
    if (!canRequestReply(pace, now, count) || !ai?.chat || !sourceKey || requested.has(sourceKey)
      || Object.hasOwn(readReplies(localStorage), sourceKey) || !shouldRequestReply(text)) return
    writeHintState(localStorage, { ...state, reply: { ...state.reply, requestDay: day, requestCount: count + 1 } })
    requested.add(sourceKey)
    inFlight.add(sourceKey)
    window.dispatchEvent(new CustomEvent(REPLY_EVENT))
    let detail
    try {
      const requestId = `timeline-assistant-${crypto.randomUUID()}`
      const result = await ai.chat(buildReplyMessages(text, pace), { maxTokens: 800, temperature: 0.7, timeoutMs: 30000, requestId })
      const reply = result?.success && parseReply(result.data?.content)
      if (reply) {
        const at = Date.now()
        detail = { sourceKey, at, replies: saveReply(localStorage, sourceKey, reply, at) }
      }
    } catch {
      // A failed optional reply does not interrupt saving a record.
    } finally {
      inFlight.delete(sourceKey)
      window.dispatchEvent(new CustomEvent(REPLY_EVENT, { detail }))
    }
  }, [])

  return {
    assistantItems,
    convert,
    shown,
    feedback,
    changePace,
    pace: (item) => effectivePace(prefs, hintState, hintFamily(item)),
    notice: (item) => hintState[hintFamily(item)]?.notice === item.id,
    ignore: (entry, item) => {
      markHandled([entry])
      if (item.entries.length === 1) feedback(item, false)
    },
    complete: (id, item) => changeTodo(id, () => toggleTodoComplete(id), '完成待办失败', undefined, item),
    postpone,
    enableReply: () => chooseReply('normal'),
    declineReply: () => chooseReply('off'),
    dismiss,
    requestReply,
  }
}
