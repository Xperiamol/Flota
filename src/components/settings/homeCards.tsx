import { tr } from '../../utils/tr.ts'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box, ButtonBase, Checkbox, InputBase, Popover, Tooltip, Typography, alpha } from '@mui/material'
import {
  AddTask, AutoStoriesRounded, BookmarkBorder, Close, CalendarMonth, CheckCircle, EditNote, EventRounded, Extension, Notes, PlayArrowRounded,
  MoreHorizRounded, PushPinRounded, TaskAlt, RefreshRounded, SellRounded, Tag, Today, TrendingUp, Warning
} from '../common/AppIcons'
import { createTodo, fetchOverdueTodos, fetchTodos, fetchTodosByDueDate, fetchTodosDueToday, toggleTodoComplete } from '../../api/todoAPI'
import { stripMarkdownToPreviewText } from '../../utils/markdownTextUtils'
import { getNoteDisplayTitle } from '../../utils/notePreviewCache'
import PanelIconButton from '../common/PanelIconButton'
import AppContextMenu from '../common/AppContextMenu'
import WaveOrb from '../common/WaveOrb'
import { useStore } from '../../store/useStore'
import { detectTaskHint } from '../../utils/taskHint.ts'
import { extractFollowUps, followUpToTodo } from '../../utils/followUps.ts'
import { lastTopWords, scheduleTopWords } from '../../utils/topWords.ts'
import { notifyError } from '../../utils/notify'
import { formatRelativeNoteTime, parseNoteDate } from '../../utils/noteDateUtils'
import { dateLocale } from '../../utils/dateLocale'
import { pluginDisplayName } from '../plugins/pluginUtils'
import type { ElementType, ReactNode } from 'react'

// ---------- 卡片外壳：细边框、无投影；标题是小号灰字，数字才是主角 ----------

export const homeCardSx = (clickable?: any) => (theme) => ({
  height: '100%',
  boxSizing: 'border-box',
  p: '16px 18px 16px',
  borderRadius: 1.5,
  // 放在白色主面板里：用略深的分组底色，不加边框
  bgcolor: theme.custom?.surface?.inset,
  transition: 'background-color 150ms ease',
  // 右上角「…」：平时隐藏，悬停卡片（或菜单打开）时出现；有数字的卡片在悬停时用「…」顶替数字的位置
  '&:hover .home-card-more, & .home-card-more.is-open': { opacity: 1, pointerEvents: 'auto', width: 28, marginLeft: 0 },
  '&:hover .home-card-meta.has-more, & .home-card-meta.has-more.is-open': { opacity: 0 },
  ...(clickable ? {
    cursor: 'pointer',
    '&:hover': { bgcolor: theme.custom?.surface?.insetHover },
  } : {}),
})

/**
 * 首页卡片右上角「…」菜单的内容（如「固定到桌面」「从首页移除」）。由首页为每张内置卡片提供；
 * 没有提供时（桌面窗口里的卡片、组件卡片自带菜单）不显示「…」。
 */
export const HomeCardMenuContext = createContext(null)

interface HomeCardMoreButtonProps {
  items?: any
  overlay?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}

function HomeCardMoreButton({ items, overlay, open, onOpenChange }: HomeCardMoreButtonProps) {
  const [anchor, setAnchor] = useState(null)
  const setMenu = (value) => { setAnchor(value); onOpenChange?.(Boolean(value)) }
  return (
    // 菜单渲染在 Portal 里，但 React 事件仍会冒泡到卡片：在这里拦住，点菜单项不会触发卡片本身的跳转
    <Box
      component="span"
      className={`home-card-more${open ? ' is-open' : ''}`}
      onClick={(event) => event.stopPropagation()}
      sx={{
        display: 'inline-flex', justifyContent: 'flex-end', opacity: 0, pointerEvents: 'none',
        transition: 'opacity 140ms ease, width 140ms ease',
        // 顶替数字：叠在数字的位置上，靠右对齐；没有数字：在最右侧从 0 宽展开，不占平时的位置
        ...(overlay
          ? { position: 'absolute', right: -4, top: '50%', transform: 'translateY(-50%)', width: 28 }
          : { width: 0, overflow: 'hidden', flexShrink: 0, ml: '-7px', transition: 'opacity 140ms ease, width 140ms ease, margin-left 140ms ease' }),
      }}
    >
      <PanelIconButton title={tr('更多')} size="sm" onClick={(event) => setMenu({ el: event.currentTarget })}>
        <MoreHorizRounded />
      </PanelIconButton>
      <AppContextMenu anchor={anchor} onClose={() => setMenu(null)} items={items} />
    </Box>
  )
}

interface HomeCardHeaderProps {
  icon: ElementType
  title: ReactNode
  meta?: ReactNode
  action?: ReactNode
}

export function HomeCardHeader({ icon: Icon, title, meta, action }: HomeCardHeaderProps) {
  const menu = useContext(HomeCardMenuContext)
  const [menuOpen, setMenuOpen] = useState(false)
  const hasMenu = menu?.items?.length > 0
  // 有数字且数字在最右侧时，「…」悬停时顶替数字；否则在最右侧展开
  const overlay = hasMenu && meta != null && !action
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.875, minHeight: 24, mb: 1.5 }}>
      {Icon && <Icon sx={{ fontSize: 15, color: 'text.secondary' }} />}
      <Typography sx={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: 'text.secondary', letterSpacing: '0.01em' }} noWrap>
        {title}
      </Typography>
      {meta != null && (
        <Box sx={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
          <Typography
            className={`home-card-meta${overlay ? ' has-more' : ''}${menuOpen ? ' is-open' : ''}`}
            sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', transition: 'opacity 140ms ease' }}
          >
            {meta}
          </Typography>
          {overlay && <HomeCardMoreButton items={menu.items} overlay open={menuOpen} onOpenChange={setMenuOpen} />}
        </Box>
      )}
      {action}
      {hasMenu && !overlay && <HomeCardMoreButton items={menu.items} open={menuOpen} onOpenChange={setMenuOpen} />}
    </Box>
  )
}

