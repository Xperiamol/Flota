/** 数据库里的一行笔记。列表里不带正文时 content 缺省，见 store/noteContent */
export interface Note {
  id: number
  sync_id?: string
  title: string
  content?: string
  /** 逗号分隔；个别接口返回数组 */
  tags?: string | string[]
  category?: string
  note_type?: 'markdown' | 'whiteboard' | (string & {})
  is_pinned?: number | boolean
  is_favorite?: number | boolean
  is_deleted?: number | boolean
  /** SQLite 的 UTC 时间：YYYY-MM-DD HH:MM:SS */
  created_at?: string
  updated_at?: string
  deleted_at?: string | null
  [extra: string]: any
}

export interface Todo {
  id: number
  sync_id?: string
  content: string
  description?: string
  tags?: string | string[]
  is_completed?: number | boolean
  is_important?: number | boolean
  is_urgent?: number | boolean
  due_date?: string | null
  end_date?: string | null
  has_time?: number | boolean
  focus_time_seconds?: number
  repeat_type?: string
  repeat_days?: string
  repeat_interval?: number
  next_due_date?: string | null
  parent_todo_id?: number | null
  completions?: string
  created_at?: string
  updated_at?: string
  completed_at?: string | null
  [extra: string]: any
}

export interface Conversation {
  id: string
  title: string
  messages: any[]
  noteId?: string | null
  source?: string
  mode?: string | null
  createdAt?: number
  updatedAt?: number
  [extra: string]: any
}

/** 主进程接口的统一返回 */
export interface Result<T = any> {
  success: boolean
  data?: T
  error?: string
  [extra: string]: any
}
