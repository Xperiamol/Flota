import { tr } from '../../utils/tr.ts'
import React from 'react'
import NoteReferencePicker from './NoteReferencePicker'
import TodoReferencePicker from '../todos/TodoReferencePicker'
import { todoEmbedSelection } from '../../utils/todoReferences'
import InstancePicker from '../widgets/InstancePicker'
import {
  Box,
  IconButton,
  Tooltip,
  Button,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText
} from '@mui/material'
import {
  FormatBold as BoldIcon,
  FormatItalic as ItalicIcon,
  FormatStrikethrough as StrikethroughIcon,
  Code as CodeIcon,
  Link as LinkIcon,
  Functions as MathIcon,
  CalculateRounded as BlockMathIcon,
  FormatListBulleted as BulletListIcon,
  FormatListNumbered as NumberListIcon,
  CheckBox as TaskListIcon,
  AddTaskRounded as EmbedTodoIcon,
  FormatQuote as QuoteIcon,
  TableChart as TableIcon,
  Edit as EditIcon,
  Visibility as PreviewIcon,
  ViewColumn as SplitViewIcon,
  Highlight as HighlightIcon,
  Palette as ColorIcon,
  TipsAndUpdates as CalloutIcon,
  HorizontalRule as DividerIcon,
  FormatClear as ClearFormatIcon,
  ArrowDropDown as DropdownIcon,
  MoreHoriz as MoreIcon,
  AutoFixHigh as RewriteIcon,
  Summarize as SummarizeIcon,
  Translate as TranslateIcon,
  AutoAwesome as ContinueIcon,
  Chat as ChatIcon,
  DataArrayRounded as WikiLinkIcon,
  DataObject as CodeBlockIcon,
  Checklist as MeetingTodoIcon,
  Email as FollowupEmailIcon,
  SelectAll as BlockSelectIcon,
  Brush as WhiteboardIcon,
  WidgetsRounded as WidgetIcon
} from '../common/AppIcons'
import ImageUploadButton from './ImageUploadButton'
import AudioRecordButton from './AudioRecordButton'
import { useStore } from '../../store/useStore'
import { STANDARD_CALLOUT_TYPES } from '../../markdown/calloutConfig.ts'
import { requestLinkEditor } from './LinkEditorDialog'

interface ToolbarItem {
  group: string
  label: string
  type?: string
  icon?: React.ComponentType<any>
  inline?: [string, string, string]
  block?: string
  insert?: string
  aiAction?: { prompt?: string; isChat?: boolean }
}

// 所有可用工具栏项的定义（id → 渲染配置）
const ALL_TOOLBAR_ITEMS: Record<string, ToolbarItem> = {
  heading:    { group: 'paragraph', label: tr('标题'), type: 'heading' },
  bold:       { group: 'inline', label: tr('粗体'), icon: BoldIcon, inline: ['**', '**', tr('粗体文本')] },
  italic:     { group: 'inline', label: tr('斜体'), icon: ItalicIcon, inline: ['*', '*', tr('斜体文本')] },
  strike:     { group: 'inline', label: tr('删除线'), icon: StrikethroughIcon, inline: ['~~', '~~', tr('删除线文本')] },
  inlineCode: { group: 'inline', label: tr('行内代码'), icon: CodeIcon, inline: ['`', '`', tr('代码')] },
  highlight:  { group: 'inline', label: tr('高亮'), icon: HighlightIcon, inline: ['==', '==', tr('高亮文本')] },
  bulletList: { group: 'list', label: tr('无序列表'), icon: BulletListIcon, block: '- ' },
  orderedList:{ group: 'list', label: tr('有序列表'), icon: NumberListIcon, block: '1. ' },
  taskList:   { group: 'list', label: tr('任务列表'), icon: TaskListIcon, block: '- [ ] ' },
  quote:      { group: 'list', label: tr('引用'), icon: QuoteIcon, block: '> ' },
  blockSelect:{ group: 'list', label: tr('块多选'), icon: BlockSelectIcon, type: 'blockSelect' },
  link:       { group: 'insert', label: tr('链接'), icon: LinkIcon, inline: ['[', '](url)', tr('链接文本')] },
  inlineMath: { group: 'insert', label: tr('行内公式 $…$'), icon: MathIcon, inline: ['$', '$', 'E = mc^2'] },
  blockMath:  { group: 'insert', label: tr('独立公式 $$…$$'), icon: BlockMathIcon, inline: ['\n$$\n', '\n$$\n', '\\frac{a}{b}'] },
  table:      { group: 'insert', label: tr('表格'), icon: TableIcon, insert: tr('| 列1 | 列2 | 列3 |\n|-----|-----|-----|\n| 内容1 | 内容2 | 内容3 |\n') },
  codeBlock:  { group: 'insert', label: tr('代码块'), type: 'codeBlock' },
  divider:    { group: 'insert', label: tr('分割线'), icon: DividerIcon, insert: '\n---\n' },
  image:      { group: 'insert', label: tr('图片'), type: 'image' },
  audio:      { group: 'insert', label: tr('录音'), type: 'audio' },
  embedWhiteboard: { group: 'insert', label: tr('嵌入画布'), icon: WhiteboardIcon, type: 'embedWhiteboard' },
  embedTodo: { group: 'insert', label: tr('引用待办'), icon: EmbedTodoIcon, type: 'embedTodo' },
  embedWidget: { group: 'insert', label: tr('插入组件'), icon: WidgetIcon, type: 'embedWidget' },
  wikiLink:   { group: 'ext', label: tr('双链 [[…]]'), icon: WikiLinkIcon, type: 'wikiLink' },
  colorText:  { group: 'ext', label: tr('彩色文本'), icon: ColorIcon, type: 'colorMenu' },
  callout:    { group: 'ext', label: tr('提示框'), icon: CalloutIcon, type: 'calloutMenu' },
  clearFormat: { group: 'ext', label: tr('清除格式'), icon: ClearFormatIcon, type: 'clearFormat' },
  // AI 浮动面板动作
  aiRewrite:   { group: 'ai', label: tr('AI 改写'), icon: RewriteIcon, aiAction: { prompt: tr('请改写以下文本，保持原意但使其更流畅自然：\n\n') } },
  aiSummarize: { group: 'ai', label: tr('AI 摘要'), icon: SummarizeIcon, aiAction: { prompt: tr('请用简洁的语言总结以下文本的要点：\n\n') } },
  aiTranslate: { group: 'ai', label: tr('AI 翻译'), icon: TranslateIcon, aiAction: { prompt: tr('请将以下文本翻译为英文（如果原文是英文则翻译为中文）：\n\n') } },
  aiContinue:  { group: 'ai', label: tr('AI 续写'), icon: ContinueIcon, aiAction: { prompt: tr('请根据上下文自然地续写以下文本：\n\n') } },
  aiMeetingTodos: { group: 'ai', label: tr('提取会议待办'), icon: MeetingTodoIcon, aiAction: { prompt: tr('请从以下会议记录中提取所有待办事项，按责任人分类列出，格式为 Markdown 任务列表（- [ ] 事项 @责任人 截止日期）：\n\n') } },
  aiFollowupEmail: { group: 'ai', label: tr('会议跟进邮件'), icon: FollowupEmailIcon, aiAction: { prompt: tr('请根据以下会议记录生成一封专业的会议跟进邮件，包含会议要点、决议事项、待办跟进和下次会议安排：\n\n') } },
  aiChat:      { group: 'ai', label: tr('自由提问'), icon: ChatIcon, aiAction: { isChat: true } },
}