interface HomeCardProps extends HomeCardHeaderProps {
  onOpen?: () => void
  children?: ReactNode
  sx?: any
}

export function HomeCard({ icon, title, meta, action, onOpen, children, sx }: HomeCardProps) {
  return (
    <Box onClick={onOpen} sx={[homeCardSx(Boolean(onOpen)), ...(Array.isArray(sx) ? sx : [sx])]}>
      <HomeCardHeader icon={icon} title={title} meta={meta} action={action} />
      {children}
    </Box>
  )
}

const BigNumber = ({ value, unit, color = 'text.primary' }) => (
  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75 }}>
    <Typography component="span" sx={{ fontSize: 30, fontWeight: 600, lineHeight: 1.15, letterSpacing: '-0.02em', color, fontVariantNumeric: 'tabular-nums' }}>
      {value}
    </Typography>
    {unit && <Typography component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>{unit}</Typography>}
  </Box>
)

const StatRow = ({ label, value, color = 'text.primary' }) => (
  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', py: 0.5, fontSize: 13 }}>
    <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{label}</Typography>
    <Typography sx={{ fontSize: 13, color, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
  </Box>
)

const Rows = ({ children }) => (
  <Box sx={(theme) => ({ mt: 1.5, pt: 1, borderTop: `1px solid ${theme.palette.divider}` })}>{children}</Box>
)


const stop = (event) => event.stopPropagation()

const localDateKey = (date = new Date()) => (
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
)

/** 秒数 → 「1 小时 25 分」 */
const formatDuration = (seconds = 0) => {
  const minutes = Math.round((Number(seconds) || 0) / 60)
  if (minutes < 60) return tr('{0} 分钟', minutes)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? tr('{0} 小时 {1} 分', hours, rest) : tr('{0} 小时', hours)
}

/** 进入待办的专注模式；传入待办时直接开始计时 */
export const startFocus = (todo: any) => {
  const state = useStore.getState()
  state.setTodoNavigationRequest({ viewMode: 'focus', filterBy: 'all', todoId: todo?.id || null, autoStart: Boolean(todo) })
  state.setCurrentView('todo')
}

// ---------- 待办 ----------

interface TodoRateCardProps {
  stats: any
  onOpen?: () => void
}

/** 待办完成率：水波球显示今天的完成度（与设置里「本地使用量」同一个组件），右侧是具体数字 */
export function TodoRateCard({ stats, onOpen }: TodoRateCardProps) {
  const rate = Number.isFinite(stats.todayCompletionRate) ? stats.todayCompletionRate : null
  const workload = stats.todayWorkload || 0
  const done = stats.todayCompleted || 0
  const caption = workload === 0 ? tr('今天还没有待办') : done >= workload ? tr('今天的都完成了') : tr('还差 {0} 项', workload - done)
  return (
    <HomeCard icon={CheckCircle} title={tr('待办完成率')} onOpen={onOpen}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <WaveOrb percent={rate} size={96} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{tr('今天')}</Typography>
          <Typography sx={{ fontSize: 22, fontWeight: 650, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>
            {done}<Box component="span" sx={{ fontSize: 15, color: 'text.secondary', fontWeight: 500 }}> / {workload}</Box>
          </Typography>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.25 }}>{caption}</Typography>
        </Box>
      </Box>
      <Rows>
        <StatRow label={tr('按时完成率')} value={stats.completedWithDueDate > 0 ? `${stats.onTimeRate || 0}%` : '—'} />
        <StatRow label={tr('待完成')} value={stats.pending || 0} />
      </Rows>
    </HomeCard>
  )
}

interface OverdueCardProps {
  stats: any
  onOpen?: () => void
}

export function OverdueCard({ stats, onOpen }: OverdueCardProps) {
  const overdue = stats.overdue || 0
  return (
    <HomeCard icon={Warning} title={tr('逾期待办')} onOpen={onOpen}>
      <BigNumber value={overdue} unit={overdue > 0 ? tr('项需要处理') : tr('没有逾期')} color={overdue > 0 ? 'error.main' : 'text.primary'} />
    </HomeCard>
  )
}

// 定时待办显示时间，逾期的显示日期，全天的不显示
const dueLabel = (todo, overdue) => {
  if (!todo.due_date) return ''
  const value = String(todo.due_date)
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return overdue ? `${Number(value.slice(5, 7))}/${Number(value.slice(8, 10))}` : ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  if (overdue && localDateKey(date) !== localDateKey()) return `${date.getMonth() + 1}/${date.getDate()}`
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const MAX_TODOS = 6

interface TodayTodosCardProps {
  onOpen?: () => void
  onChanged?: () => void
  refreshKey?: number
}

/** 今日待办：逾期 + 今天到期，可直接勾选完成、开始专注、添加今天的待办 */
export function TodayTodosCard({ onOpen, onChanged, refreshKey = 0 }: TodayTodosCardProps) {
  const [items, setItems] = useState(null)
  const [done, setDone] = useState([])
  const [draft, setDraft] = useState('')

  const load = useCallback(async () => {
    try {
      const [overdue, today] = await Promise.all([fetchOverdueTodos(), fetchTodosDueToday()])
      const overdueIds = new Set((overdue || []).map((todo) => todo.id))
      setItems([
        ...(overdue || []).map((todo) => ({ ...todo, overdue: true })),
        ...(today || []).filter((todo) => !overdueIds.has(todo.id)),
      ])
    } catch (error) {
      console.error('[首页] 加载今日待办失败', error)
      setItems([])
    }
  }, [])

  // refreshKey：桌面卡片在别处改了待办时递增，原地重新拉取（不重建组件，不丢输入框里的内容）
  useEffect(() => { load() }, [load, refreshKey])

  const complete = async (todo) => {
    setDone((list) => [...list, todo.id])
    try {
      await toggleTodoComplete(todo.id)
    } catch (error) {
      notifyError(error.message || tr('操作失败'))
    }
    // 留一下划线的完成效果再移出列表
    setTimeout(() => {
      setDone((list) => list.filter((id) => id !== todo.id))
      load()
      onChanged?.()
    }, 600)
  }

  const add = async () => {
    const content = draft.trim()
    if (!content) return
    setDraft('')
    try {
      await createTodo({ content, due_date: localDateKey() })
      load()
      onChanged?.()
    } catch (error) {
      notifyError(error.message || tr('添加失败'))
    }
  }

  // 今天的排在前面，逾期的单独一组放在下面：卡片和首页副标题（「今天没有待办，1 项已逾期」）说的是同一件事
  const todayItems = (items || []).filter((todo) => !todo.overdue)
  const overdueItems = (items || []).filter((todo) => todo.overdue)
  const visibleToday = todayItems.slice(0, MAX_TODOS)
  const visibleOverdue = overdueItems.slice(0, Math.max(0, MAX_TODOS - visibleToday.length))
  const total = items?.length || 0
  const more = total - visibleToday.length - visibleOverdue.length

  const renderRow = (todo) => {
    const checked = done.includes(todo.id)
    const due = dueLabel(todo, todo.overdue)
    return (
      <Box key={todo.id} onClick={stop}
        sx={{ display: 'flex', alignItems: 'center', minHeight: 34, borderRadius: 1, pr: 1, position: 'relative', '&:hover': { bgcolor: 'action.hover' }, '&:hover .focus-button, & .focus-button:focus-visible': { opacity: 1 }, '&:hover .due-label, &:has(.focus-button:focus-visible) .due-label': { opacity: 0 } }}>
        <Checkbox size="small" checked={checked} disabled={checked} onChange={() => complete(todo)}
          inputProps={{ 'aria-label': tr('完成「{0}」', todo.content) }} sx={{ p: 0.75 }} />
        <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 14, color: checked ? 'text.disabled' : 'text.primary', textDecoration: checked ? 'line-through' : 'none' }}>
          {todo.content}
        </Typography>
        {/* 日期与卡片右边对齐；悬停时「开始专注」顶替它 */}
        {due && <Typography className="due-label" sx={{ fontSize: 12, ml: 1, transition: 'opacity 140ms ease', color: todo.overdue ? 'error.main' : 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{due}</Typography>}
        <PanelIconButton title={tr('开始专注')} size="sm" className="focus-button" aria-label={tr('专注「{0}」', todo.content)} onClick={() => startFocus(todo)}
          sx={{ position: 'absolute', right: 4, opacity: 0 }}>
          <PlayArrowRounded />
        </PanelIconButton>
      </Box>
    )
  }

  return (
    <HomeCard icon={Today} title={tr('今日待办')} meta={total || null} onOpen={onOpen}>
      {items && !todayItems.length && <Typography sx={{ fontSize: 14, color: 'text.secondary', pb: 1 }}>{tr('今天没有待办')}</Typography>}
      <Box sx={{ mx: -1 }}>
        {visibleToday.map(renderRow)}
        {visibleOverdue.length > 0 && (
          <Typography sx={{ px: 1, pt: visibleToday.length ? 1 : 0, pb: 0.25, fontSize: 12, fontWeight: 600, color: 'error.main' }}>{tr('已逾期 {0}', overdueItems.length)}</Typography>
        )}
        {visibleOverdue.map(renderRow)}
      </Box>
      {more > 0 && (
        <ButtonBase onClick={(event) => { stop(event); onOpen() }} sx={{ mt: 0.5, fontSize: 13, color: 'text.secondary', borderRadius: 1, '&:hover': { color: 'text.primary' } }}>{tr('还有 {0} 项', more)}</ButtonBase>
      )}
      <Box onClick={stop} sx={(theme) => ({ mt: 1, pt: 1, borderTop: `1px solid ${theme.palette.divider}` })}>
        <InputBase data-draft fullWidth value={draft} placeholder={tr('＋ 添加今天的待办')} onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) add() }}
          inputProps={{ 'aria-label': tr('添加今天的待办') }} sx={{ fontSize: 14, py: 0.25 }} />
      </Box>
    </HomeCard>
  )
}

