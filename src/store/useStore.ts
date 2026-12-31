import type { Note, Conversation } from '../types/models'
import { tr } from '../utils/tr.ts'
import { selectionAfterRemoval } from '../utils/noteSelection'
import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'
import {
    fetchNotesRevision,
    fetchRelatedNoteIds,
    fetchDeletedNotes,
    emptyTrash as emptyTrashAPI,
    fetchTrashPolicy,
    setTrashRetention as setTrashRetentionAPI,
    createNote as createNoteAPI,
    updateNote as updateNoteAPI,
    deleteNote as deleteNoteAPI,
    restoreNote as restoreNoteAPI,
    permanentDeleteNote as permanentDeleteNoteAPI,
    batchDeleteNotes as batchDeleteNotesAPI,
    batchRestoreNotes as batchRestoreNotesAPI,
    batchPermanentDeleteNotes as batchPermanentDeleteNotesAPI,
    togglePinNote as togglePinNoteAPI,
    batchSetNoteTags
} from '../api/noteAPI'
import { fetchInstalledPlugins } from '../api/pluginAPI'
import {
    fetchConversations,
    saveConversation as saveConversationAPI,
    deleteConversation as deleteConversationAPI,
    deleteConversations as deleteConversationsAPI
} from '../api/conversationAPI'
import { normalizeTags } from '../utils/tagUtils'
import logger from '../utils/logger'
import { useLinkGraph } from './useLinkGraph'
import { sameNoteRecord } from './noteReuse'
import { loadNoteList } from './noteLoader'
import { searchNoteList } from './noteSearch.ts'
import { isContentOmitted, withFullContent } from '../utils/noteContent'
import { shouldSkipReload } from './notesFreshness.ts'