const DEFAULT_TOOLBAR_ORDER = [
  'heading', '|',
  'bold', 'italic', 'highlight', 'strike', 'inlineCode', '|',
  'bulletList', 'orderedList', 'taskList', 'quote', '|',
  'link', 'wikiLink', 'image', 'audio', 'embedWhiteboard', 'embedWidget', '|',
  'table', 'codeBlock', 'inlineMath', 'blockMath', 'divider', '|',
  'colorText', 'callout', 'clearFormat', 'blockSelect',
]

// 加密内容里不能用的项：会在别处落下明文文件或记录
const PUBLIC_ONLY_ITEMS = new Set(['image', 'audio', 'embedWhiteboard', 'embedTodo', 'embedWidget'])

const DEFAULT_FLOATING_ORDER = [
  'aiRewrite', 'aiSummarize', 'aiTranslate', 'aiContinue', 'aiMeetingTodos', 'aiFollowupEmail', 'aiChat',
]

/**
 * 执行 WYSIWYG 命令（根据 ALL_TOOLBAR_ITEMS 的 def 直接映射到 TipTap 操作）
 * 供 MarkdownToolbar / AIAssistPanel 共用，消除重复逻辑
 */
const COLOR_MAP = { red: '#ef4444', orange: '#f97316', yellow: '#eab308', green: '#22c55e', blue: '#3b82f6', purple: '#a855f7', pink: '#ec4899' }

// ── 统一的 WYSIWYG 命令映射（handleWYSIWYGInsert 和 execWYSIWYGCommand 共用） ──
const WYSIWYG_MAP = {
  '**':  (c) => c.toggleBold().run(),
  '*':   (c) => c.toggleItalic().run(),
  '~~':  (c) => c.toggleStrike().run(),
  '`':   (c) => c.toggleCode().run(),
  '==':  (c) => c.toggleHighlight().run(),
  '- ':  (c) => c.toggleBulletList().run(),
  '1. ': (c) => c.toggleOrderedList().run(),
  '> ':  (c) => c.toggleBlockquote().run(),
  '- [ ] ': (c) => c.toggleTaskList?.().run?.(),
}