interface FocusCardProps {
  stats: any
  onOpen?: () => void
}

export function FocusCard({ stats, onOpen }: FocusCardProps) {
  const begin = async (event) => {
    stop(event)
    // 优先专注逾期或今天的第一项待办
    try {
      const [overdue, today] = await Promise.all([fetchOverdueTodos(), fetchTodosDueToday()])
      startFocus([...(overdue || []), ...(today || [])][0] || null)
    } catch {
      startFocus(null)
    }
  }
  return (
    <HomeCard icon={TrendingUp} title={tr('专注时长')} onOpen={onOpen}
      action={(
        <ButtonBase onClick={begin} sx={(theme) => ({ height: 26, px: 1.25, borderRadius: 1, fontSize: 12.5, fontWeight: 600, color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.1), '&:hover': { bgcolor: alpha(theme.palette.primary.main, 0.16) } })}>
          <PlayArrowRounded sx={{ fontSize: 16, mr: 0.25 }} />{tr('开始专注')}</ButtonBase>
      )}>
      <BigNumber value={formatDuration(stats.todayFocusTime)} unit={tr('今天')} />
      <Rows>
        <StatRow label={tr('本周')} value={formatDuration(stats.weekFocusTime)} />
        <StatRow label={tr('本月')} value={formatDuration(stats.monthFocusTime)} />
        <StatRow label={tr('累计')} value={formatDuration(stats.totalFocusTime)} />
      </Rows>
    </HomeCard>
  )
}

