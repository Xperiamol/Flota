import { tr } from '../../utils/tr.ts'
import { Fragment } from 'react'
import { Box, Tooltip } from '@mui/material'
import {
  Settings as SettingsIcon,
  Search as SearchIcon,
  CheckCircle as CheckIcon,
  EditNote as NoteIcon,
  Psychology as MemoryIcon,
  CalendarToday as CalendarIcon,
  Edit as EditIcon,
  Image as ImageIcon,
  MenuBook as ReadIcon,
} from '../common/AppIcons'
import FlotaAIIcon from '../common/FlotaAIIcon'
import { shimmerTextSx } from './thinking'
import { getRunningTool, groupCompletedTools } from '../../utils/aiCore/toolSummary.ts'

export const TOOL_ICON = {
  read_note: ReadIcon,
  read_skill: ReadIcon,
  get_settings: SettingsIcon,
  update_settings: SettingsIcon,
  search_notes: SearchIcon,
  web_search: SearchIcon,
  get_current_note: NoteIcon,
  read_current_note: ReadIcon,
  read_note_image: ImageIcon,
  search_in_current_note: SearchIcon,
  summarize_current_note_section: ReadIcon,
  create_note: NoteIcon,
  edit_note: EditIcon,
  edit_notes: EditIcon,
  read_whiteboard: ReadIcon,
  create_whiteboard: EditIcon,
  update_whiteboard: EditIcon,
  list_widgets: SearchIcon,
  get_widget: ReadIcon,
  create_widget: EditIcon,
  update_widget: EditIcon,
  create_widget_instance: EditIcon,
  add_widget_records: EditIcon,
  write_document: NoteIcon,
  save_document: NoteIcon,
  search_todos: CheckIcon,
  get_today_todos: CalendarIcon,
  create_todo: CheckIcon,
  create_todos: CheckIcon,
  search_memory: MemoryIcon,
  add_memory: MemoryIcon,
  update_memory: MemoryIcon,
  list_memories: MemoryIcon,
}

export const TOOL_LABELS = {
  read_note: { running: tr('读取笔记中'), done: tr('读取笔记') },
  read_skill: { running: tr('加载相关能力中'), done: tr('已加载相关能力') },
  get_settings: { running: tr('读取设置中'), done: tr('读取设置') },
  update_settings: { running: tr('准备修改设置'), done: tr('修改设置') },
  search_notes: { running: tr('搜索笔记中'), done: tr('搜索笔记') },
  web_search: { running: tr('联网搜索中'), done: tr('联网搜索') },
  get_current_note: { running: tr('读取当前笔记中'), done: tr('读取当前笔记') },
  read_current_note: { running: tr('阅读笔记段落中'), done: tr('阅读笔记段落') },
  read_note_image: { running: tr('正在阅读图片'), done: tr('已阅读图片') },
  search_in_current_note: { running: tr('在笔记中搜索中'), done: tr('笔记内搜索') },
  summarize_current_note_section: { running: tr('生成段落摘要中'), done: tr('段落摘要') },
  create_note: { running: tr('创建笔记中'), done: tr('创建笔记') },
  edit_note: { running: tr('编辑笔记中'), done: tr('编辑笔记') },
  edit_notes: { running: tr('批量编辑笔记中'), done: tr('批量编辑笔记') },
  list_widgets: { running: tr('查看组件中'), done: tr('查看组件') },
  get_widget: { running: tr('读取组件中'), done: tr('读取组件') },
  create_widget: { running: tr('准备生成组件'), done: tr('生成组件') },
  update_widget: { running: tr('准备修改组件'), done: tr('修改组件') },
  create_widget_instance: { running: tr('新建组件实例'), done: tr('新建组件实例') },
  add_widget_records: { running: tr('写入组件数据'), done: tr('写入组件数据') },
  write_document: { running: tr('写长文中'), done: tr('写长文') },
  save_document: { running: tr('保存长文'), done: tr('保存长文') },
  read_whiteboard: { running: tr('读取画布中'), done: tr('读取画布') },
  create_whiteboard: { running: tr('检查画布中'), done: tr('画布') },
  update_whiteboard: { running: tr('检查画布中'), done: tr('修改画布') },
  search_todos: { running: tr('搜索待办中'), done: tr('搜索待办') },
  get_today_todos: { running: tr('获取今日待办中'), done: tr('获取今日待办') },
  create_todo: { running: tr('创建待办中'), done: tr('创建待办') },
  create_todos: { running: tr('规划待办中'), done: tr('规划待办') },
  search_memory: { running: tr('搜索记忆中'), done: tr('搜索记忆') },
  add_memory: { running: tr('保存记忆中'), done: tr('保存记忆') },
  update_memory: { running: tr('更新记忆中'), done: tr('更新记忆') },
  list_memories: { running: tr('查看记忆库中'), done: tr('查看记忆库') },
}

interface ToolStatusLineProps {
  toolCalls?: any[]
  activeTool?: any
  streaming?: boolean
  compact?: boolean
}

/**
 * 工具调用单行状态：
 * - 进行中：显示当前正在跑的那一项（14px 图标 + 进行中文案 + 淡明暗流动）
 * - 全部完成后：收成一行 12px 次要色文字，同名合并，失败项用 error 色单独标出，悬停看 summary
 */
export function ToolStatusLine({ toolCalls, activeTool, streaming = false, compact = false }: ToolStatusLineProps) {
  const running = streaming ? getRunningTool(toolCalls, activeTool) : null
  const rowMinHeight = compact ? 22 : 24

  if (running) {
    const Icon = TOOL_ICON[running.name] || FlotaAIIcon
    const label = TOOL_LABELS[running.name]?.running || running.name
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: rowMinHeight }}>
        <Icon sx={{ fontSize: 14, color: 'text.secondary', flexShrink: 0 }} />
        <Box
          component="span"
          sx={(theme) => ({
            fontSize: 12,
            lineHeight: 1.5,
            ...shimmerTextSx(theme),
          })}
        >
          {label}
        </Box>
      </Box>
    )
  }

  const grouped = groupCompletedTools(toolCalls)
  if (grouped.length === 0) return null

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        columnGap: 0.5,
        rowGap: 0.25,
        minHeight: rowMinHeight,
        fontSize: 12,
        lineHeight: 1.5,
        color: 'text.secondary',
      }}
    >
      {grouped.map((item, index) => {
        const baseLabel = TOOL_LABELS[item.name]?.done || item.name
        const label = item.failed ? tr('{0}失败', baseLabel) : baseLabel
        const tip = item.summaries.join('\n')
        const textNode = (
          <Box
            component="span"
            sx={{
              fontSize: 12,
              lineHeight: 1.5,
              color: item.failed ? 'error.main' : 'text.secondary',
              cursor: tip ? 'default' : undefined,
            }}
          >
            {label}
          </Box>
        )
        return (
          <Fragment key={item.key}>
            {index > 0 && (
              <Box component="span" aria-hidden="true" sx={{ color: 'text.disabled', userSelect: 'none' }}>
                ·
              </Box>
            )}
            {tip ? (
              <Tooltip title={tip} arrow>
                {textNode}
              </Tooltip>
            ) : textNode}
          </Fragment>
        )
      })}
    </Box>
  )
}