function runWYSIWYG(editor, before, after, placeholder, getSelected) {
  const c = editor.chain().focus()
  const sel = getSelected?.()
  // 直接映射
  if (WYSIWYG_MAP[before] && (!after || after === before)) return WYSIWYG_MAP[before](c)
  // heading
  if (/^#{1,6}\s$/.test(before)) return c.toggleHeading({ level: before.trim().length }).run()
  // code block
  if (before.startsWith('```')) return c.toggleCodeBlock().run()
  if (before === '$' || before === '\n$$\n') {
    return c.insertContent({ type: before === '$' ? 'inlineMath' : 'blockMath', attrs: { latex: sel || placeholder || 'E = mc^2' } }).run()
  }
  // link
  if (before === '[' && after === '](url)') {
    requestLinkEditor(editor)
    return true
  }
  // table
  if (before.includes('|') && before.includes('---')) return c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
  // hr
  if (before.includes('---')) return c.setHorizontalRule().run()
  // callout — 插入 blockquote 并在首行写入 [!type] 标记
  if (before.startsWith('> [!')) {
    const type = before.match(/\[!([\w]+)\]/)?.[1] || 'note'
    const content = sel || placeholder || tr('内容')
    // 用 setBlockquote 而非 toggle，确保始终创建引用块
    return c.setBlockquote().insertContent(`[!${type}] ${content}`).run()
  }
  // container (legacy)
  if (before.startsWith(':::')) {
    return c.setBlockquote().insertContent(sel || placeholder || tr('内容')).run()
  }
  // color
  if (before.startsWith('@') && before.endsWith('{') && after === '}') {
    return c.setTextColor(COLOR_MAP[before.slice(1, -1)] || '#ef4444').run()
  }
  // wiki link
  if (before === '[[' && after === ']]') {
    return c.insertContent('[[' + (sel || placeholder || tr('笔记标题')) + ']]').run()
  }
  // image/audio
  if (/^!\[.*\]\(.*\)/.test(before)) {
    const m = before.match(/^!\[([^\]]*)\]\(([^)]+)\)/)
    return m ? c.setImage({ src: m[2], alt: m[1] }).run() : c.setImage({ src: '', alt: '' }).run()
  }
  // clear format
  if (before === '__clearFormat__') return c.unsetAllMarks().clearNodes().run()
  // fallback：插入字面字符（含 markdown 修饰符），用 insertContentAt 让 tiptap-markdown 按 markdown 解析
  return c.insertContentAt(editor.state.selection.from, before + (placeholder || tr('文本')) + after).run()
}

function execWYSIWYGCommand(editor, def) {
  if (!editor || !def) return
  const getSelected = () => {
    const { from, to } = editor.state.selection
    return editor.state.doc.textBetween(from, to)
  }
  if (def.type === 'clearFormat') return runWYSIWYG(editor, '__clearFormat__', '', '', getSelected)
  if (def.inline) return runWYSIWYG(editor, def.inline[0], def.inline[1], def.inline[2], getSelected)
  if (def.block) return runWYSIWYG(editor, def.block, '', '', getSelected)
  if (def.insert) return runWYSIWYG(editor, def.insert, '', '', getSelected)
  switch (def.type) {
    case 'heading': return runWYSIWYG(editor, '## ', '', '', getSelected)
    case 'codeBlock': return runWYSIWYG(editor, '```', '', '', getSelected)
    case 'wikiLink': return runWYSIWYG(editor, '[[', ']]', tr('笔记标题'), getSelected)
    case 'colorMenu': return editor.chain().focus().setTextColor('#ef4444').run()
    case 'calloutMenu': return runWYSIWYG(editor, '> [!note] ', '\n> ', tr('内容'), getSelected)
  }
}

interface MarkdownToolbarProps {
  onInsert: (before: string, after?: string, placeholder?: string) => any
  sourceNote?: any
  onBlockFormat?: (...args: any[]) => any
  disabled?: boolean
  viewMode?: string | null
  onViewModeChange?: ((mode: any) => void) | null
  editor?: any
  editorMode?: string
  blockSelectActive?: boolean
  onToggleBlockSelect?: () => any
  privateContent?: boolean
}