// ---------- 笔记 ----------

const openNote = (note) => {
  const state = useStore.getState()
  state.setCurrentView('notes')
  state.setSelectedNoteId(note.id)
}

interface NoteLinkProps {
  note: any
  meta?: ReactNode
}

const NoteLink = ({ note, meta }: NoteLinkProps) => (
  <ButtonBase onClick={(event) => { stop(event); openNote(note) }}
    sx={{ width: '100%', justifyContent: 'flex-start', gap: 1, py: 0.75, px: 1, borderRadius: 1, textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}>
    <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 14 }}>{getNoteDisplayTitle(note)}</Typography>
    {meta && <Typography sx={{ flexShrink: 0, fontSize: 12, color: 'text.secondary' }}>{meta}</Typography>}
  </ButtonBase>
)

interface RecentNotesCardProps {
  onOpen?: () => void
}

/** 最近笔记：最近编辑的几篇，点击直接打开 */
export function RecentNotesCard({ onOpen }: RecentNotesCardProps) {
  const notes = useStore((state) => state.notes)
  const recent = useMemo(() => notes
    .filter((note) => !note.is_deleted)
    .sort((a, b) => (parseNoteDate(b.updated_at)?.getTime() || 0) - (parseNoteDate(a.updated_at)?.getTime() || 0))
    .slice(0, 5), [notes])
  return (
    <HomeCard icon={Notes} title={tr('最近笔记')} onOpen={onOpen}>
      {!recent.length && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('还没有笔记')}</Typography>}
      <Box sx={{ mx: -1 }}>
        {recent.map((note) => (
          <NoteLink key={note.id} note={note} meta={formatRelativeNoteTime(note.updated_at || note.created_at, { locale: dateLocale })} />
        ))}
      </Box>
    </HomeCard>
  )
}

interface NotesOverviewCardProps {
  noteStats: any
  onOpen?: () => void
}

export function NotesOverviewCard({ noteStats, onOpen }: NotesOverviewCardProps) {
  return (
    <HomeCard icon={Notes} title={tr('笔记概览')} onOpen={onOpen}>
      <BigNumber value={noteStats.active} unit={tr('篇笔记')} />
      <Rows>
        <StatRow label={tr('置顶')} value={noteStats.pinned} />
        <StatRow label={tr('回收站')} value={noteStats.deleted} />
      </Rows>
    </HomeCard>
  )
}

const WEEKDAYS = [tr('日'), tr('一'), tr('二'), tr('三'), tr('四'), tr('五'), tr('六')]

const HEAT_CELL = 14
const HEAT_GAP = 3

interface HeatmapCardProps {
  days: any
  notes?: any
  onOpen?: () => void
}

