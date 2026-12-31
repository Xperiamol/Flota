import { tr } from '../../../utils/tr.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createTodo, toggleTodoComplete, updateTodo } from '../../../api/todoAPI'
import { isLockedContent } from '../../../../electron/utils/notePrivacy.mjs'
import { followUpToTodo } from '../../../utils/followUps.ts'
import { notifyError, notifySuccess, notifyWithAction } from '../../../utils/notify'
import { toDateKey } from '../../../utils/todoDisplayUtils'
import TimeZoneUtils from '../../../utils/timeZoneUtils'
import {
  PREFS_KEY, REPLIES_KEY, REVIEWS_KEY, buildAssistantItems, digestAt, forgetLocked,
  readPrefs, readReplies, readReviews, reviewDue, reviewPeriod, saveReply, saveReview, shouldRequestReply, sourceKeyOf, weekAt,
  canRequestReply, effectivePace, hintFamily, hintFeedback, readHintState, recordHint, setHintPace, undoHintPace, writeHintState,
} from '../../../utils/timelineAssistant.ts'
import { eveningRequest, findingRequest, noteRefOf, noteRequest, parseInsight } from '../../../utils/proactiveAI.ts'
import { openNoteLink } from '../../../utils/linkUtils'
import { noteLabel } from '../../../utils/markdownTextUtils'
import { askAI } from '../../../utils/widgets/askAI'
import type { Note, Todo } from '../../../types/models'

const HANDLED_KEY = 'flota.followups.handled'
const PREFS_EVENT = 'timeline:assistant-prefs'
const REPLY_EVENT = 'timeline:assistant-reply'
const requested = new Set()
const inFlight = new Set()
const converting = new Set()
const HANDLED_EVENT = 'timeline:assistant-handled'

function readHandled() {
  try { return new Set<string>(JSON.parse(localStorage.getItem(HANDLED_KEY) || '[]')) } catch { return new Set<string>() }
}

const askedReviews = new Set()
const REVIEW_CHECK_MS = 5 * 60_000

async function ask(request) {
  const requestId = `timeline-assistant-${crypto.randomUUID()}`
  const result = await window.electronAPI.ai.chat(request.messages, { maxTokens: 1200, temperature: 0.7, timeoutMs: 60000, requestId })
  if (!result?.success) throw new Error(result?.error || 'AI request failed')
  return parseInsight(result.data?.content, request)
}

/** 和这条有关的旧笔记：本机语义检索；没开索引时返回空，AI 就只看待办 */
async function relatedNotes(text, notes) {
  const ids = await window.electronAPI?.notes?.related?.(text).catch(() => []) || []
  const byId = new Map(notes.map((note) => [Number(note.id), note]))
  return ids.map((id) => byId.get(Number(id))).filter(Boolean)
}

interface TimelineAssistantOptions {
  items: any[]
  notes: Note[]
  todos: Todo[]
  refreshTodos: () => unknown
  onTodoUpdated?: (todo?: any) => void
}