const MarkdownToolbar = ({
  onInsert,
  sourceNote,
  onBlockFormat,
  disabled = false,
  viewMode,
  onViewModeChange,
  editor = null,
  editorMode = 'markdown',
  blockSelectActive = false,
  onToggleBlockSelect,
  privateContent = false,
}: MarkdownToolbarProps) => {
  const [calloutAnchor, setCalloutAnchor] = React.useState(null)
  const [embedPickerOpen, setEmbedPickerOpen] = React.useState(false)
  const [todoPickerOpen, setTodoPickerOpen] = React.useState(false)
  const [widgetPickerOpen, setWidgetPickerOpen] = React.useState(false)
  // 插入组件实例：[组件 · 实例](app://widget/<实例 id>)
  const insertWidget = ({ widget, instance }) => {
    const title = `${widget.name} · ${instance.name}`.replace(/[[\]]/g, '')
    if (editorMode === 'wysiwyg' && editor) {
      if (!editor.chain().focus().insertContent([{ type: 'widgetEmbed', attrs: { reference: instance.id, title } }, { type: 'paragraph' }]).run()) throw new Error(tr('当前位置无法插入组件，请回到正文重试'))
    }
    else onInsert(`\n\n[${title}](app://widget/${encodeURIComponent(instance.id)})\n\n`, '', '')
  }

  const [colorAnchor, setColorAnchor] = React.useState(null)
  const [headingAnchor, setHeadingAnchor] = React.useState(null)
  const [taskAnchor, setTaskAnchor] = React.useState(null)
  const [todoPickerKind, setTodoPickerKind] = React.useState('single')
  // 引用待办 / 插入待办清单：所见即所得模式交给编辑器自己的选择器（插在光标处）
  const requestTodo = (kind = 'single') => {
    if (editorMode === 'wysiwyg' && editor) editor.commands.requestTodoReference(kind)
    else { setTodoPickerKind(kind); setTodoPickerOpen(true) }
  }

  // 订阅 WYSIWYG editor 状态变化（光标移动、选区变化），让 active 高亮即时刷新
  const [, forceTick] = React.useState(0)
  React.useEffect(() => {
    if (!editor || editorMode !== 'wysiwyg') return
    const handler = () => forceTick((v) => v + 1)
    editor.on('selectionUpdate', handler)
    editor.on('transaction', handler)
    editor.on('focus', handler)
    return () => {
      editor.off('selectionUpdate', handler)
      editor.off('transaction', handler)
      editor.off('focus', handler)
    }
  }, [editor, editorMode])

  // 当前光标处的标题级别（0 表示正文）
  const activeHeadingLevel = React.useMemo(() => {
    if (!editor || editorMode !== 'wysiwyg') return null
    for (let lv = 1; lv <= 6; lv++) if (editor.isActive('heading', { level: lv })) return lv
    return 0
  }, [editor, editorMode])

  const toolbarOrder = useStore((s) => s.toolbarOrder) || DEFAULT_TOOLBAR_ORDER

  // 自动追加新增的工具栏项（兼容旧保存配置）
  const effectiveOrder = React.useMemo(() => {
    const saved = toolbarOrder
    const missing = DEFAULT_TOOLBAR_ORDER.filter(id => id !== '|' && !saved.includes(id))
    const order = missing.length ? [...saved, '|', ...missing] : saved
    return privateContent ? order.filter(id => !PUBLIC_ONLY_ITEMS.has(id)) : order
  }, [toolbarOrder, privateContent])

  // ── 自适应宽度：测量容器宽度，溢出的项隐藏到“更多”菜单 ────────────────────────
  const containerRef = React.useRef(null)
  const [visibleCount, setVisibleCount] = React.useState(effectiveOrder.length)
  const [overflowAnchor, setOverflowAnchor] = React.useState(null)

  // 首次量完宽度之前不做过渡：否则打开笔记时会看到按钮先铺满、再一个个收进「更多」
  const [animateOverflow, setAnimateOverflow] = React.useState(false)
  React.useEffect(() => {
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setAnimateOverflow(true)) })
    return () => cancelAnimationFrame(frame)
  }, [])

  React.useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const VIEW_MODE_RESERVE = (viewMode && onViewModeChange) ? 130 : 0
    const MORE_BTN_RESERVE = 36
    const ITEM_W = 36
    const SEP_W = 9
    const PADDING = 0

    const compute = () => {
      const total = el.clientWidth - PADDING - VIEW_MODE_RESERVE
      let used = 0
      let i = 0
      for (; i < effectiveOrder.length; i++) {
        const id = effectiveOrder[i]
        const w = id === '|' ? SEP_W : id === 'taskList' ? 46 : ITEM_W
        const reserve = i < effectiveOrder.length - 1 ? MORE_BTN_RESERVE : 0
        if (used + w + reserve > total) break
        used += w
      }
      setOverflowAnchor(null)
      setVisibleCount((prev) => (prev === i ? prev : i))
    }

    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [effectiveOrder, viewMode, onViewModeChange])

  const overflowOrder = React.useMemo(
    () => effectiveOrder.slice(visibleCount).filter((id) => id !== '|'),
    [effectiveOrder, visibleCount]
  )

  const insertText = (before, after = '', placeholder = '') => {
    if (editorMode === 'wysiwyg' && editor) {
      handleWYSIWYGInsert(before, after, placeholder)
    } else {
      onInsert(before, after, placeholder)
    }
  }

  // 块级格式（标题/列表/引用）— 在 markdown 模式中用 onBlockFormat 实现智能切换
  const applyBlock = (prefix) => {
    if (editorMode === 'wysiwyg' && editor) {
      handleWYSIWYGInsert(prefix, '', '')
    } else if (onBlockFormat) {
      onBlockFormat(prefix)
    } else {
      onInsert(prefix, '', '')
    }
  }

  const handleWYSIWYGInsert = (before, after, placeholder) => {
    if (!editor) return
    const getSelected = () => {
      const { from, to } = editor.state.selection
      return editor.state.doc.textBetween(from, to)
    }
    runWYSIWYG(editor, before, after, placeholder, getSelected)
  }

  const calloutTypes = STANDARD_CALLOUT_TYPES
  const colors = [
    { name: 'red', label: tr('红色'), color: '#ef4444' }, { name: 'orange', label: tr('橙色'), color: '#f97316' },
    { name: 'yellow', label: tr('黄色'), color: '#eab308' }, { name: 'green', label: tr('绿色'), color: '#22c55e' },
    { name: 'blue', label: tr('蓝色'), color: '#3b82f6' }, { name: 'purple', label: tr('紫色'), color: '#a855f7' },
    { name: 'pink', label: tr('粉色'), color: '#ec4899' }
  ]

  const handleCalloutSelect = (item) => {
    insertText(`> [!${item.type}] `, '\n> ', tr('内容'))
    setCalloutAnchor(null)
  }
  const handleColorSelect = (colorName) => { insertText(`@${colorName}{`, '}', tr('文本')); setColorAnchor(null) }
  const toggleAnchor = (setAnchor) => (event) => {
    const anchor = event.currentTarget
    setAnchor((current) => (current ? null : anchor))
  }

  // Shared styles
  const btnSx = {
    width: 32, height: 32, borderRadius: '8px', color: 'text.secondary',
    overflow: 'hidden',
    '& .MuiTouchRipple-root': { inset: 0, borderRadius: 'inherit', overflow: 'hidden' },
    '& .MuiTouchRipple-child': { borderRadius: '8px !important' },
    transition: 'background-color 160ms ease, color 160ms ease',
    '&:hover': { bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)', color: 'text.primary' },
    '& .MuiSvgIcon-root': { fontSize: 18 },
  }
  const menuBtnSx = { ...btnSx, width: 'auto', px: 0.5, gap: 0 }
  const Sep = ({ id }) => <Box key={id} sx={{ width: '1px', height: 20, mx: 0.5, bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' }} />

  // 渲染单个工具栏项
  const renderItem = (id, index) => {
    if (id === '|') return <Sep key={`sep-${index}`} id={`sep-${index}`} />
    const def = ALL_TOOLBAR_ITEMS[id]
    if (!def) return null
    // AI 动作项不渲染到工具栏
    if (def.aiAction) return null

    // 工具栏 id → TipTap 节点/标记名（用于 active 状态高亮）
    const ACTIVE_NAME = {
      bold: 'bold', italic: 'italic', strike: 'strike', inlineCode: 'code', highlight: 'highlight',
      bulletList: 'bulletList', orderedList: 'orderedList', taskList: 'taskList', quote: 'blockquote',
      link: 'link',
    }
    const isActive = editorMode === 'wysiwyg' && editor && ACTIVE_NAME[id] ? editor.isActive(ACTIVE_NAME[id]) : false
    const activeSx = isActive ? {
      bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(96,165,250,0.18)' : 'rgba(59,130,246,0.12)',
      color: 'primary.main',
    } : {}

    // 内联格式（粗体、斜体、删除线等）
    if (def.inline) {
      const Icon = def.icon
      return (
        <Tooltip key={id} title={def.label} placement="bottom">
          <span><IconButton size="small" disabled={disabled} onClick={() => insertText(...def.inline)} sx={{ ...btnSx, ...activeSx }}><Icon /></IconButton></span>
        </Tooltip>
      )
    }

    // 任务：按钮直接切换任务列表；旁边的小箭头里是「引用已有待办」「插入待办清单」
    if (id === 'taskList') {
      return (
        <React.Fragment key={id}>
          <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>
            <Tooltip title={tr('任务列表')} placement="bottom">
              <span><IconButton size="small" aria-label={tr('任务列表')} disabled={disabled} onClick={() => applyBlock(def.block)} sx={{ ...btnSx, ...activeSx, width: 28, p: 0, borderTopRightRadius: 0, borderBottomRightRadius: 0 }}><TaskListIcon /></IconButton></span>
            </Tooltip>
            <Tooltip title={tr('更多任务选项')} placement="bottom">
              <span><IconButton size="small" aria-label={tr('更多任务选项')} aria-haspopup="menu" disabled={disabled} onClick={toggleAnchor(setTaskAnchor)} sx={{ ...btnSx, width: 16, p: 0, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }}><DropdownIcon sx={{ fontSize: '14px !important' }} /></IconButton></span>
            </Tooltip>
          </Box>
          <Menu anchorEl={taskAnchor} open={Boolean(taskAnchor)} onClose={() => setTaskAnchor(null)}>
            <MenuItem onClick={() => { setTaskAnchor(null); applyBlock(def.block) }}>
              <ListItemIcon><TaskListIcon fontSize="small" /></ListItemIcon>
              <ListItemText primary={tr('任务列表')} secondary={tr('勾选框，需要时再加入待办')} />
            </MenuItem>
            <MenuItem onClick={() => { setTaskAnchor(null); requestTodo('single') }}>
              <ListItemIcon><EmbedTodoIcon fontSize="small" /></ListItemIcon>
              <ListItemText primary={tr('引用待办…')} secondary={tr('插入已有的或新建一条，两边同步')} />
            </MenuItem>
            <MenuItem onClick={() => { setTaskAnchor(null); requestTodo('list') }}>
              <ListItemIcon><MeetingTodoIcon fontSize="small" /></ListItemIcon>
              <ListItemText primary={tr('待办清单…')} secondary={tr('按这篇笔记或标签动态列出')} />
            </MenuItem>
          </Menu>
        </React.Fragment>
      )
    }

    // 块级格式（列表、引用）
    if (def.block) {
      const Icon = def.icon
      return (
        <Tooltip key={id} title={def.label} placement="bottom">
          <span><IconButton size="small" disabled={disabled} onClick={() => applyBlock(def.block)} sx={{ ...btnSx, ...activeSx }}><Icon /></IconButton></span>
        </Tooltip>
      )
    }

    // 简单插入（表格、分割线）
    if (def.insert) {
      const Icon = def.icon
      return (
        <Tooltip key={id} title={def.label} placement="bottom">
          <span><IconButton size="small" disabled={disabled} onClick={() => insertText(def.insert, '', '')} sx={btnSx}><Icon /></IconButton></span>
        </Tooltip>
      )
    }

    // 特殊类型
    switch (def.type) {
      case 'heading':
        return (
          <React.Fragment key={id}>
            <Tooltip title={activeHeadingLevel ? tr('当前：标题 {0}', activeHeadingLevel) : tr('标题')} placement="bottom">
              <IconButton size="small" disabled={disabled} onClick={toggleAnchor(setHeadingAnchor)}
                sx={{ ...menuBtnSx, ...(activeHeadingLevel ? activeSx : {}) }}>
                <Box component="span" sx={{ fontSize: 13, fontWeight: 700, lineHeight: 1, fontFamily: 'inherit' }}>
                  {activeHeadingLevel ? `H${activeHeadingLevel}` : 'H'}
                </Box>
                <DropdownIcon sx={{ fontSize: '14px !important', ml: -0.3 }} />
              </IconButton>
            </Tooltip>
            <Menu anchorEl={headingAnchor} open={Boolean(headingAnchor)} onClose={() => setHeadingAnchor(null)}
              slotProps={{ paper: { sx: { borderRadius: '10px', minWidth: 120 } } }}>
              {[{ level: 1, label: tr('标题 1'), sx: { fontSize: '1.1rem', fontWeight: 700 } },
                { level: 2, label: tr('标题 2'), sx: { fontSize: '1rem', fontWeight: 600 } },
                { level: 3, label: tr('标题 3'), sx: { fontSize: '0.9rem', fontWeight: 600 } },
                { level: 0, label: tr('正文'), sx: { fontSize: '0.85rem', fontWeight: 400 } }
              ].map(h => (
                <MenuItem key={h.level} onClick={() => { applyBlock(h.level === 0 ? '' : '#'.repeat(h.level) + ' '); setHeadingAnchor(null) }}>
                  <ListItemText slotProps={{ primary: { sx: h.sx } }}>{h.label}</ListItemText>
                </MenuItem>
              ))}
            </Menu>
          </React.Fragment>
        )
      case 'codeBlock': {
        const cbActive = editorMode === 'wysiwyg' && editor?.isActive('codeBlock')
        return (
          <Tooltip key={id} title={tr('代码块')} placement="bottom">
            <span><IconButton size="small" disabled={disabled} onClick={() => insertText('```\n', '\n```', tr('代码块'))}
              sx={{ ...btnSx, ...(cbActive ? activeSx : {}) }}>
              <CodeBlockIcon />
            </IconButton></span>
          </Tooltip>
        )
      }
      case 'blockSelect':
        if (editorMode !== 'wysiwyg') return null
        return (
          <Tooltip key={id} title={blockSelectActive ? tr('退出块多选') : tr('块多选')} placement="bottom">
            <span><IconButton size="small" disabled={disabled || !editor} onClick={onToggleBlockSelect} sx={{ ...btnSx, ...(blockSelectActive ? activeSx : {}) }}>
              <BlockSelectIcon />
            </IconButton></span>
          </Tooltip>
        )
      case 'image':
        return <ImageUploadButton key={id} onImageInsert={(text, a, b) => insertText(text, a, b)} disabled={disabled} sx={btnSx} />
      case 'audio':
        return <AudioRecordButton
          key={id}
          onAudioInsert={(audioPath) => {
            if (editorMode === 'wysiwyg' && editor) {
              editor.chain().focus()
                .setImage({ src: audioPath, alt: tr('录音') })
                .createParagraphNear()
                .run()
            } else {
              onInsert(tr('![录音]({0})\n', audioPath), '', '')
            }
          }}
          onTranscription={(text) => {
            if (editorMode === 'wysiwyg' && editor) {
              editor.chain().focus().insertContent(text).run()
            } else {
              onInsert(text + '\n', '', '')
            }
          }}
          sx={btnSx}
        />
      case 'embedTodo':
        return <Tooltip key={id} title={tr('引用待办')} placement="bottom"><span><IconButton size="small" aria-label={tr('引用待办')} disabled={disabled} onClick={() => requestTodo('single')} sx={btnSx}><EmbedTodoIcon /></IconButton></span></Tooltip>
      case 'embedWidget':
        return (
          <Tooltip key={id} title={tr('插入组件')} placement="bottom">
            <span><IconButton size="small" aria-label={tr('插入组件')} disabled={disabled} onClick={() => setWidgetPickerOpen(true)} sx={btnSx}><WidgetIcon /></IconButton></span>
          </Tooltip>
        )
      case 'embedWhiteboard':
        return (
          <Tooltip key={id} title={tr('嵌入画布')} placement="bottom">
            <span><IconButton size="small" aria-label={tr('嵌入画布')} disabled={disabled} onClick={() => setEmbedPickerOpen(true)} sx={btnSx}><WhiteboardIcon /></IconButton></span>
          </Tooltip>
        )
      case 'wikiLink':
        return (
          <Tooltip key={id} title={tr('双链 [[笔记标题]]')} placement="bottom">
            <span><IconButton size="small" aria-label={tr('双链')} disabled={disabled} onClick={() => insertText('[[', ']]', tr('笔记标题'))} sx={btnSx}>
              <WikiLinkIcon />
            </IconButton></span>
          </Tooltip>
        )
      case 'colorMenu':
        return (
          <Tooltip key={id} title={tr('彩色文本')} placement="bottom">
            <span><IconButton size="small" disabled={disabled} onClick={toggleAnchor(setColorAnchor)} sx={menuBtnSx}>
              <ColorIcon /><DropdownIcon sx={{ fontSize: '14px !important', ml: -0.3 }} />
            </IconButton></span>
          </Tooltip>
        )
      case 'calloutMenu':
        return (
          <Tooltip key={id} title={tr('提示框')} placement="bottom">
            <span><IconButton size="small" disabled={disabled} onClick={toggleAnchor(setCalloutAnchor)} sx={menuBtnSx}>
              <CalloutIcon /><DropdownIcon sx={{ fontSize: '14px !important', ml: -0.3 }} />
            </IconButton></span>
          </Tooltip>
        )
      case 'clearFormat':
        return (
          <Tooltip key={id} title={tr('清除格式')} placement="bottom">
            <span><IconButton size="small" disabled={disabled} onClick={() => {
              if (editorMode === 'wysiwyg' && editor) {
                editor.chain().focus().unsetAllMarks().clearNodes().run()
              } else {
                // markdown 模式：移除选中文本的常见格式标记
                const textarea = document.querySelector<HTMLTextAreaElement>('.note-editor textarea')
                if (!textarea) return
                const start = textarea.selectionStart, end = textarea.selectionEnd
                if (start === end) return
                const sel = textarea.value.substring(start, end)
                const cleaned = sel.replace(/\*\*|\*|~~|`|==|\+\+/g, '').replace(/^#{1,6}\s/gm, '').replace(/^>\s?/gm, '').replace(/^[-*]\s/gm, '').replace(/^\d+\.\s/gm, '')
                textarea.focus(); textarea.setSelectionRange(start, end)
                document.execCommand('insertText', false, cleaned)
              }
            }} sx={btnSx}>
              <ClearFormatIcon />
            </IconButton></span>
          </Tooltip>
        )
      default:
        return null
    }
  }

  return (
    // 与标题栏同在正文面板里，用细线分层；不再单独做成一个带阴影的框
    <Box sx={{ px: 1, borderBottom: 1, borderColor: 'divider' }}>
    <Box
      ref={containerRef}
      sx={{ display: 'flex', alignItems: 'center', flexWrap: 'nowrap', minHeight: 40, overflow: 'hidden' }}
    >
      {effectiveOrder.map((id, index) => {
        const hidden = index >= visibleCount
        const visibleWidth = id === '|' ? 10 : id === 'taskList' ? 44 : 36
        return (
          <Box
            key={`toolbar-item-${id}-${index}`}
            sx={{
              maxWidth: hidden ? 0 : visibleWidth,
              mr: hidden ? 0 : 0.25,
              opacity: hidden ? 0 : 1,
              transform: hidden ? 'translateX(6px) scale(0.92)' : 'translateX(0) scale(1)',
              transformOrigin: 'right center',
              overflow: 'hidden',
              pointerEvents: hidden ? 'none' : 'auto',
              transition: animateOverflow ? 'max-width 160ms ease, margin-right 160ms ease, opacity 140ms ease, transform 160ms ease' : 'none'
            }}
          >
            {renderItem(id, index)}
          </Box>
        )
      })}
      <NoteReferencePicker open={embedPickerOpen} whiteboards onClose={() => setEmbedPickerOpen(false)} onSelect={note => {
        const reference = String(note.sync_id || note.id)
        if (editorMode === 'wysiwyg' && editor) {
          if (!editor.chain().focus().insertContent([{ type: 'whiteboardEmbed', attrs: { reference } }, { type: 'paragraph' }]).run()) throw new Error(tr('当前位置无法插入画布，请回到正文重试'))
        }
        else onInsert(tr('\n\n[关联画布](app://whiteboard/{0})\n\n', encodeURIComponent(reference)), '', '')
      }} />
      {todoPickerOpen && <TodoReferencePicker open initialKind={todoPickerKind} onClose={() => setTodoPickerOpen(false)} sourceNote={sourceNote} onSelect={todo => onInsert(`\n\n${todoEmbedSelection(todo).markdown}\n\n`, '', '')} />}
      <InstancePicker open={widgetPickerOpen} onSelectTodo={() => requestTodo('list')} onClose={() => setWidgetPickerOpen(false)} onSelect={insertWidget} />

      <Box
        sx={{
          maxWidth: overflowOrder.length > 0 ? 36 : 0,
          mr: overflowOrder.length > 0 ? 0.25 : 0,
          opacity: overflowOrder.length > 0 ? 1 : 0,
          transform: overflowOrder.length > 0 ? 'scale(1)' : 'scale(0.92)',
          overflow: 'hidden',
          pointerEvents: overflowOrder.length > 0 ? 'auto' : 'none',
          transition: 'max-width 160ms ease, margin-right 160ms ease, opacity 140ms ease, transform 160ms ease'
        }}
      >
        <Tooltip title={tr('更多')} placement="bottom">
          <IconButton
            size="small"
            onClick={(e) => setOverflowAnchor(e.currentTarget)}
            sx={btnSx}
          >
            <MoreIcon />
          </IconButton>
        </Tooltip>
      </Box>

      {/* ── 编辑/预览模式切换 ── */}
      {viewMode && onViewModeChange && (
        <>
          <Box sx={{ flex: 1 }} />
          <Box sx={{
            display: 'flex', alignItems: 'center', gap: '3px',
            bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
            borderRadius: '10px', p: '2.5px',
          }}>
            {[
              { value: 'edit', icon: <EditIcon sx={{ fontSize: 16 }} />, tip: tr('编辑模式') },
              { value: 'preview', icon: <PreviewIcon sx={{ fontSize: 16 }} />, tip: tr('预览模式') },
              { value: 'split', icon: <SplitViewIcon sx={{ fontSize: 16 }} />, tip: tr('分屏模式') },
            ].map(m => {
              const isActive = viewMode === m.value
              return (
                <Tooltip key={m.value} title={m.tip} placement="bottom">
                  <Button
                    disableElevation disableRipple size="small"
                    variant={isActive ? 'contained' : 'text'}
                    onClick={() => onViewModeChange(m.value)}
                    sx={{
                      minWidth: 0, p: 0.6, borderRadius: '8px',
                      transition: 'all 0.25s cubic-bezier(.4,0,.2,1)',
                      ...(isActive ? {
                        bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.13)' : 'primary.main',
                        color: (theme) => theme.palette.mode === 'dark' ? '#fff' : 'primary.contrastText',
                        boxShadow: (theme) => theme.palette.mode === 'dark' ? '0 1px 4px rgba(0,0,0,0.3)' : `0 2px 8px ${theme.palette.primary.main}33`,
                        '&:hover': { bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.18)' : 'primary.dark' },
                      } : {
                        color: 'text.secondary', bgcolor: 'transparent',
                        '&:hover': { bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)', color: 'text.primary' },
                      }),
                    }}
                  >
                    {m.icon}
                  </Button>
                </Tooltip>
              )
            })}
          </Box>
        </>
      )}

      {/* ── 弹出菜单 ── */}
      <Menu
        anchorEl={overflowAnchor}
        open={Boolean(overflowAnchor)}
        onClose={() => setOverflowAnchor(null)}
        slotProps={{ paper: { sx: { borderRadius: '10px' } } }}
      >
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.25, p: 0.5, maxWidth: 280 }}>
          {overflowOrder.map((id, idx) => (
            <Box key={id} onClick={() => setOverflowAnchor(null)} sx={{ display: 'inline-flex' }}>
              {renderItem(id, idx)}
            </Box>
          ))}
        </Box>
      </Menu>
      <Menu anchorEl={calloutAnchor} open={Boolean(calloutAnchor)} onClose={() => setCalloutAnchor(null)}
        slotProps={{ paper: { sx: { borderRadius: '10px' } } }}>
        {calloutTypes.map((c) => (
          <MenuItem key={c.type} onClick={() => handleCalloutSelect(c)}>
            <ListItemIcon sx={{ minWidth: 32 }}><span style={{ fontSize: '1.1rem' }}>{c.icon}</span></ListItemIcon>
            <ListItemText
              primary={c.label}
              secondary={`> [!${c.type}]`}
              slotProps={{ secondary: { sx: { fontFamily: 'monospace', fontSize: 11 } } }}
            />
            <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c.color, ml: 1, flexShrink: 0 }} />
          </MenuItem>
        ))}
      </Menu>
      <Menu anchorEl={colorAnchor} open={Boolean(colorAnchor)} onClose={() => setColorAnchor(null)}
        slotProps={{ paper: { sx: { borderRadius: '10px' } } }}>
        {colors.map((c) => (
          <MenuItem key={c.name} onClick={() => handleColorSelect(c.name)}>
            <ListItemIcon sx={{ minWidth: 32 }}>
              <Box sx={{ width: 18, height: 18, borderRadius: '50%', bgcolor: c.color, border: '2px solid', borderColor: 'background.paper' }} />
            </ListItemIcon>
            <ListItemText primary={c.label} />
          </MenuItem>
        ))}
      </Menu>
    </Box>
    </Box>
  )
}

export { ALL_TOOLBAR_ITEMS, DEFAULT_TOOLBAR_ORDER, DEFAULT_FLOATING_ORDER, execWYSIWYGCommand }
export default MarkdownToolbar