/** 热力图：列 = 周、行 = 星期，格子大小固定，卡片多宽就显示多少周；点某一天看当天编辑过的笔记 */
export function HeatmapCard({ days, notes, onOpen }: HeatmapCardProps) {
  const [picked, setPicked] = useState(null) // { el, day }
  const [width, setWidth] = useState(0)
  const gridRef = useRef(null)
  useLayoutEffect(() => {
    const element = gridRef.current
    if (!element) return undefined
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])

  // 能放下的周数（最少 8 周），最后一列是本周
  const weekCount = Math.min(Math.floor(days.length / 7), Math.max(8, Math.floor((width + HEAT_GAP) / (HEAT_CELL + HEAT_GAP)) || 13))
  const todayIndex = days.length - 1
  const todayWeekday = days.length ? new Date(`${days[todayIndex].date}T00:00:00`).getDay() : 6
  const shown = days.slice(Math.max(0, days.length - ((weekCount - 1) * 7 + todayWeekday + 1)))
  const lead = shown.length ? new Date(`${shown[0].date}T00:00:00`).getDay() : 0
  const cells = [...Array(lead).fill(null), ...shown]
  const max = Math.max(1, ...shown.map((day) => day.count))
  const total = shown.reduce((sum, day) => sum + day.count, 0)
  const weeks = Math.ceil(cells.length / 7)

  const notesOfDay = useMemo(() => {
    if (!picked) return []
    return notes.filter((note) => !note.is_deleted && [note.created_at, note.updated_at]
      .some((value) => { const date = parseNoteDate(value); return date && localDateKey(date) === picked.day.date }))
  }, [picked, notes])

  return (
    <HomeCard icon={CalendarMonth} title={tr('笔记热力图')} meta={tr('近 {0} 周 {1} 次编辑', weeks, total)} onOpen={onOpen}>
      <Box ref={gridRef} onClick={stop}
        sx={{ display: 'grid', gridTemplateColumns: `repeat(${weeks}, ${HEAT_CELL}px)`, gridTemplateRows: `repeat(7, ${HEAT_CELL}px)`, gridAutoFlow: 'column', gap: `${HEAT_GAP}px`, justifyContent: 'space-between' }}>
        {cells.map((day, index) => (day ? (
          <Tooltip key={day.date} title={tr('{0} · {1} 次编辑', day.date, day.count)} placement="top" disableInteractive>
            <Box component="button" aria-label={tr('{0}，{1} 次编辑', day.date, day.count)} onClick={(event) => setPicked({ el: event.currentTarget, day })}
              sx={(theme) => ({
                width: HEAT_CELL, height: HEAT_CELL, p: 0, border: 0, borderRadius: '3px', cursor: 'pointer',
                bgcolor: day.count === 0
                  ? alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.08 : 0.06)
                  : alpha(theme.palette.primary.main, 0.25 + 0.75 * (day.count / max)),
                outline: index === cells.length - 1 ? `1.5px solid ${alpha(theme.palette.text.primary, 0.45)}` : 'none',
                outlineOffset: 1,
                '&:hover': { filter: 'brightness(1.15)' },
              })} />
          </Tooltip>
        ) : <Box key={`pad-${index}`} />))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
        <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{shown[0] ? `${Number(shown[0].date.slice(5, 7))}/${Number(shown[0].date.slice(8))}` : ''}</Typography>
        <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{tr('今天')}</Typography>
      </Box>
      <Popover open={Boolean(picked)} anchorEl={picked?.el} onClose={() => setPicked(null)} onClick={stop}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} transformOrigin={{ vertical: 'top', horizontal: 'center' }}
        slotProps={{ paper: { sx: { width: 280, p: 1, borderRadius: 1.5 } } }}>
        {picked && (
          <>
            <Typography sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary', px: 1, pt: 0.5, pb: 0.75 }}>{tr('{0} 月 {1} 日 周{2} · {3} 次编辑', Number(picked.day.date.slice(5, 7)), Number(picked.day.date.slice(8)), WEEKDAYS[new Date(`${picked.day.date}T00:00:00`).getDay()], picked.day.count)}</Typography>
            {notesOfDay.map((note) => <NoteLink key={note.id} note={note} />)}
            {!notesOfDay.length && <Typography sx={{ fontSize: 13, color: 'text.secondary', px: 1, pb: 0.75 }}>{tr('这天编辑过的笔记已删除，或之后又被修改过')}</Typography>}
          </>
        )}
      </Popover>
    </HomeCard>
  )
}

interface TopWordsCardProps {
  onOpen?: () => void
}

/** 高频词：点一个词搜索相关笔记 */
export function TopWordsCard({ onOpen }: TopWordsCardProps) {
  const notes = useStore((state) => state.notes)
  const [words, setWords] = useState(lastTopWords)
  useEffect(() => scheduleTopWords(notes, setWords), [notes])
  const search = (event, word) => {
    stop(event)
    useStore.getState().openNoteSearch(word)
  }
  return (
    <HomeCard icon={Tag} title={tr('高频词')} onOpen={onOpen}>
      {!words.length && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('笔记还不够多')}</Typography>}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
        {words.slice(0, 12).map((item, index) => (
          <ButtonBase key={item.word} onClick={(event) => search(event, item.word)}
            sx={{ fontSize: index < 3 ? 15 : 14, fontWeight: index < 3 ? 600 : 400, color: 'text.primary', borderRadius: '6px', px: 0.25, '&:hover': { color: 'primary.main' } }}>
            {item.word}
            <Box component="span" sx={{ ml: 0.5, fontSize: 11.5, color: 'text.secondary', fontWeight: 400, fontVariantNumeric: 'tabular-nums' }}>{item.count}</Box>
          </ButtonBase>
        ))}
      </Box>
    </HomeCard>
  )
}

interface PluginsCardProps {
  plugins?: any[]
  onOpen?: () => void
}

export function PluginsCard({ plugins, onOpen }: PluginsCardProps) {
  return (
    <HomeCard icon={Extension} title={tr('插件')} meta={plugins.length || null} onOpen={onOpen}>
      {!plugins.length && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('还没有安装插件')}</Typography>}
      {plugins.slice(0, 5).map((plugin) => (
        <Box key={plugin.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
          <Box sx={{ width: 6, height: 6, borderRadius: 99, flexShrink: 0, bgcolor: plugin.enabled === false ? 'text.disabled' : 'success.main' }} />
          <Typography noWrap sx={{ fontSize: 14, flex: 1, minWidth: 0 }}>{pluginDisplayName(plugin)}</Typography>
        </Box>
      ))}
      {plugins.length > 5 && <Typography sx={{ fontSize: 13, color: 'text.secondary', pt: 0.5 }}>{tr('还有 {0} 个', plugins.length - 5)}</Typography>}
    </HomeCard>
  )
}

// ---------- 新增卡片 ----------

