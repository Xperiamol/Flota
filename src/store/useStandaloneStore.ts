import type { Note } from '../types/models'
import { tr } from '../utils/tr.ts'
import { create } from 'zustand'
import { normalizeTags } from '../utils/tagUtils'

/**
 * 独立窗口状态管理
 * 为独立窗口提供独立的状态管理，避免与主应用状态冲突
 */
export interface StandaloneState {
  windowType: any
  windowData: any
  selectedNoteId: any
  notes: Note[]
  todos: any[]
  editorMode: string
  themeMode: string
  theme: string
  primaryColor: string
  whiteboardStyle: string
  currentView: any
  minibarMode: boolean
  setWindowConfig: (type: any, data: any) => void
  setSelectedNoteId: (noteId: any) => void
  loadNote: (noteId: any) => Promise<any>
  updateNote: (noteId: any, updates: any) => Promise<any>
  autoSaveNote: (noteId: any, updates: any) => Promise<any>
  togglePinNote: (noteId: any) => Promise<any>
  applyIncomingNoteUpdate: (incoming: any) => Promise<any>
  setThemeMode: (mode: any) => void
  setTheme: (theme: any) => void
  setPrimaryColor: (color: any) => void
  setWhiteboardStyle: (style: any) => void
  setEditorMode: (mode: any) => void
  setMinibarMode: (mode: any) => void
  reset: () => void
}

export const useStandaloneStore = create<StandaloneState>()((set, get) => ({
  // 窗口类型和数据
  windowType: null,
  windowData: null,
  
  // 笔记相关状态
  selectedNoteId: null,
  notes: [],
  
  // Todo相关状态
  todos: [],
  
  // 编辑器模式
  editorMode: 'wysiwyg', // 'markdown' | 'wysiwyg'
  
  // 主题模式（与主窗口对齐：'light' | 'dark' | 'system'）
  // 这里同时维护 themeMode（已解析的实际值，供外壳使用）和 theme（原始偏好，供 WhiteboardEditor 等共享组件使用）
  themeMode: 'light',
  theme: 'system',
  primaryColor: '#1976d2',
  // 画布视觉风格：'neat' 规整 / 'sketchy' 手绘
  whiteboardStyle: 'neat',
  // 占位字段：与主 store 对齐，避免共享组件读到 undefined
  currentView: null,
  
  // minibar模式
  minibarMode: false,
  
  // 设置窗口类型和数据
  setWindowConfig: (type, data) => set({ 
    windowType: type, 
    windowData: data,
    selectedNoteId: type === 'note' ? data?.noteId : null
  }),
  
  // 设置选中的笔记ID
  setSelectedNoteId: (noteId) => set({ selectedNoteId: noteId }),
  
  // 加载笔记
  loadNote: async (noteId) => {
    try {
      if (!window.electronAPI) return null
      
      const response = await window.electronAPI.notes.getById(noteId)
      if (response.success && response.data) {
        const noteRaw = response.data
        const note = { ...noteRaw, tags: normalizeTags(noteRaw.tags) }
        set({
          notes: [note], // 独立窗口只需要当前笔记
          selectedNoteId: note.id // 使用返回的真实ID
        })
        return note
      }
      return null
    } catch (error) {
      console.error('加载笔记失败:', error)
      return null
    }
  },
  
  // 更新笔记
  updateNote: async (noteId, updates) => {
    try {
      if (!window.electronAPI) return { success: false, error: tr('API不可用') }
      
      const result = await window.electronAPI.notes.update(noteId, updates)
      if (result?.success && result.data) {
        const noteRaw = result.data
        const updatedNote = { ...noteRaw, tags: normalizeTags(noteRaw.tags) }
        set(state => ({
          notes: state.notes.map(note => 
            note.id === updatedNote.id ? updatedNote : note
          )
        }))
        return { success: true, data: updatedNote, ...(result.conflictCopy ? { conflictCopy: result.conflictCopy } : {}) }
      }
      
      return { success: false, error: result?.error || tr('保存未返回已持久化的笔记，请重试') }
    } catch (error) {
      console.error('更新笔记失败:', error)
      return { success: false, error: error.message }
    }
  },
  
  // 自动保存笔记
  autoSaveNote: async (noteId, updates) => {
    return get().updateNote(noteId, updates)
  },
  
  // 切换笔记置顶状态
  togglePinNote: async (noteId) => {
    try {
      if (!window.electronAPI) return false
      
      const response = await window.electronAPI.notes.togglePin(noteId)
      if (response?.success) {
        if (response.data) {
          const noteRaw = response.data
          const updatedNote = { ...noteRaw, tags: normalizeTags(noteRaw.tags) }
          set(state => ({
            notes: state.notes.map(note => 
              note.id === updatedNote.id ? updatedNote : note
            )
          }))
        } else {
          // 没有返回数据，直接翻转is_pinned
          set(state => ({
            notes: state.notes.map(note => 
              note.id === noteId ? { ...note, is_pinned: !note.is_pinned } : note
            )
          }))
        }
        return true
      }
      return false
    } catch (error) {
      console.error('切换笔记置顶状态失败:', error)
      return false
    }
  },
  
  // 外部IPC推送的笔记更新（用于与主窗口同步）
  applyIncomingNoteUpdate: async (incoming) => {
    try {
      if (!incoming || typeof incoming !== 'object') return
      const state = get()
      if (state.selectedNoteId !== incoming.id) return
      
      const merged = { ...incoming, tags: normalizeTags(incoming.tags) }
      set(state => ({
        notes: state.notes.map(n => n.id === merged.id ? merged : n)
      }))
    } catch (e) {
      console.error('应用外部笔记更新失败:', e)
    }
  },
  
  // 设置主题模式
  setThemeMode: (mode) => set({ themeMode: mode }),
  
  // 设置主题偏好（'light' | 'dark' | 'system'），与主 store 对齐
  setTheme: (theme) => set({ theme }),
  
  // 设置主题色
  setPrimaryColor: (color) => set({ primaryColor: color }),

  // 设置画布视觉风格
  setWhiteboardStyle: (style) => set({ whiteboardStyle: style === 'sketchy' ? 'sketchy' : 'neat' }),
  
  // 设置编辑器模式
  setEditorMode: (mode) => set({ editorMode: mode }),
  
  // 设置minibar模式
  setMinibarMode: (mode) => set({ minibarMode: mode }),
  
  // 重置状态
  reset: () => set({
    windowType: null,
    windowData: null,
    selectedNoteId: null,
    notes: [],
    todos: []
  })
}))

export default useStandaloneStore