export default function useTimelineAssistant({ items, notes, todos, refreshTodos, onTodoUpdated }: TimelineAssistantOptions) {
  const [prefs, setPrefs] = useState(() => readPrefs(localStorage))
  const [hintState, setHintState] = useState(() => readHintState(localStorage))
  const [replies, setReplies] = useState(() => readReplies(localStorage))
  const [reviews, setReviews] = useState(() => readReviews(localStorage))
  const [handled, setHandled] = useState(readHandled)
  const [aiReady, setAiReady] = useState(false)
  const [pending, setPending] = useState(() => new Set(inFlight))
  const [leaving, setLeaving] = useState(() => new Set())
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
      if (key === REVIEWS_KEY || key === null) setReviews(readReviews(localStorage))
      if (key === HANDLED_KEY || key === null) setHandled(readHandled())
    }
    const syncReply = ({ detail }: any) => {
      if (detail?.at != null) setReplies(detail.replies)
      if (!detail?.silent) {
        setPending(new Set(inFlight))
        return
      }
      // 没什么可说：表情先淡掉再收走
      const change = (on) => setLeaving((current) => {
        const next = new Set(current)
        if (on) next.add(detail.silent)
        else next.delete(detail.silent)
        return next
      })
      change(true)
      setTimeout(() => {
        setPending(new Set(inFlight))
        change(false)
      }, 240)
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
    const cards = buildAssistantItems({ items, notes, todos, handled, replies, reviews, prefs, hintState, aiReady, ...clock })
    if (pending.size && effectivePace(prefs, hintState, 'reply') !== 'off') {
      for (const item of items) {
        const sourceKey = sourceKeyOf(item)
        if (pending.has(sourceKey) && !isLockedContent(item.raw?.content)) {
          // 和正式回复用同一个 id：卡片从表情长出来，而不是换一张
          cards.push({ id: `assistant:reply:${sourceKey}`, type: 'assistant', kind: 'pending', leaving: leaving.has(sourceKey), time: item.time + 2, sourceKey })
        }
      }
    }
    return cards
  }, [items, notes, todos, handled, replies, reviews, prefs, hintState, aiReady, clock, pending, leaving])

  const shown = useCallback((item) => {
    if (item.kind === 'pending' || item.kind === 'invite') return
    const family = hintFamily(item)
    const state = readHintState(localStorage)
    const current = state[family] || {}
    const next = recordHint(current, family, item.id, readPrefs(localStorage)[family], toDateKey(new Date()))
    if (current === next) return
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
    if (message) notifyWithAction(message, { label: tr('撤销'), onClick: () => {
      undoHintPace(localStorage, family, previous, previousState)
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
      notifySuccess(entry.label ? tr('已建待办 · {0}', entry.label) : tr('已建待办'))
      await refreshTodos()
      onTodoUpdated?.()
    } catch (error) {
      markHandled([entry], false)
      notifyError(error?.message || tr('建待办失败'))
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
    }, tr('推迟待办失败'), tr('已推到明天'), item)
  }

  function chooseReply(reply) {
    setHintPace(localStorage, 'reply', reply)
    window.dispatchEvent(new CustomEvent(PREFS_EVENT))
  }

  function dismiss(item) {
    feedback(item, false)
    if (item.kind === 'reply') setReplies(saveReply(localStorage, item.sourceKey, null))
    if (item.kind === 'evening' || item.kind === 'finding') setReviews(saveReview(localStorage, item.key, null))
    if (item.kind === 'followup') markHandled(item.entries)
    if (item.kind === 'week' || item.kind === 'due') markHandled([item])
  }

  // 刚上锁的笔记：AI 读过它之后说的话都删掉
  useEffect(() => {
    if (!forgetLocked(localStorage, notes)) return
    setReplies(readReplies(localStorage))
    setReviews(readReviews(localStorage))
  }, [notes])

  const latest = useRef({ notes, todos })
  latest.current = { notes, todos }

  // 到点了就聊聊今天，或说说最近两周的发现。窗口看得见时才问；失败的这次启动内不再试
  useEffect(() => {
    if (!aiReady || (prefs.evening === 'off' && prefs.finding === 'off')) return undefined
    const check = () => {
      if (document.visibilityState !== 'visible') return
      const now = new Date()
      for (const family of ['evening', 'finding']) {
        const state = readHintState(localStorage)
        const period = reviewPeriod(family, now)
        const id = `${family}:${period}`
        if (askedReviews.has(id) || !reviewDue(family, effectivePace(readPrefs(localStorage), state, family), now, state[family]?.lastPeriod)) continue
        const { notes, todos } = latest.current
        const request = family === 'evening' ? eveningRequest({ notes, todos, now }) : findingRequest({ notes, now })
        if (!request) continue // 记得还不够多，过会儿再看
        askedReviews.add(id)
        ask(request).then((insight) => {
          const current = readHintState(localStorage)
          writeHintState(localStorage, { ...current, [family]: { ...current[family], lastPeriod: period } })
          if (insight) saveReview(localStorage, id, { ...insight, family, at: Date.now() })
          forgetLocked(localStorage, latest.current.notes)
          setReviews(readReviews(localStorage))
        }).catch(() => { /* 可有可无的一句话，失败不打扰 */ })
      }
    }
    const first = setTimeout(check, 3000)
    const timer = setInterval(check, REVIEW_CHECK_MS)
    return () => { clearTimeout(first); clearInterval(timer) }
  }, [aiReady, prefs.evening, prefs.finding])

  const noteByRef = (ref) => notes.find((note) => noteRefOf(note) === ref && !note.is_deleted && !isLockedContent(note.content))
  const sourceNote = (item) => (item.sourceKey?.startsWith('note:') ? noteByRef(item.sourceKey.slice(5)) : null)

  /** 收下 AI 建议的一件事：建成待办，并从那条消息里拿掉 */
  async function takeSuggestion(suggestion, item) {
    const key = `${item.id}|${suggestion.text}`
    if (converting.has(key)) return
    converting.add(key)
    try {
      const source = sourceNote(item)
      await createTodo(source
        ? followUpToTodo({ text: suggestion.text, dueDate: suggestion.due, noteRef: noteRefOf(source), noteTitle: source.title })
        : { content: suggestion.text, due_date: suggestion.due })
      feedback(item, true)
      const left = (entry) => ({ ...entry, todos: (entry.todos || []).filter(({ text }) => text !== suggestion.text) })
      if (item.kind === 'reply') {
        const entry = readReplies(localStorage)[item.sourceKey]
        if (entry) setReplies(saveReply(localStorage, item.sourceKey, left(entry), entry.at))
      } else {
        const entry = readReviews(localStorage)[item.key]
        if (entry) setReviews(saveReview(localStorage, item.key, left(entry)))
      }
      notifySuccess(tr('已建待办'))
      await refreshTodos()
      onTodoUpdated?.()
    } catch (error) {
      notifyError(error?.message || tr('建待办失败'))
    } finally {
      converting.delete(key)
    }
  }

  function discuss(item) {
    feedback(item, true)
    const source = sourceNote(item)
    askAI([
      source && tr('我刚记下：{0}', String(source.content).slice(0, 1000)),
      tr('你的看法是：{0}', item.text),
      tr('就这一点往下说说。'),
    ].filter(Boolean).join('\n\n'), { autoSend: true })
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
    let detail: any = { silent: sourceKey }
    try {
      const { notes, todos } = latest.current
      const context = prefs.useHistory ? { related: await relatedNotes(text, notes), todos } : {}
      const noteRef = sourceKey.startsWith('note:') ? sourceKey.slice(5) : null
      const reply = await ask(noteRequest({ text, noteRef, pace, now, ...context }))
      const locked = reply && latest.current.notes.some((note) => isLockedContent(note.content) && reply.seen.includes(noteRefOf(note)))
      if (reply && !locked) {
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
    complete: (id, item) => changeTodo(id, () => toggleTodoComplete(id), tr('完成待办失败'), undefined, item),
    postpone,
    enableReply: () => chooseReply('normal'),
    declineReply: () => chooseReply('off'),
    dismiss,
    takeSuggestion,
    discuss,
    refLabel: (ref) => { const note = noteByRef(ref); return note ? noteLabel(note, 40) : null },
    openRef: async (ref, item) => {
      feedback(item, true)
      if (!(await openNoteLink(`app://note/${encodeURIComponent(ref)}`))) notifyError(tr('找不到链接指向的内容，可能已经被删除'))
    },
    requestReply,
  }
}