/** 快速记录：写一句话直接存成笔记，不用离开首页；Ctrl/⌘ + Enter 保存 */
export function QuickNoteCard() {
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(null)
  // 刚记下的那句像是待办时，给一次转成待办的机会
  const [suggestion, setSuggestion] = useState(null)
  const save = async () => {
    const content = draft.trim()
    if (!content || saving) return
    setSaving(true)
    const result = await useStore.getState().createNote({ content, selectAfterCreate: false })
    setSaving(false)
    if (!result?.success) return notifyError(result?.error || tr('保存失败'))
    setDraft('')
    setSaved(result.data)
    const hint = detectTaskHint(content)
    setSuggestion(hint ? { text: content, note: result.data, hint } : null)
  }
  useEffect(() => {
    if (!saved) return undefined
    const timer = setTimeout(() => setSaved(null), 4000)
    return () => clearTimeout(timer)
  }, [saved])
  useEffect(() => {
    if (!suggestion) return undefined
    const timer = setTimeout(() => setSuggestion(null), 12000)
    return () => clearTimeout(timer)
  }, [suggestion])
  const convert = async () => {
    const { text, note, hint } = suggestion
    setSuggestion(null)
    try {
      await createTodo({ content: text, description: tr('[来源笔记](app://note/{0})', encodeURIComponent(note.sync_id || note.id)), due_date: hint.dueDate })
    } catch (error) {
      notifyError(error?.message || tr('建待办失败'))
    }
  }
  return (
    <HomeCard icon={EditNote} title={tr('快速记录')} meta={saved ? (
      <ButtonBase onClick={() => openNote(saved)} sx={{ fontSize: 12, color: 'success.main', borderRadius: 1 }}>{tr('已保存 · 打开')}</ButtonBase>
    ) : null}>
      <Box onClick={stop} sx={(theme) => ({
        borderRadius: 1.5, px: 1.25, py: 0.75, bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.06 : 0.7),
        border: `1px solid ${theme.palette.divider}`, transition: 'border-color 150ms ease, box-shadow 150ms ease',
        '&:focus-within': { borderColor: alpha(theme.palette.primary.main, 0.55), boxShadow: `0 0 0 3px ${alpha(theme.palette.primary.main, 0.1)}` },
      })}>
        <InputBase data-draft fullWidth multiline minRows={2} maxRows={8} value={draft} placeholder={tr('记下一个想法…')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) { event.preventDefault(); save() }
          }}
          inputProps={{ 'aria-label': tr('快速记录') }} sx={{ fontSize: 14, lineHeight: 1.6 }} />
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 0.5 }}>
          <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>{navigator.platform?.includes('Mac') ? '⌘' : 'Ctrl'}{' '}{tr('+ Enter 保存')}</Typography>
          <ButtonBase onClick={save} disabled={!draft.trim() || saving}
            sx={(theme) => ({
              height: 26, px: 1.25, borderRadius: 1, fontSize: 12.5, fontWeight: 600,
              color: draft.trim() ? 'primary.contrastText' : 'text.disabled',
              bgcolor: draft.trim() ? 'primary.main' : alpha(theme.palette.text.primary, 0.06),
              transition: 'background-color 150ms ease',
            })}>
            {saving ? tr('保存中…') : tr('保存为笔记')}
          </ButtonBase>
        </Box>
      </Box>
      {suggestion && (
        <Box onClick={stop} sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1, px: 0.25 }}>
          <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 12.5, color: 'text.secondary' }}>{tr('像是待办 · {0}', suggestion.hint.label)}</Typography>
          <ButtonBase onClick={convert} sx={{ flexShrink: 0, px: 0.75, height: 24, borderRadius: 1, fontSize: 12.5, fontWeight: 600, color: 'primary.main' }}>{tr('转为待办')}</ButtonBase>
          <ButtonBase onClick={() => setSuggestion(null)} sx={{ flexShrink: 0, px: 0.75, height: 24, borderRadius: 1, fontSize: 12.5, color: 'text.secondary' }}>{tr('不用')}</ButtonBase>
        </Box>
      )}
    </HomeCard>
  )
}

const WEEKDAY_SHORT = [tr('周日'), tr('周一'), tr('周二'), tr('周三'), tr('周四'), tr('周五'), tr('周六')]

interface UpcomingCardProps {
  onOpen?: () => void
  refreshKey?: number
}

/** 未来 7 天：按天列出即将到期的待办，提前看到这周要做什么 */
export function UpcomingCard({ onOpen, refreshKey = 0 }: UpcomingCardProps) {
  const [groups, setGroups] = useState(null)
  useEffect(() => {
    let alive = true
    fetchTodosByDueDate().then((todos) => {
      if (!alive) return
      const today = new Date()
      const start = localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))
      const end = localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7))
      const byDay = new Map()
      ;(Array.isArray(todos) ? todos : []).forEach((todo) => {
        if (todo.is_completed || !todo.due_date) return
        const key = String(todo.due_date).slice(0, 10)
        if (key < start || key > end) return
        if (!byDay.has(key)) byDay.set(key, [])
        byDay.get(key).push(todo)
      })
      setGroups([...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)))
    }).catch(() => alive && setGroups([]))
    return () => { alive = false }
  },[refreshKey])
  const total = (groups || []).reduce((sum, [, list]) => sum + list.length, 0)
  const tomorrow = localDateKey(new Date(Date.now() + 86400000))
  return (
    <HomeCard icon={EventRounded} title={tr('未来 7 天')} meta={total || null} onOpen={onOpen}>
      {groups && !groups.length && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('接下来一周没有安排')}</Typography>}
      {(groups || []).slice(0, 4).map(([day, list]) => {
        const date = new Date(`${day}T00:00:00`)
        return (
          <Box key={day} sx={{ display: 'flex', gap: 1.5, py: 0.5 }}>
            <Typography sx={{ width: 44, flexShrink: 0, fontSize: 12, color: 'text.secondary', pt: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {day === tomorrow ? tr('明天') : WEEKDAY_SHORT[date.getDay()]}
              <Box component="span" sx={{ display: 'block', fontSize: 11, color: 'text.disabled' }}>{date.getMonth() + 1}/{date.getDate()}</Box>
            </Typography>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              {list.slice(0, 3).map((todo) => (
                <Typography key={todo.id} noWrap sx={{ fontSize: 13.5, lineHeight: 1.7 }}>{todo.content}</Typography>
              ))}
              {list.length > 3 && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{tr('还有 {0} 项', list.length - 3)}</Typography>}
            </Box>
          </Box>
        )
      })}
    </HomeCard>
  )
}

