import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_NOTE_SORT } from '../utils/noteSort.ts'
import { INITIAL_STAR_PROMPT } from '../utils/starPrompt.ts'

/**
 * 界面偏好（只影响本机显示，不需要主进程知道）：设置 → 编辑器 / 笔记与文件 / 待办。
 * 主进程需要的偏好（关闭窗口行为、可打开的文件类型）存在设置表里。
 */
export const EDITOR_FONT_SIZES = { small: '0.9375rem', standard: '1rem', large: '1.125rem' }
export const EDITOR_READABLE_WIDTH = '760px'

export interface PrefsState {
  onboardingSeen: boolean
  aiQuickPromptSets: Record<string, any>
  aiGreeting: boolean
  editorFontSize: string
  editorWidth: string
  editorShowWordCount: boolean
  editorShowReadingTime: boolean
  noteListSort: string
  noteListPreview: boolean
  noteListTime: string
  noteKeepFilters: boolean
  noteLastFilters: Record<string, any>
  sidebarDefault: string
  sidebarLastOpen: boolean
  todoDefaultView: string
  todoLastView: string
  todoShowCompleted: boolean
  todoLastShowCompleted: boolean
  calendarDefaultView: string
  calendarLastView: string
  todoSortBy: string
  todoDefaultDue: string
  externalFileMode: string
  autoCheckUpdates: boolean
  starPrompt: { days: number; lastDay: string; snoozedAt: number; done: boolean; }
  setPref: (key: any, value: any) => void
}

export const usePrefsStore = create<PrefsState>()(
  persist(
    (set) => ({
      onboardingSeen: false,
      aiQuickPromptSets: {},
      aiGreeting: false,
      editorFontSize: 'standard', // small | standard | large
      editorWidth: 'full', // full | readable
      editorShowWordCount: true,
      editorShowReadingTime: true,
      noteListSort: DEFAULT_NOTE_SORT,
      noteListPreview: true, // 笔记列表显示正文预览
      noteListTime: 'relative', // relative（3 分钟前）| absolute（9月28日 14:05）
      noteKeepFilters: false, // 下次打开时保留笔记列表的筛选条件
      noteLastFilters: {},
      // 以下几项可以固定成某个值，也可以是 'last'（记住上次），上次的值存在对应的 *Last* 里
      sidebarDefault: 'last', // true | false | last
      sidebarLastOpen: true,
      todoDefaultView: 'quadrant', // quadrant | focus | last
      todoLastView: 'quadrant',
      todoShowCompleted: false, // 待办页显示已完成：true | false | last
      todoLastShowCompleted: false,
      calendarDefaultView: 'last', // todos | notes | focus | last
      calendarLastView: 'todos',
      todoSortBy: 'priority', // priority | dueDate | createdAt
      todoDefaultDue: 'none', // 新建待办默认截止：none | today
      externalFileMode: 'preview', // 外部文件打开后默认 preview | edit
      autoCheckUpdates: true, // 启动时自动检查更新
      starPrompt: INITIAL_STAR_PROMPT, // 点 Star 提示出现过几次、是否已处理
      setPref: (key, value) => set({ [key]: value }),
    }),
    { name: 'Flota-prefs', version: 1 }
  )
)

/** 打开时取默认值（设成 'last' 就取上次的值），之后每次改动都记下来 */
export function useRememberedState(defaultKey: string, lastKey: string) {
  const [value, setValue] = useState(() => {
    const prefs = usePrefsStore.getState()
    return prefs[defaultKey] === 'last' ? prefs[lastKey] : prefs[defaultKey]
  })
  useEffect(() => {
    const prefs = usePrefsStore.getState()
    if (prefs[lastKey] !== value) prefs.setPref(lastKey, value)
  }, [lastKey, value])
  return [value, setValue]
}

/** 把编辑器排版偏好写成 CSS 变量：所见即所得和 Markdown 源码编辑都读取它们 */
export function useApplyEditorPrefs() {
  const fontSize = usePrefsStore((state) => state.editorFontSize)
  const width = usePrefsStore((state) => state.editorWidth)
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--flota-editor-font-size', EDITOR_FONT_SIZES[fontSize] || EDITOR_FONT_SIZES.standard)
    root.style.setProperty('--flota-editor-max-width', width === 'readable' ? EDITOR_READABLE_WIDTH : 'none')
  }, [fontSize, width])
  // 其他窗口改了偏好（localStorage）时同步过来
  useEffect(() => {
    const onStorage = (event) => { if (event.key === 'Flota-prefs') usePrefsStore.persist.rehydrate() }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
}