const IS_MACOS =
    typeof navigator !== 'undefined' &&
    String((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || Reflect.get(navigator, 'platform') || '')
        .toLowerCase()
        .includes('mac')

const DEFAULT_TIMELINE_TYPES = ['note', 'whiteboard', 'todo']
const DEFAULT_APP_UPDATE_INFO = {
    checking: false,
    checked: false,
    latestVersion: '',
    downloadUrl: 'https://github.com/Xperiamol/Flota/releases',
    hasUpdate: false,
    error: '',
}

const normalizeTimelineTypes = (types) => {
    if (!Array.isArray(types) || types.length === 0) return DEFAULT_TIMELINE_TYPES
    const raw = new Set(types)
    if (raw.has('note') && raw.has('todo') && raw.has('voice')) return DEFAULT_TIMELINE_TYPES

    const next = []
    if (raw.has('note') || raw.has('voice')) next.push('note')
    if (raw.has('whiteboard')) next.push('whiteboard')
    if (raw.has('todo')) next.push('todo')
    return next.length ? next : DEFAULT_TIMELINE_TYPES
}

// AI 会话的完整内容（含图片、长消息、工具结果等大对象）已外置到主进程 SQLite，
// 不再随 localStorage 持久化——否则越用越大，迟早撑爆配额导致整个 store 写入失败。
// localStorage 只保留一份轻量索引（id/title/noteId/source/时间戳），供首屏侧边栏即时渲染；
// 启动时再用 loadAiConversations 从 SQLite 水合完整消息。
const MAX_PERSISTED_CONVERSATIONS = 60

const buildConversationIndexForPersist = (conversations) => {
    if (!Array.isArray(conversations) || conversations.length === 0) return []
    return conversations.slice(0, MAX_PERSISTED_CONVERSATIONS).map((conversation) => ({
        id: conversation.id,
        title: conversation.title || '',
        noteId: conversation.noteId ?? null,
        source: conversation.source || (conversation.noteId ? 'note' : 'general'),
        createdAt: conversation.createdAt ?? null,
        updatedAt: conversation.updatedAt ?? null,
        // 完整 messages 不进 localStorage，启动后由 SQLite 水合；保留空数组兜底读取
        messages: []
    }))
}

// 把会话的元数据（标题 / 归属笔记 / 来源）写入主进程 SQLite（fire-and-forget）。
// 消息内容只由主进程的会话服务写入，渲染层不会覆盖它。
const persistConversationToDisk = (conversation) => {
    if (!conversation?.id) return
    Promise.resolve()
        .then(() => saveConversationAPI({
            id: conversation.id,
            title: conversation.title || '',
            noteId: conversation.noteId ?? null,
            source: conversation.source || (conversation.noteId ? 'note' : 'general'),
            createdAt: conversation.createdAt ?? null,
            updatedAt: conversation.updatedAt ?? null
        }))
        .catch((error) => logger.warn?.('[Store] 持久化 AI 会话失败:', error?.message || error))
}

const deleteConversationFromDisk = (id) => {
    if (!id) return
    Promise.resolve()
        .then(() => deleteConversationAPI(id))
        .catch((error) => logger.warn?.('[Store] 删除 AI 会话失败:', error?.message || error))
}

const deleteConversationsFromDisk = (ids) => {
    if (!Array.isArray(ids) || ids.length === 0) return
    Promise.resolve()
        .then(() => deleteConversationsAPI(ids))
        .catch((error) => logger.warn?.('[Store] 批量删除 AI 会话失败:', error?.message || error))
}

let noteSearchVersion = 0

export interface AppState {
  theme: string
  primaryColor: string
  whiteboardStyle: string
  titleBarStyle: "mac" | "windows"
  language: "zh-CN" | "en-US"
  notes: Note[]
  notesLoadedRevision: any
  selectedNoteId: any
  searchQuery: string
  relatedNoteIds: any[]
  graphFocusRequest: any
  isLoading: boolean
  sidebarOpen: boolean
  currentView: string
  userAvatar: string
  userName: string
  editorMode: string
  defaultMinibarMode: boolean
  maskOpacity: string
  christmasMode: boolean
  backgroundPattern: string
  patternOpacity: number
  wallpaperPath: string
  aiPanelMode: string
  aiConversations: Conversation[]
  aiStreams: Record<string, any>
  aiActiveConvId: any
  aiNoteConversationMap: Record<string, any>
  aiMessageMultiSelectRequest: any
  aiCommandRequest: any
  aiCommandCenterEnabled: boolean
  aiCommandCenterOpen: boolean
  noteNavigatorOpen: boolean
  toolbarOrder: any
  floatingPanelItems: any
  contextMenuItems: any
  pluginStoreFilters: { type: string; tab: string; category: string; search: string; }
  pluginStoreSelectedPluginId: any
  pluginStoreCategories: any[]
  pluginCommands: any[]
  settingsTabValue: number
  settingsTarget: any
  appVersion: string
  appDistribution: string
  appUpdateInfo: { checking: boolean; checked: boolean; latestVersion: string; downloadUrl: string; hasUpdate: boolean; installable?: boolean; managedByStore?: boolean; error: string; }
  filtersDefaultVisible: boolean
  todoNavigationRequest: any
  noteSearchRequest: any
  timelineFilter: { search: string; types: string[]; tags: any[]; dateRange: string; showCompleted: boolean; showFuture: boolean; quickMode: string; }
  toggleTheme: () => void
  setTheme: (theme: any) => void
  setPrimaryColor: (color: any) => void
  setWhiteboardStyle: (style: any) => void
  setTitleBarStyle: (style: any) => any
  setEditorMode: (mode: any) => void
  setDefaultMinibarMode: (enabled: any) => void
  setMaskOpacity: (opacity: any) => void
  setChristmasMode: (enabled: any) => void
  setBackgroundPattern: (pattern: any) => void
  setPatternOpacity: (opacity: any) => void
  setWallpaperPath: (path: any) => void
  setAiPanelMode: (mode: any) => void
  loadAiConversations: () => Promise<any>
  aiNewChat: (options?: any) => any
  aiEnsureNoteChat: (noteId: any, options?: any) => any
  aiDeleteConv: (id: any) => any
  aiDeleteConvs: (ids: any) => any
  aiSwitchConv: (id: any) => void
  aiSetActiveConv: (id: any) => void
  aiApplyConversation: (conversation: any) => any
  aiSetStream: (conversationId: any, stream: any) => void
  aiUpdateConv: (id: any, data: any) => any
  aiTriggerMessageMultiSelect: (convId: any, initialIndexes?: any) => void
  aiClearMessageMultiSelectRequest: () => void
  aiDispatchCommand: (prompt: any, options?: any) => void
  aiClearCommandRequest: () => void
  setAiCommandCenterEnabled: (enabled: any) => void
  setAiCommandCenterOpen: (open: any) => void
  setNoteNavigatorOpen: (open: any) => void
  setToolbarOrder: (order: any) => void
  setFloatingPanelItems: (items: any) => void
  setContextMenuItems: (items: any) => void
  setLanguage: (language: any) => void
  setPluginStoreFilters: (updates: any) => void
  setPluginStoreTab: (tab: any) => void
  setPluginStoreType: (type: any) => void
  openPluginStore: (options?: any) => void
  setPluginStoreCategory: (category: any) => void
  setPluginStoreSearch: (search: any) => void
  setPluginStoreSelectedPluginId: (pluginId: any) => void
  setPluginStoreCategories: (categories: any) => void
  setPluginCommands: (commands: any) => void
  addPluginCommand: (entry: any) => any
  removePluginCommand: (pluginId: any, commandId: any) => any
  refreshPluginCommands: () => Promise<any>
  setSettingsTabValue: (value: any) => void
  openSetting: (item: any) => void
  trashNotes: any[]
  trashLoaded: boolean
  noteTrashOpen: boolean
  setNoteTrashOpen: (open: any) => void
  trashPolicy: any
  setTrashRetention: (days: any) => Promise<any>
  selectedTrashNoteId: any
  setSelectedTrashNoteId: (id: any) => void
  loadTrash: () => Promise<any>
  emptyTrash: () => Promise<any>
  loadNotes: (options?: any) => Promise<any>
  createNote: (noteData?: any) => Promise<any>
  updateNote: (id: any, updates: any) => Promise<any>
  renameWikiLinks: (oldTitle: any, newTitle: any) => Promise<any>
  deleteNote: (id: any, options?: any) => Promise<any>
  restoreNote: (id: any) => Promise<any>
  permanentDeleteNote: (id: any, options?: any) => Promise<any>
  setSelectedNoteId: (id: any) => void
  upsertNotesFromMain: (incomingNotes?: any) => any
  loadNoteContent: (id: any) => Promise<any>
  updateNoteInList: (updatedNote: any) => any
  batchDeleteNotes: (ids: any, options?: any) => Promise<any>
  batchRestoreNotes: (ids: any) => Promise<any>
  batchPermanentDeleteNotes: (ids: any, options?: any) => Promise<any>
  batchDeleteTodos: (ids: any) => Promise<any>
  batchCompleteTodos: (ids: any) => Promise<any>
  setSearchQuery: (query: any) => any
  searchNotes: (query: any) => Promise<any>
  togglePinNote: (id: any) => Promise<any>
  setLoading: (loading: any) => void
  toggleSidebar: () => void
  setCurrentView: (view: any) => void
  setTodoNavigationRequest: (request: any) => void
  openNoteSearch: (query: any) => void
  consumeNoteSearchRequest: () => any
  consumeTodoNavigationRequest: () => any
  setAppVersion: (version: any) => void
  setAppDistribution: (distribution: any) => void
  checkForUpdates: (options?: any) => Promise<any>
  setFiltersDefaultVisible: (visible: any) => void
  setTimelineFilter: (partial: any) => void
  toggleTimelineType: (type: any) => void
  toggleTimelineTag: (tag: any) => void
  resetTimelineFilter: () => void
  setUserAvatar: (avatar: any) => void
  setUserName: (name: any) => void
  initializeSettings: () => Promise<any>
  getAllTags: () => Promise<any>
  batchSetTags: (noteIds: any, tags: any, replaceMode?: any) => Promise<any>
}

const useStore = create<AppState>()(
    persist(
        devtools(
            (set, get) => ({
                // 主题相关状态
                theme: 'system',
                primaryColor: '#1976d2',
                // 画布视觉风格：'neat' 规整（规范字体 + 实线 + 直线），'sketchy' 手绘（Excalidraw 默认）
                whiteboardStyle: 'neat',
                // macOS 下强制使用 mac 样式（并在设置中隐藏该项）
                titleBarStyle: IS_MACOS ? 'mac' : 'windows', // 标题栏样式：'mac' 或 'windows'
                language: (typeof navigator !== 'undefined' && /^zh\b/i.test(navigator.language || '')) ? 'zh-CN' : 'en-US', // 界面语言（跟随系统，非中文回退英文）

                // 笔记相关状态
                notes: [],
                notesLoadedRevision: null,
                selectedNoteId: null,
                searchQuery: '',
                relatedNoteIds: [],
                // 「在图谱中查看」：知识图谱插件打开时读取并清空 { noteId, at }
                graphFocusRequest: null,

                // UI 相关状态
                isLoading: false,
                sidebarOpen: true,
                currentView: 'notes', // 当前选中的视图：notes, todo, calendar, files, profile, settings
                userAvatar: '', // 用户头像
                userName: '', // 用户名称
                editorMode: 'wysiwyg', // 编辑器模式：'markdown' | 'wysiwyg'
                defaultMinibarMode: false, // 独立窗口默认minibar模式
                maskOpacity: 'medium', // 遮罩透明度：'none' | 'light' | 'medium' | 'heavy'
                christmasMode: false, // 圣诞模式：true | false
                backgroundPattern: 'none', // 材质纹理：none | leather | steel | paper | linen | frost | carbon | custom
                patternOpacity: 1.0, // 纹理强度 0-2
                wallpaperPath: '', // 自定义壁纸路径

                // AI 面板显示模式：'selection' 右键选中文本 | 'always' 始终显示 | 'disabled' 禁用
                aiPanelMode: 'selection',

                // AI 聊天对话状态
                aiConversations: [], // [{id, title, messages, createdAt, updatedAt}]
                // 生成中的会话：conversationId → { requestId, draft: { streamContent, toolCalls, steps, activeTool } }
                // 由主进程广播（ai:session-stream）驱动，所有窗口看到的都一样
                aiStreams: {},
                aiActiveConvId: null,
                aiNoteConversationMap: {},
                aiMessageMultiSelectRequest: null,
                aiCommandRequest: null,
                aiCommandCenterEnabled: true,
                aiCommandCenterOpen: false,
                // 笔记导航小窗（大纲/最近笔记快速跳转）
                noteNavigatorOpen: false,
                // 工具栏按钮排序（null = 使用默认排序）
                toolbarOrder: null,
                // 浮动面板自定义格式项（null = 不显示额外格式项）
                floatingPanelItems: null,
                // 编辑器右键菜单显示项（null = 使用默认项）
                contextMenuItems: null,

                // 插件商店相关 UI 状态
                pluginStoreFilters: {
                    type: 'plugin', // plugin | widget：插件扩展 Flota 本身，组件是可放进笔记的小应用
                    tab: 'market',
                    category: 'all',
                    search: ''
                },
                pluginStoreSelectedPluginId: null,
                pluginStoreCategories: [],
                pluginCommands: [],

                // 设置页面相关状态
                settingsTabValue: 0, // 设置页面当前选中的标签页
                settingsTarget: null, // 从搜索跳过来时要滚动到的那一项
                appVersion: '',
                // 'direct'（官网 / GitHub 安装包）| 'microsoft-store'（商店负责更新和开机自启）
                appDistribution: 'direct',
                appUpdateInfo: DEFAULT_APP_UPDATE_INFO,

                // 筛选器相关设置
                filtersDefaultVisible: true, // 筛选器默认是否显示
                todoNavigationRequest: null, // { filterBy, viewMode, showCompleted }
                noteSearchRequest: null, // { query, requestedAt }：从其他页面跳到笔记并搜索

                // 时间轴筛选器状态（对齐手机端 TagFilterDrawer）
                timelineFilter: {
                    search: '',
                    types: ['note', 'whiteboard', 'todo'], // 可选：note / whiteboard / todo
                    tags: [],
                    dateRange: 'all', // all | today | week | month
                    showCompleted: true,
                    showFuture: false,
                    quickMode: 'all' // all | open | media | inbox
                },

                // 主题相关 actions
                toggleTheme: () => set((state) => ({
                    theme: state.theme === 'light' ? 'dark' : 'light'
                })),

                setTheme: (theme) => set({ theme }),

                setPrimaryColor: (color) => set({ primaryColor: color }),

                setWhiteboardStyle: (style) => set({ whiteboardStyle: style === 'sketchy' ? 'sketchy' : 'neat' }),

                setTitleBarStyle: (style) => {
                    if (IS_MACOS) return
                    set({ titleBarStyle: style })
                },

                setEditorMode: (mode) => set({ editorMode: mode }),

                setDefaultMinibarMode: (enabled) => set({ defaultMinibarMode: enabled }),

                setMaskOpacity: (opacity) => set({ maskOpacity: opacity }),

                setChristmasMode: (enabled) => set({ christmasMode: enabled }),

                setBackgroundPattern: (pattern) => set({ backgroundPattern: pattern }),

                setPatternOpacity: (opacity) => set({ patternOpacity: opacity }),

                setWallpaperPath: (path) => set({ wallpaperPath: path }),

                setAiPanelMode: (mode) => set({ aiPanelMode: mode }),

                // AI 聊天对话管理
                // 启动水合：SQLite 是会话的唯一真相源，直接用它覆盖内存。
                // localStorage 索引只是首屏占位，水合后即被丢弃（不在库里的空壳一并清除）。
                loadAiConversations: async () => {
                    try {
                        const list = await fetchConversations()
                        const diskList = Array.isArray(list) ? list : []
                        const merged = diskList
                            .slice()
                            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
                        set({ aiConversations: merged })
                    } catch (error) {
                        logger.warn?.('[Store] 加载 AI 会话失败:', error?.message || error)
                    }
                },
                aiNewChat: (options = {}) => {
                    const noteId = options.noteId == null ? null : String(options.noteId)
                    // 已经有一条还没说过话的空白对话就回到它，连点新建不会攒出一串空条目
                    const blank = !noteId && !options.mode && !options.title && options.activate !== false
                        ? get().aiConversations.find((item) => item.messages?.length === 0 && !item.noteId && item.source === 'general' && !item.mode)
                        : null
                    if (blank) {
                        set({ aiActiveConvId: blank.id, selectedNoteId: null })
                        return blank.id
                    }
                    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
                    const newConv = {
                        id,
                        title: options.title || tr('新对话'),
                        messages: [],
                        createdAt: Date.now(),
                        updatedAt: Date.now(),
                        noteId,
                        source: options.mode === 'task-planning'
                            ? 'task-planning'
                            : noteId ? 'note' : 'general',
                        mode: options.mode || null
                    }
                    set(state => ({
                        aiConversations: [newConv, ...state.aiConversations],
                        aiActiveConvId: options.activate === false ? state.aiActiveConvId : id,
                        // 新建通用对话时同时离开笔记上下文。AI 页面正文在选中笔记时
                        // 会优先显示该笔记映射的对话；只更新 aiActiveConvId 会导致
                        // 新对话虽然创建成功，界面却仍停留在旧的笔记对话。
                        selectedNoteId: !noteId && options.activate !== false
                            ? null
                            : state.selectedNoteId,
                        aiNoteConversationMap: noteId
                            ? { ...state.aiNoteConversationMap, [noteId]: id }
                            : state.aiNoteConversationMap
                    }))
                    persistConversationToDisk(newConv)
                    return id
                },
                aiEnsureNoteChat: (noteId, options = {}) => {
                    if (noteId == null) {
                        const activeId = get().aiActiveConvId
                        if (activeId) return activeId
                        return get().aiNewChat(options)
                    }
                    const noteKey = String(noteId)
                    const state = get()
                    const mappedId = state.aiNoteConversationMap?.[noteKey]
                    const mappedConversation = mappedId
                        ? state.aiConversations.find((conversation) => conversation.id === mappedId)
                        : null
                    if (mappedConversation) {
                        if (options.activate !== false) set({ aiActiveConvId: mappedConversation.id })
                        return mappedConversation.id
                    }
                    const latestForNote = state.aiConversations.find((conversation) => String(conversation.noteId || '') === noteKey)
                    if (latestForNote) {
                        set((currentState) => ({
                            aiActiveConvId: options.activate === false ? currentState.aiActiveConvId : latestForNote.id,
                            aiNoteConversationMap: { ...currentState.aiNoteConversationMap, [noteKey]: latestForNote.id }
                        }))
                        return latestForNote.id
                    }
                    return get().aiNewChat({ ...options, noteId: noteKey, activate: options.activate !== false })
                },
                aiDeleteConv: (id) => {
                    set(state => {
                        const updated = state.aiConversations.filter(c => c.id !== id)
                        const aiNoteConversationMap = Object.fromEntries(
                            Object.entries(state.aiNoteConversationMap || {}).filter(([, convId]) => convId !== id)
                        )
                        return {
                            aiConversations: updated,
                            aiNoteConversationMap,
                            aiActiveConvId: state.aiActiveConvId === id
                                ? (updated[0]?.id || null)
                                : state.aiActiveConvId
                        }
                    })
                    deleteConversationFromDisk(id)
                },
                aiDeleteConvs: (ids) => {
                    const idSet = new Set(Array.isArray(ids) ? ids.filter(Boolean) : [])
                    if (idSet.size === 0) return
                    set(state => {
                        const updated = state.aiConversations.filter(c => !idSet.has(c.id))
                        const aiNoteConversationMap = Object.fromEntries(
                            Object.entries(state.aiNoteConversationMap || {}).filter(([, convId]) => !idSet.has(convId))
                        )
                        return {
                            aiConversations: updated,
                            aiNoteConversationMap,
                            aiActiveConvId: idSet.has(state.aiActiveConvId)
                                ? (updated[0]?.id || null)
                                : state.aiActiveConvId
                        }
                    })
                    deleteConversationsFromDisk([...idSet])
                },
                aiSwitchConv: (id) => set(state => {
                    const target = state.aiConversations.find(c => c.id === id)
                    // 显示用的对话由 (selectedNoteId 有值 ? noteConversationId : aiActiveConvId) 决定。
                    // 显式切到某对话时，同步打开它所属的笔记，并保证 selectedNoteId 用真实笔记 id 的类型
                    // （通常为数字）。若写成字符串，会与数字型 note.id 不匹配，导致编辑器找不到笔记而渲染空白页。
                    const noteKey = target?.noteId != null ? String(target.noteId) : null
                    const matchedNote = noteKey != null
                        ? state.notes.find(n => String(n.id) === noteKey)
                        : null
                    return {
                        aiActiveConvId: id,
                        selectedNoteId: matchedNote ? matchedNote.id : null,
                        aiNoteConversationMap: noteKey != null
                            ? { ...state.aiNoteConversationMap, [noteKey]: id }
                            : state.aiNoteConversationMap
                    }
                }),
                // 仅把某对话标记为活动态，不联动 selectedNoteId。
                // 用于「发送消息时」同步高亮当前对话，但绝不把编辑器正在显示的笔记切走 / 切成空白。
                aiSetActiveConv: (id) => set({ aiActiveConvId: id }),
                // 主进程广播的会话内容：替换消息与标题，保留渲染层自己的字段（如任务规划模式）
                aiApplyConversation: (conversation) => {
                    if (!conversation?.id) return
                    set(state => {
                        const index = state.aiConversations.findIndex(c => c.id === conversation.id)
                        if (index === -1) return { aiConversations: [conversation, ...state.aiConversations] }
                        const next = state.aiConversations.slice()
                        next[index] = { ...next[index], ...conversation }
                        return { aiConversations: next }
                    })
                },
                aiSetStream: (conversationId, stream) => set(state => {
                    if (!conversationId) return {}
                    const next = { ...state.aiStreams }
                    if (stream) next[conversationId] = stream
                    else delete next[conversationId]
                    return { aiStreams: next }
                }),
                aiUpdateConv: (id, data) => {
                    let updatedConv = null
                    set(state => ({
                        aiConversations: state.aiConversations.map(c => {
                            if (c.id !== id) return c
                            updatedConv = { ...c, ...data, updatedAt: Date.now() }
                            return updatedConv
                        })
                    }))
                    if (updatedConv) persistConversationToDisk(updatedConv)
                },
                aiTriggerMessageMultiSelect: (convId, initialIndexes = []) => set((state) => ({
                    aiActiveConvId: convId || state.aiActiveConvId,
                    aiMessageMultiSelectRequest: {
                        requestId: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                        convId: convId || state.aiActiveConvId,
                        initialIndexes: Array.isArray(initialIndexes) ? initialIndexes : []
                    }
                })),
                aiClearMessageMultiSelectRequest: () => set({ aiMessageMultiSelectRequest: null }),
                aiDispatchCommand: (prompt, options = {}) => set({
                    aiCommandRequest: {
                        requestId: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                        prompt,
                        autoSend: options.autoSend !== false
                    }
                }),
                aiClearCommandRequest: () => set({ aiCommandRequest: null }),
                setAiCommandCenterEnabled: (enabled) => set((state) => ({
                    aiCommandCenterEnabled: Boolean(enabled),
                    aiCommandCenterOpen: Boolean(enabled) ? state.aiCommandCenterOpen : false
                })),
                setAiCommandCenterOpen: (open) => set((state) => ({
                    aiCommandCenterOpen: Boolean(open) && state.aiCommandCenterEnabled
                })),

                setNoteNavigatorOpen: (open) => set({ noteNavigatorOpen: Boolean(open) }),

                setToolbarOrder: (order) => set({ toolbarOrder: order }),

                setFloatingPanelItems: (items) => set({ floatingPanelItems: items }),

                setContextMenuItems: (items) => set({ contextMenuItems: items }),

                setLanguage: (language) => set({ language }),

                setPluginStoreFilters: (updates) => set((state) => ({
                    pluginStoreFilters: {
                        ...state.pluginStoreFilters,
                        ...(updates || {})
                    }
                })),

                setPluginStoreTab: (tab) => set((state) => ({
                    pluginStoreFilters: {
                        ...state.pluginStoreFilters,
                        tab: tab || 'market'
                    }
                })),

                // 切换插件 / 组件时回到“市场 + 全部分类”，并关闭详情
                setPluginStoreType: (type) => set((state) => ({
                    pluginStoreFilters: {
                        ...state.pluginStoreFilters,
                        type: type === 'widget' ? 'widget' : 'plugin',
                        tab: state.pluginStoreFilters.tab === 'local' && type === 'widget' ? 'market' : state.pluginStoreFilters.tab,
                        category: 'all'
                    },
                    pluginStoreSelectedPluginId: null
                })),

                // 从其他地方直接跳到商店的某个位置
                openPluginStore: ({ type = 'plugin', tab = 'market' } = {}) => set((state) => ({
                    currentView: 'plugins',
                    pluginStoreFilters: { ...state.pluginStoreFilters, type, tab, category: 'all' },
                    pluginStoreSelectedPluginId: null
                })),

                setPluginStoreCategory: (category) => set((state) => ({
                    pluginStoreFilters: {
                        ...state.pluginStoreFilters,
                        category: category || 'all'
                    }
                })),

                setPluginStoreSearch: (search) => set((state) => ({
                    pluginStoreFilters: {
                        ...state.pluginStoreFilters,
                        search: search || ''
                    }
                })),

                setPluginStoreSelectedPluginId: (pluginId) => set({
                    pluginStoreSelectedPluginId: pluginId || null
                }),

                setPluginStoreCategories: (categories) => set({
                    pluginStoreCategories: Array.isArray(categories) ? categories : []
                }),

                setPluginCommands: (commands) => set({
                    pluginCommands: Array.isArray(commands) ? commands : []
                }),

                addPluginCommand: (entry) => {
                    if (!entry || !entry.commandId || !entry.pluginId) return
                    set((state) => {
                        const exists = state.pluginCommands.some(
                            (item) => item.pluginId === entry.pluginId && item.commandId === entry.commandId
                        )
                        if (exists) {
                            return {
                                pluginCommands: state.pluginCommands.map((item) =>
                                    item.pluginId === entry.pluginId && item.commandId === entry.commandId ? { ...item, ...entry } : item
                                )
                            }
                        }

                        return {
                            pluginCommands: [...state.pluginCommands, entry]
                        }
                    })
                },

                removePluginCommand: (pluginId, commandId) => {
                    if (!pluginId || !commandId) return
                    set((state) => ({
                        pluginCommands: state.pluginCommands.filter(
                            (item) => !(item.pluginId === pluginId && item.commandId === commandId)
                        )
                    }))
                },

                refreshPluginCommands: async () => {
                    try {
                        const installed = await fetchInstalledPlugins()
                        if (!Array.isArray(installed)) {
                            set({ pluginCommands: [] })
                            return []
                        }

                        const collected = []
                        installed.forEach((plugin) => {
                            if (!plugin?.enabled) return
                            const commands = Array.isArray(plugin.commands) ? plugin.commands : []
                            const pluginName = plugin?.manifest?.name || plugin?.id

                            commands.forEach((command) => {
                                collected.push({
                                    pluginId: plugin.id,
                                    pluginName,
                                    commandId: command.id,
                                    title: command.title || command.id,
                                    description: command.description || '',
                                    icon: command.icon || null,
                                    shortcut: command.shortcut || null,
                                    shortcutBinding: command.shortcutBinding || null,
                                    hidden: Boolean(command.hidden),
                                    surfaces: Array.isArray(command.surfaces)
                                        ? command.surfaces
                                            .map((surface) => (typeof surface === 'string' ? surface.trim() : ''))
                                            .filter(Boolean)
                                        : [],
                                    raw: command
                                })
                            })
                        })

                        set({ pluginCommands: collected })
                        return collected
                    } catch (error) {
                        console.error('Failed to refresh plugin commands:', error)
                        set({ pluginCommands: [] })
                        return []
                    }
                },

                // 设置页面相关 actions
                setSettingsTabValue: (value) => set({ settingsTabValue: value }),
                openSetting: (item) => set({ settingsTabValue: item.tab, settingsTarget: item }),

                // 笔记相关 actions
                // ── 回收站：单独的列表，不再替换全局 notes（否则首页统计、双链索引等都会读到已删除笔记）──
                trashNotes: [],
                trashLoaded: false,
                // 笔记页是否在看回收站（标题栏据此显示「回收站」）
                noteTrashOpen: false,
                setNoteTrashOpen: (open) => set({ noteTrashOpen: Boolean(open) }),
                // 回收站自动清理策略：{ days, since }，days 为 0 表示不自动清理
                trashPolicy: null,
                setTrashRetention: async (days) => {
                    try {
                        const result = await setTrashRetentionAPI(days)
                        set({ trashPolicy: result?.policy || null })
                        if (result?.purged) await get().loadTrash()
                        return { success: true, purged: result?.purged || 0 }
                    } catch (error) {
                        return { success: false, error: error.message }
                    }
                },
                selectedTrashNoteId: null,
                setSelectedTrashNoteId: (id) => set({ selectedTrashNoteId: id }),
                loadTrash: async () => {
                    try {
                        const [payload, trashPolicy] = await Promise.all([fetchDeletedNotes(), fetchTrashPolicy().catch(() => null)])
                        if (trashPolicy) set({ trashPolicy })
                        const rawNotes = Array.isArray(payload) ? payload : (payload?.notes || [])
                        const trashNotes = rawNotes.map((note) => ({ ...note, tags: normalizeTags(note.tags) }))
                        set((state) => ({
                            trashNotes,
                            trashLoaded: true,
                            selectedTrashNoteId: trashNotes.some((note) => note.id === state.selectedTrashNoteId) ? state.selectedTrashNoteId : null,
                        }))
                        return trashNotes
                    } catch (error) {
                        console.error('Failed to load trash:', error)
                        set({ trashLoaded: true })
                        return []
                    }
                },
                emptyTrash: async () => {
                    try {
                        const result = await emptyTrashAPI()
                        const ids = result?.ids || []
                        set({ trashNotes: [], selectedTrashNoteId: null })
                        try { ids.forEach((id) => useLinkGraph.getState().removeNote(id)) } catch {}
                        return { success: true, count: result?.count || 0 }
                    } catch (error) {
                        console.error('Failed to empty trash:', error)
                        return { success: false, error: error.message }
                    }
                },

                loadNotes: async (options = {}) => {
                    const loadOptions = options || {}
                    // 兼容旧调用：loadNotes({ deleted: true }) 只刷新回收站
                    if (loadOptions.deleted) return get().loadTrash()
                    const { ifChanged = false, ...queryOptions } = loadOptions
                    // 正在搜索时的后台刷新：重跑这次搜索，不能用完整列表盖掉结果
                    if (ifChanged && get().searchQuery.trim()) return get().searchNotes(get().searchQuery)
                    const version = ++noteSearchVersion
                    if (get().relatedNoteIds.length) set({ relatedNoteIds: [] })
                    const hasOptions = Object.keys(queryOptions).length > 0
                    let currentRevision = null
                    try {
                        const revision = await fetchNotesRevision()
                        currentRevision = Number.isInteger(revision) ? revision : null
                    } catch (error) {
                        console.warn('Failed to read notes revision:', error)
                    }
                    if (version !== noteSearchVersion) return
                    if (shouldSkipReload({
                        ifChanged,
                        hasOptions,
                        loadedRevision: get().notesLoadedRevision,
                        currentRevision,
                        noteCount: get().notes.length
                    })) return
                    if (hasOptions) set({ notesLoadedRevision: null })
                    // 已有数据时是后台刷新：不切加载态（只有列表为空时才显示骨架屏），避免整列表跟着重渲染
                    const hadNotes = get().notes.length > 0
                    if (!hadNotes) set({ isLoading: true })
                    try {
                        // 一次取全部未删除的笔记：列表、筛选、日历、首页都基于它。
                        // 以前默认只取最近 50 条，老笔记在列表里看不到，按标签也筛不出来。
                        // 只传改过的笔记，画布只带摘要，见 noteLoader
                        const notes = await loadNoteList(() => get().notes, queryOptions)
                        if (version !== noteSearchVersion) return
                        const patch: Partial<AppState> = {}
                        if (notes !== get().notes) patch.notes = notes
                        if (get().relatedNoteIds.length) patch.relatedNoteIds = []
                        patch.notesLoadedRevision = hasOptions ? null : currentRevision
                        if (get().isLoading) patch.isLoading = false
                        if (Object.keys(patch).length) set(patch)

                        // 重建双链索引
                        try {
                            useLinkGraph.getState().rebuildFromNotes(notes)
                        } catch (e) {
                            console.warn('rebuild link graph failed:', e)
                        }
                    } catch (error) {
                        console.error('Failed to load notes:', error)
                        set({ isLoading: false, notesLoadedRevision: null })
                    }
                },

                createNote: async (noteData = {}) => {
                    try {
                        const { selectAfterCreate = true, ...notePayload } = noteData || {}
                        const payloadToCreate = {
                            title: '',
                            content: '',
                            tags: [],
                            note_type: 'markdown',
                            ...notePayload
                        }
                        const result = await createNoteAPI(payloadToCreate)
                        const payload = result?.data || result
                        if (result?.success || payload) {
                            const newNote = {
                                ...payload,
                                tags: normalizeTags(payload.tags)
                            }
                            set((state) => ({
                                // 主进程的 note:created 事件可能先一步把同一条笔记并入列表，这里按 id 去重
                                notes: [newNote, ...state.notes.filter((note) => String(note.id) !== String(newNote.id))],
                                selectedNoteId: selectAfterCreate ? newNote.id : state.selectedNoteId
                            }))
                            try { useLinkGraph.getState().indexNote(newNote) } catch {}
                            return { success: true, data: newNote }
                        }
                        return { success: false, error: result?.error || 'Failed to create note' }
                    } catch (error) {
                        console.error('Failed to create note:', error)
                        return { success: false, error: error.message }
                    }
                },

                updateNote: async (id, updates) => {
                    try {
                        const result = await updateNoteAPI(id, updates)
                        const payload = result?.data || result
                        if (result?.success || payload) {
                            const tags = Array.isArray(payload.tags)
                                ? payload.tags
                                : (typeof payload.tags === 'string' && payload.tags.trim())
                                    ? payload.tags.split(',')
                                    : []
                            const updatedNote = { ...payload, tags }

                            set((state) => {
                                // 主进程的广播先于这里的回包到达，列表里可能已经是这一版：不换对象，免得整个列表再渲染一遍
                                if (sameNoteRecord(state.notes.find(note => note.id === id), updatedNote)) return state
                                return { notes: state.notes.map(note => note.id === id ? updatedNote : note) }
                            })

                            // 增量更新双链索引（仅文本笔记需要扫 [[]]，画布跳过）
                            try {
                                if (updatedNote.note_type !== 'whiteboard') {
                                    useLinkGraph.getState().indexNote(updatedNote)
                                }
                            } catch {}

                            return { success: true, data: updatedNote, ...(result?.conflictCopy ? { conflictCopy: result.conflictCopy } : {}) }
                        }
                        return { success: false, error: result?.error || 'Failed to update note' }
                    } catch (error) {
                        console.error('Failed to update note:', error)
                        return { success: false, error: error.message }
                    }
                },

                // 全库重写所有 [[oldTitle]] / [[oldTitle|alias]] / [[oldTitle#section]] -> newTitle 部分
                // 调用方在 title 改名后调用；返回受影响的笔记数量。
                renameWikiLinks: async (oldTitle, newTitle) => {
                    if (!oldTitle || !newTitle || oldTitle === newTitle) return { success: true, affected: 0 }
                    // 用大小写不敏感正则；保留 | 后别名与 # 后章节
                    const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                    const re = new RegExp(`\\[\\[(${escape(oldTitle)})((?:\\|[^\\]\\n]*)?(?:#[^\\]\\n]*)?)\\]\\]`, 'gi')
                    const state = get()
                    const targets = []
                    // 把代码块/行内代码用占位符抠掉再做替换，避免误改代码示例里的 [[oldTitle]]
                    const PLACEHOLDER = (i) => `\u0000WLR${i}\u0000`
                    const maskCode = (text) => {
                        const buckets = []
                        const masked = text
                            .replace(/```[\s\S]*?```/g, (m) => { buckets.push(m); return PLACEHOLDER(buckets.length - 1) })
                            .replace(/~~~[\s\S]*?~~~/g, (m) => { buckets.push(m); return PLACEHOLDER(buckets.length - 1) })
                            .replace(/`[^`\n]*`/g, (m) => { buckets.push(m); return PLACEHOLDER(buckets.length - 1) })
                        return { masked, buckets }
                    }
                    const restore = (text, buckets) => text.replace(/\u0000WLR(\d+)\u0000/g, (_, idx) => buckets[Number(idx)] || '')
                    state.notes.forEach((n) => {
                        if (!n || typeof n.content !== 'string' || n.note_type === 'whiteboard') return
                        re.lastIndex = 0
                        if (!re.test(n.content)) return
                        const { masked, buckets } = maskCode(n.content)
                        re.lastIndex = 0
                        if (!re.test(masked)) return
                        re.lastIndex = 0
                        const replaced = masked.replace(re, (_, _t, suffix) => `[[${newTitle}${suffix || ''}]]`)
                        const newContent = restore(replaced, buckets)
                        if (newContent !== n.content) targets.push({ id: n.id, content: newContent })
                    })
                    if (targets.length === 0) return { success: true, affected: 0 }

                    // 串行更新，避免接口并发；由 updateNote 内部触发索引更新
                    for (const { id, content } of targets) {
                        try {
                            await get().updateNote(id, { content })
                        } catch (e) {
                            console.warn('[renameWikiLinks] 更新失败:', id, e)
                        }
                    }
                    return { success: true, affected: targets.length }
                },

                deleteNote: async (id, options = {}) => {
                    try {
                        const result = await deleteNoteAPI(id)
                        if (result?.success) {
                            set((state) => ({
                                notes: state.notes.filter(note => note.id !== id),
                                selectedNoteId: selectionAfterRemoval(state.notes, state.selectedNoteId, [id], options.nextNoteId)
                            }))
                            try { useLinkGraph.getState().removeNote(id) } catch {}
                            get().loadTrash()
                            return { success: true }
                        }
                        return { success: false, error: result?.error || 'Failed to delete note' }
                    } catch (error) {
                        console.error('Failed to delete note:', error)
                        return { success: false, error: error.message }
                    }
                },

                restoreNote: async (id) => {
                    try {
                        const result = await restoreNoteAPI(id)
                        if (result?.success || result?.id) {
                            set((state) => ({
                                trashNotes: state.trashNotes.filter((note) => note.id !== id),
                                selectedTrashNoteId: state.selectedTrashNoteId === id ? null : state.selectedTrashNoteId,
                            }))
                            await get().loadNotes()
                            return { success: true }
                        }
                        return { success: false, error: result?.error || 'Failed to restore note' }
                    } catch (error) {
                        console.error('Failed to restore note:', error)
                        return { success: false, error: error.message }
                    }
                },

                permanentDeleteNote: async (id, options = {}) => {
                    try {
                        const result = await permanentDeleteNoteAPI(id)
                        if (result?.success || result === true) {
                            set((state) => ({
                                notes: state.notes.filter(note => note.id !== id),
                                trashNotes: state.trashNotes.filter((note) => note.id !== id),
                                selectedTrashNoteId: state.selectedTrashNoteId === id ? null : state.selectedTrashNoteId,
                                selectedNoteId: selectionAfterRemoval(state.notes, state.selectedNoteId, [id], options.nextNoteId)
                            }))
                            try { useLinkGraph.getState().removeNote(id) } catch {}
                            return { success: true }
                        }
                        return { success: false, error: result?.error || 'Failed to permanently delete note' }
                    } catch (error) {
                        console.error('Failed to permanently delete note:', error)
                        return { success: false, error: error.message }
                    }
                },

                setSelectedNoteId: (id) => set({ selectedNoteId: id }),

                // 局部更新笔记列表中的单个笔记（不重新排序）
                // 主进程推送的笔记快照（如 AI 工具直接写库）：已在列表中则合并，否则插到最前
                upsertNotesFromMain: (incomingNotes = []) => {
                    const list = (Array.isArray(incomingNotes) ? incomingNotes : [])
                        .filter((note) => note && note.id != null && !note.is_deleted)
                        .map((note) => ({ ...note, tags: normalizeTags(note.tags) }))
                    if (list.length === 0) return
                    set((state) => {
                        const byId = new Map(list.map((note) => [String(note.id), note]))
                        const merged = state.notes.map((note) => {
                            const fresh = byId.get(String(note.id))
                            if (!fresh) return note
                            byId.delete(String(note.id))
                            return { ...note, ...fresh }
                        })
                        return { notes: [...byId.values(), ...merged] }
                    })
                    try { list.forEach((note) => useLinkGraph.getState().indexNote(note)) } catch {}
                },

                // 取到一篇笔记的全文并放回列表。画布第一次打开时正文还不在内存里
                loadNoteContent: async (id) => {
                    const find = () => get().notes.find((note) => String(note.id) === String(id))
                    const full = await withFullContent(find())
                    if (isContentOmitted(find())) get().updateNoteInList(full)
                    return find() || full
                },

                updateNoteInList: (updatedNote) => {
                    set((state) => {
                        // 本窗口保存后主进程会把同一条笔记广播回来；内容没变就不惊动订阅者
                        const current = state.notes.find(note => note.id === updatedNote.id)
                        if (!current) return state
                        const merged = { ...current, ...updatedNote }
                        if (updatedNote.tags !== undefined) merged.tags = normalizeTags(updatedNote.tags)
                        if (sameNoteRecord(current, merged)) return state
                        return { notes: state.notes.map(note => note.id === updatedNote.id ? merged : note) }
                    })
                },

                // 批量删除笔记
                batchDeleteNotes: async (ids, options = {}) => {
                    try {
                        const result = await batchDeleteNotesAPI(ids)
                        if (result?.success || result === true) {
                            set((state) => ({
                                notes: state.notes.filter(note => !ids.includes(note.id)),
                                selectedNoteId: selectionAfterRemoval(state.notes, state.selectedNoteId, ids, options.nextNoteId)
                            }))
                            try { ids.forEach((id) => useLinkGraph.getState().removeNote(id)) } catch {}
                            get().loadTrash()
                            return { success: true }
                        }
                        return { success: false, error: result?.error || 'Failed to batch delete notes' }
                    } catch (error) {
                        console.error('Failed to batch delete notes:', error)
                        return { success: false, error: error.message }
                    }
                },

                // 批量恢复笔记
                batchRestoreNotes: async (ids) => {
                    try {
                        const result = await batchRestoreNotesAPI(ids)
                        if (result?.success || result === true) {
                            set((state) => ({
                                trashNotes: state.trashNotes.filter((note) => !ids.includes(note.id)),
                                selectedTrashNoteId: ids.includes(state.selectedTrashNoteId) ? null : state.selectedTrashNoteId,
                            }))
                            await get().loadNotes()
                            return { success: true }
                        }
                        return { success: false, error: result?.error || 'Failed to batch restore notes' }
                    } catch (error) {
                        console.error('Failed to batch restore notes:', error)
                        return { success: false, error: error.message }
                    }
                },

                // 批量永久删除笔记
                batchPermanentDeleteNotes: async (ids, options = {}) => {
                    try {
                        const result = await batchPermanentDeleteNotesAPI(ids)
                        if (result?.success || result === true) {
                            set((state) => ({
                                notes: state.notes.filter(note => !ids.includes(note.id)),
                                trashNotes: state.trashNotes.filter((note) => !ids.includes(note.id)),
                                selectedTrashNoteId: ids.includes(state.selectedTrashNoteId) ? null : state.selectedTrashNoteId,
                                selectedNoteId: selectionAfterRemoval(state.notes, state.selectedNoteId, ids, options.nextNoteId)
                            }))
                            try { ids.forEach((id) => useLinkGraph.getState().removeNote(id)) } catch {}
                            return { success: true }
                        }
                        return { success: false, error: result?.error || 'Failed to batch permanent delete notes' }
                    } catch (error) {
                        console.error('Failed to batch permanent delete notes:', error)
                        return { success: false, error: error.message }
                    }
                },

                // 批量删除待办事项
                batchDeleteTodos: async (ids) => {
                    try {
                        if (window.electronAPI?.todos) {
                            const result = await window.electronAPI.todos.batchDelete(ids)
                            if (result?.success) {
                                return { success: true }
                            }
                        }
                        return { success: false, error: 'Failed to batch delete todos' }
                    } catch (error) {
                        console.error('Failed to batch delete todos:', error)
                        return { success: false, error: error.message }
                    }
                },

                // 批量完成待办事项
                batchCompleteTodos: async (ids) => {
                    try {
                        if (window.electronAPI?.todos) {
                            const result = await window.electronAPI.todos.batchComplete(ids)
                            if (result?.success) {
                                return { success: true }
                            }
                        }
                        return { success: false, error: 'Failed to batch complete todos' }
                    } catch (error) {
                        console.error('Failed to batch complete todos:', error)
                        return { success: false, error: error.message }
                    }
                },

                setSearchQuery: (query) => {
                    ++noteSearchVersion
                    set({ searchQuery: query, relatedNoteIds: [] })
                },

                searchNotes: async (query) => {
                    const version = ++noteSearchVersion
                    set({ searchQuery: query, relatedNoteIds: [] })
                    try {
                        await searchNoteList(query.trim(), {
                            isCurrent: () => noteSearchVersion === version && get().searchQuery === query,
                            load: options => loadNoteList(() => get().notes, options),
                            getNotes: () => get().notes,
                            fetchRelated: fetchRelatedNoteIds,
                            publish: (notes, relatedNoteIds = []) => set({ notes, relatedNoteIds, notesLoadedRevision: null, isLoading: false })
                        })
                    } catch {
                        console.error('Failed to search notes')
                    }
                },

                // 切换笔记置顶状态
                togglePinNote: async (id) => {
                    try {
                        const result = await togglePinNoteAPI(id)
                        const payload = result?.data || result
                        if ((result?.success || payload) && payload) {
                            const updatedNote = {
                                ...payload,
                                tags: Array.isArray(payload.tags)
                                    ? payload.tags
                                    : (typeof payload.tags === 'string' && payload.tags.trim())
                                        ? payload.tags.split(',')
                                        : []
                            }
                            set((state) => ({
                                notes: state.notes.map(note =>
                                    note.id === id ? updatedNote : note
                                )
                            }))
                            return { success: true, data: updatedNote }
                        }
                        return { success: false, error: result?.error || 'Failed to toggle pin note' }
                    } catch (error) {
                        console.error('Failed to toggle pin note:', error)
                        return { success: false, error: error.message }
                    }
                },

                // UI 相关 actions
                setLoading: (loading) => set({ isLoading: loading }),

                toggleSidebar: () => set((state) => ({
                    sidebarOpen: !state.sidebarOpen
                })),

                setCurrentView: (view) => set({ currentView: view }),



                setTodoNavigationRequest: (request) => set({
                    todoNavigationRequest: request ? {
                        filterBy: request.filterBy || 'all',
                        viewMode: request.viewMode || 'focus',
                        showCompleted: typeof request.showCompleted === 'boolean' ? request.showCompleted : false,
                        todoId: request.todoId || null,
                        autoStart: Boolean(request.autoStart),
                        requestedAt: Date.now(),
                    } : null
                }),

                // 打开笔记页并用关键词搜索（首页高频词等入口）
                openNoteSearch: (query) => set({
                    currentView: 'notes',
                    noteSearchRequest: { query: String(query || ''), requestedAt: Date.now() }
                }),
                consumeNoteSearchRequest: () => {
                    const request = get().noteSearchRequest
                    if (request) set({ noteSearchRequest: null })
                    return request || null
                },

                consumeTodoNavigationRequest: () => {
                    const request = get().todoNavigationRequest
                    if (request) {
                        set({ todoNavigationRequest: null })
                    }
                    return request || null
                },

                setAppVersion: (version) => set({ appVersion: String(version || '') }),
                setAppDistribution: (distribution) => set({ appDistribution: distribution === 'microsoft-store' ? 'microsoft-store' : 'direct' }),

                checkForUpdates: async ({ silent = false } = {}) => {
                    if (!window.electronAPI?.system?.checkForUpdates) return null
                    const previous = get().appUpdateInfo || DEFAULT_APP_UPDATE_INFO
                    set({
                        appUpdateInfo: {
                            ...previous,
                            checking: true,
                            error: silent ? '' : previous.error,
                        }
                    })
                    try {
                        const result = await window.electronAPI.system.checkForUpdates()
                        if (!result?.success || !result?.data?.latestVersion) {
                            throw new Error(result?.error || tr('未获取到最新版本号'))
                        }
                        set({
                            appVersion: String(result.data.currentVersion || get().appVersion || ''),
                            appUpdateInfo: {
                                checking: false,
                                checked: true,
                                latestVersion: result.data.latestVersion,
                                downloadUrl: result.data.downloadUrl || DEFAULT_APP_UPDATE_INFO.downloadUrl,
                                hasUpdate: Boolean(result.data.hasUpdate),
                                installable: Boolean(result.data.installable),
                                managedByStore: Boolean(result.data.managedByStore),
                                error: '',
                            }
                        })
                        return result
                    } catch (error) {
                        const message = String(error?.message || '')
                        const friendlyMessage = message.includes("No handler registered for 'system:check-for-updates'")
                            ? tr('更新检查模块已更新，请重启应用后再试')
                            : (error?.message || tr('检查更新失败'))
                        set({
                            appUpdateInfo: {
                                checking: false,
                                checked: false,
                                latestVersion: '',
                                downloadUrl: DEFAULT_APP_UPDATE_INFO.downloadUrl,
                                hasUpdate: false,
                                error: silent ? '' : friendlyMessage,
                            }
                        })
                        return { success: false, error: friendlyMessage }
                    }
                },

                // 筛选器相关 actions
                setFiltersDefaultVisible: (visible) => set({ filtersDefaultVisible: visible }),

                // 时间轴筛选器 actions
                setTimelineFilter: (partial) => set((state) => ({
                    timelineFilter: {
                        ...state.timelineFilter,
                        ...(typeof partial === 'function' ? partial(state.timelineFilter) : partial)
                    }
                })),
                toggleTimelineType: (type) => set((state) => {
                    const cur = normalizeTimelineTypes(state.timelineFilter.types)
                    const next = cur.includes(type)
                        ? cur.filter((t) => t !== type)
                        : [...cur, type]
                    return { timelineFilter: { ...state.timelineFilter, types: next.length ? next : cur } }
                }),
                toggleTimelineTag: (tag) => set((state) => {
                    const cur = state.timelineFilter.tags
                    return {
                        timelineFilter: {
                            ...state.timelineFilter,
                            tags: cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]
                        }
                    }
                }),
                resetTimelineFilter: () => set((state) => ({
                    timelineFilter: {
                        ...state.timelineFilter,
                        search: '',
                        tags: [],
                        dateRange: 'all',
                        types: ['note', 'whiteboard', 'todo'],
                        showCompleted: true,
                        showFuture: false,
                        quickMode: 'all'
                    }
                })),

                // 用户头像相关 actions
                setUserAvatar: (avatar) => set({ userAvatar: avatar }),

                // 用户名称相关 actions
                setUserName: (name) => set({ userName: name }),

                // 初始化设置
                initializeSettings: async () => {
                    try {
                        if (window.electronAPI?.settings) {
                            const result = await window.electronAPI.settings.getAll()
                            if (result?.success && result.data) {
                                const settings = result.data
                                if (settings.theme) {
                                    set({ theme: settings.theme })
                                }
                                if (settings.customThemeColor) {
                                    set({ primaryColor: settings.customThemeColor })
                                }
                                if (settings.userAvatar !== undefined) {
                                    set({ userAvatar: settings.userAvatar || '' })
                                }
                                if (settings.userName !== undefined) {
                                    set({ userName: settings.userName || '' })
                                }
                                if (!IS_MACOS && settings.titleBarStyle) {
                                    set({ titleBarStyle: settings.titleBarStyle })
                                }
                                if (settings.language) {
                                    set({ language: settings.language })
                                }
                                if (settings.defaultMinibarMode !== undefined) {
                                    set({ defaultMinibarMode: Boolean(settings.defaultMinibarMode) })
                                }
                                if (settings.christmasMode !== undefined) {
                                    set({ christmasMode: Boolean(settings.christmasMode) })
                                }
                                if (settings.whiteboardStyle) {
                                    set({ whiteboardStyle: settings.whiteboardStyle === 'sketchy' ? 'sketchy' : 'neat' })
                                }
                                if (settings.maskOpacity) {
                                    set({ maskOpacity: settings.maskOpacity })
                                }
                                if (settings.backgroundPattern) {
                                    set({ backgroundPattern: settings.backgroundPattern })
                                }
                                if (settings.patternOpacity !== undefined) {
                                    set({ patternOpacity: Number(settings.patternOpacity) })
                                }
                                if (settings.wallpaperPath !== undefined) {
                                    set({ wallpaperPath: settings.wallpaperPath || '' })
                                }
                                if (settings.editorMode) {
                                    set({ editorMode: settings.editorMode })
                                }
                                if (settings.aiPanelMode) {
                                    set({ aiPanelMode: settings.aiPanelMode })
                                }
                                if (settings.toolbarOrder !== undefined) {
                                    set({ toolbarOrder: settings.toolbarOrder || null })
                                }
                                if (settings.floatingPanelItems !== undefined) {
                                    set({ floatingPanelItems: settings.floatingPanelItems || null })
                                }
                                if (settings.contextMenuItems !== undefined) {
                                    set({ contextMenuItems: settings.contextMenuItems || null })
                                }
                            }
                        }
                        // 兜底：macOS 下始终锁定为 mac，避免历史持久化/远端写入覆盖
                        if (IS_MACOS) {
                            set({ titleBarStyle: 'mac' })
                        }
                    } catch (error) {
                        console.error('Failed to load settings:', error)
                    }
                },

                // 标签相关 actions
                getAllTags: async () => {
                    try {
                        if (window.electronAPI?.tags) {
                            const result = await window.electronAPI.tags.getAll()
                            if (result?.success) {
                                return result.data || []
                            }
                        }
                        return []
                    } catch (error) {
                        console.error('Failed to get all tags:', error)
                        return []
                    }
                },

                // 批量设置标签
                batchSetTags: async (noteIds, tags, replaceMode = false) => {
                    try {
                        if (noteIds.length === 0) {
                            return { success: false, error: tr('无效的参数') }
                        }

                        const result = await batchSetNoteTags({
                            noteIds,
                            tags,
                            replaceMode
                        })

                        if (result?.success) {
                            const { loadNotes } = get()
                            await loadNotes()
                            return { success: true, data: result.data }
                        }

                        return { success: false, error: result?.error || tr('批量设置标签失败') }
                    } catch (error) {
                        console.error('Failed to batch set tags:', error)
                        return { success: false, error: error.message }
                    }
                }
            }),
            {
                name: 'Flota-store'
            }
        ),
        {
            name: 'Flota-theme-settings',
            partialize: (state) => ({
                theme: state.theme,
                primaryColor: state.primaryColor,
                whiteboardStyle: state.whiteboardStyle,
                titleBarStyle: state.titleBarStyle,
                maskOpacity: state.maskOpacity,
                christmasMode: state.christmasMode,
                editorMode: state.editorMode,
                aiPanelMode: state.aiPanelMode,
                aiCommandCenterEnabled: state.aiCommandCenterEnabled,
                aiConversations: buildConversationIndexForPersist(state.aiConversations || []),
                aiActiveConvId: state.aiActiveConvId,
                aiNoteConversationMap: state.aiNoteConversationMap || {},
                toolbarOrder: state.toolbarOrder,
                floatingPanelItems: state.floatingPanelItems,
                contextMenuItems: state.contextMenuItems,
                backgroundPattern: state.backgroundPattern,
                patternOpacity: state.patternOpacity,
                wallpaperPath: state.wallpaperPath,
            })
        }
    )
)

export { useStore }