const isClipNote = (note) => typeof note.meta === 'string' ? note.meta.includes('"type":"clip"') : note.meta?.source?.type === 'clip'
const clipSite = (note) => {
  try {
    const meta = typeof note.meta === 'string' ? JSON.parse(note.meta) : note.meta
    return meta?.source?.site || new URL(meta?.source?.url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

interface RecentClipsCardProps {
  onOpen?: () => void
}

/** 最近剪藏：网页剪藏进来的文章，方便回头读 */
export function RecentClipsCard({ onOpen }: RecentClipsCardProps) {
  const notes = useStore((state) => state.notes)
  const clips = useMemo(() => notes
    .filter((note) => !note.is_deleted && isClipNote(note))
    .sort((a, b) => (parseNoteDate(b.created_at)?.getTime() || 0) - (parseNoteDate(a.created_at)?.getTime() || 0))
    .slice(0, 5), [notes])
  return (
    <HomeCard icon={BookmarkBorder} title={tr('最近剪藏')} onOpen={onOpen}>
      {!clips.length && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('用浏览器扩展剪藏网页后会出现在这里')}</Typography>}
      <Box sx={{ mx: -1 }}>
        {clips.map((note) => <NoteLink key={note.id} note={note} meta={clipSite(note)} />)}
      </Box>
    </HomeCard>
  )
}

interface PinnedNotesCardProps {
  onOpen?: () => void
}

/** 置顶笔记：常用笔记的快捷入口 */
export function PinnedNotesCard({ onOpen }: PinnedNotesCardProps) {
  const notes = useStore((state) => state.notes)
  const pinned = useMemo(() => notes.filter((note) => note.is_pinned && !note.is_deleted).slice(0, 6), [notes])
  return (
    <HomeCard icon={PushPinRounded} title={tr('置顶笔记')} meta={pinned.length || null} onOpen={onOpen}>
      {!pinned.length && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('在笔记菜单里选择「置顶」，常用笔记会出现在这里')}</Typography>}
      <Box sx={{ mx: -1 }}>
        {pinned.map((note) => <NoteLink key={note.id} note={note} />)}
      </Box>
    </HomeCard>
  )
}

/** 温故：每天随机翻出一篇一周前的笔记，点「换一篇」再抽 */
export function ReviewCard() {
  const notes = useStore((state) => state.notes)
  const [offset, setOffset] = useState(0)
  const candidates = useMemo(() => {
    const cutoff = Date.now() - 7 * 86400000
    return notes.filter((note) => !note.is_deleted && note.note_type !== 'whiteboard'
      && (note.content || '').length > 20
      && (parseNoteDate(note.updated_at || note.created_at)?.getTime() || 0) < cutoff)
  }, [notes])
  // 以日期做种子：同一天里刷新首页看到的是同一篇
  const daySeed = Math.floor(Date.now() / 86400000)
  // 去掉格式后太短的（只有一张图、一个链接）往后找下一篇；只清洗轮到的这几篇，不必把全部笔记过一遍
  const { note, text } = useMemo(() => {
    for (let i = 0; i < Math.min(candidates.length, 50); i++) {
      const note = candidates[(daySeed * 7919 + offset + i) % candidates.length]
      const text = stripMarkdownToPreviewText(note.content)
      if (text.length > 20) return { note, text }
    }
    return { note: null, text: '' }
  }, [candidates, daySeed, offset])
  const age = note ? formatRelativeNoteTime(note.created_at || note.updated_at, { locale: dateLocale }) : ''
  return (
    <HomeCard icon={AutoStoriesRounded} title={tr('温故')} onOpen={note ? () => openNote(note) : undefined}
      action={candidates.length > 1 ? (
        <PanelIconButton title={tr('换一篇')} size="sm" onClick={(event) => { stop(event); setOffset((value) => value + 1) }}>
          <RefreshRounded />
        </PanelIconButton>
      ) : null}>
      {!note && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('笔记攒多一些后，这里会帮你翻出旧笔记重读')}</Typography>}
      {note && (
        <>
          <Typography sx={{ fontSize: 15, fontWeight: 600, mb: 0.5 }} noWrap>{getNoteDisplayTitle(note)}</Typography>
          <Typography sx={{
            fontSize: 13.5, color: 'text.secondary', lineHeight: 1.65,
            display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>
            {text.slice(0, 240)}
          </Typography>
          <Typography sx={{ fontSize: 12, color: 'text.disabled', mt: 1 }}>{tr('写于{0}', age)}</Typography>
        </>
      )}
    </HomeCard>
  )
}

// 处理过（转成待办或忽略）的条目记在本机；首页和桌面卡片窗口共用
const HANDLED_KEY = 'flota.followups.handled'
const readHandled = () => {
  try { return new Set(JSON.parse(localStorage.getItem(HANDLED_KEY) || '[]')) } catch { return new Set() }
}
const writeHandled = (keys) => {
  try { localStorage.setItem(HANDLED_KEY, JSON.stringify([...keys].slice(-500))) } catch { /* 存不下时只在本次运行中生效 */ }
}
const FOLLOW_UP_PREVIEW = 4
// 随手记的标题就是这句话本身，不重复显示
const followUpSource = (note, item) => {
  const title = getNoteDisplayTitle(note || { title: item.noteTitle })
  return title.startsWith(item.text) || item.text.startsWith(title) ? tr('随手记') : title
}

interface FollowUpsCardProps {
  refreshKey?: number
}

/** 待跟进：笔记里写了要做、还没建待办的事（本地识别，不改动原笔记） */
export function FollowUpsCard({ refreshKey = 0 }: FollowUpsCardProps) {
  const notes = useStore((state) => state.notes)
  const [todos, setTodos] = useState(null)
  const [handled, setHandled] = useState(readHandled)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    let alive = true
    // 待办没读到之前不显示条目，避免已经建过的事闪一下
    fetchTodos().then((list) => alive && setTodos(Array.isArray(list) ? list : [])).catch(() => {})
    return () => { alive = false }
  }, [refreshKey])
  useEffect(() => {
    const sync = (event) => { if (event.key === HANDLED_KEY) setHandled(readHandled()) }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const items = useMemo(() => (todos ? extractFollowUps(notes, { todos, handled }) : []), [notes, todos, handled])
  const settle = (key, done) => setHandled((previous) => {
    const next = new Set(previous)
    if (done) next.add(key)
    else next.delete(key)
    writeHandled(next)
    return next
  })
  const convert = async (item) => {
    settle(item.key, true)
    try {
      const todo = await createTodo(followUpToTodo(item))
      setTodos((list) => [...(list || []), todo || { content: item.text }])
    } catch (error) {
      settle(item.key, false)
      notifyError(error?.message || tr('建待办失败'))
    }
  }
  const open = (item) => {
    const note = notes.find((entry) => entry.id === item.noteId)
    if (note) openNote(note)
  }
  const shown = expanded ? items : items.slice(0, FOLLOW_UP_PREVIEW)
  return (
    <HomeCard icon={TaskAlt} title={tr('待跟进')} meta={items.length || null}>
      {todos && !items.length && (
        <Typography sx={{ fontSize: 14, color: 'text.secondary', lineHeight: 1.65 }}>{tr('最近的笔记里没有漏掉的事。没勾的清单项、「周五交报告」这样的句子会出现在这里。')}</Typography>
      )}
      <Box sx={{ mx: -1 }}>
        {shown.map((item) => (
          <Box key={item.key} sx={{
            display: 'flex', alignItems: 'center', borderRadius: 1, pr: 0.5,
            '&:hover': { bgcolor: 'action.hover' },
            '& .follow-up-actions': { opacity: 0.35, transition: 'opacity 140ms ease' },
            '&:hover .follow-up-actions, &:focus-within .follow-up-actions': { opacity: 1 },
          }}>
            <ButtonBase onClick={() => open(item)} sx={{ flex: 1, minWidth: 0, flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', py: 0.625, px: 1, borderRadius: 1 }}>
              <Typography noWrap sx={{ width: '100%', fontSize: 14 }}>{item.text}</Typography>
              <Typography noWrap sx={{ width: '100%', fontSize: 11.5, color: 'text.secondary' }}>
                {item.label && (
                  <Box component="span" sx={{ color: item.overdue ? 'error.main' : 'primary.main', mr: 0.75 }}>
                    {item.overdue ? tr('{0} 已过', item.label) : item.label}
                  </Box>
                )}
                {followUpSource(notes.find((entry) => entry.id === item.noteId), item)}
              </Typography>
            </ButtonBase>
            <Box className="follow-up-actions" sx={{ display: 'flex', flexShrink: 0 }}>
              <PanelIconButton title={tr('转为待办')} size="sm" onClick={() => convert(item)}><AddTask /></PanelIconButton>
              <PanelIconButton title={tr('忽略')} size="sm" onClick={() => settle(item.key, true)}><Close /></PanelIconButton>
            </Box>
          </Box>
        ))}
      </Box>
      {items.length > FOLLOW_UP_PREVIEW && (
        <ButtonBase onClick={() => setExpanded((value) => !value)} sx={{ mt: 0.5, fontSize: 12, color: 'text.secondary', borderRadius: 1 }}>
          {expanded ? tr('收起') : tr('还有 {0} 条', items.length - FOLLOW_UP_PREVIEW)}
        </ButtonBase>
      )}
    </HomeCard>
  )
}

interface TagsCardProps {
  onOpen?: () => void
}

/** 常用标签：点标签在笔记页里搜索 */
export function TagsCard({ onOpen }: TagsCardProps) {
  const notes = useStore((state) => state.notes)
  // 直接按当前笔记统计，已删除笔记的标签不会出现
  const tags = useMemo(() => {
    const counts = new Map()
    notes.forEach((note) => {
      if (note.is_deleted) return
      ;(Array.isArray(note.tags) ? note.tags : []).forEach((tag) => counts.set(tag, (counts.get(tag) || 0) + 1))
    })
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16)
  }, [notes])
  return (
    <HomeCard icon={SellRounded} title={tr('常用标签')} meta={tags.length || null} onOpen={onOpen}>
      {!tags.length && <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{tr('给笔记加上标签后，可以从这里快速筛选')}</Typography>}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
        {tags.map(([tag, count]) => (
          <ButtonBase key={tag} onClick={(event) => { stop(event); useStore.getState().openNoteSearch(tag) }}
            sx={(theme) => ({
              height: 26, px: 1, gap: 0.5, borderRadius: 1, fontSize: 13,
              bgcolor: alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.07 : 0.05),
              '&:hover': { bgcolor: alpha(theme.palette.primary.main, 0.1), color: 'primary.main' },
            })}>
            #{tag}
            <Box component="span" sx={{ fontSize: 11, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{count}</Box>
          </ButtonBase>
        ))}
      </Box>
    </HomeCard>
  )
}
