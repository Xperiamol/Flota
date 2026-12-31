import { memo } from 'react'
import { Box, Collapse, Typography, useMediaQuery } from '@mui/material'
import NoteRow from './NoteRow'
import type { NoteRowProps } from './NoteRow'

// TransitionGroup retains removed rows until the space has closed; data deletion never waits on animation.
interface NoteRowTransitionProps {
  children?: React.ReactNode
  in?: boolean
  onExited?: () => void
  enter?: boolean
  exit?: boolean
}

interface NoteListRowProps extends NoteRowProps, Omit<NoteRowTransitionProps, 'children'> {
  heading?: React.ReactNode
  headingInset?: number
}

function NoteRowTransition({ children, in: visible, ...props }: NoteRowTransitionProps) {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  return <Collapse {...props} in={visible} component="li" timeout={reduced ? 0 : { enter: 0, exit: 220 }} sx={{ listStyle: 'none' }}>
    <Box sx={{ opacity: visible ? 1 : 0, transform: visible ? 'none' : 'translateX(-8px) scale(0.985)', transformOrigin: 'left center', pointerEvents: visible ? 'auto' : 'none', transition: reduced ? 'none' : 'opacity 140ms ease, transform 180ms cubic-bezier(0.2,0,0,1)' }}>
      {children}
    </Box>
  </Collapse>
}

// TransitionGroup 每次更新都给子元素换一个新的 onExited，比较时忽略它（按 key 移除，旧回调照样有效），
// 否则保存一篇笔记会让整个列表的过渡层重渲染。
const sameExceptOnExited = (prev: object, next: object) => Object.keys(next).length === Object.keys(prev).length
  && Object.keys(next).every((key) => key === 'onExited' || Object.is(prev[key], next[key]))

/** 列表的一行：相关结果小标题 + 行本体，外面包删除时的收起动画 */
export default memo(function NoteListRow({ in: visible, onExited, enter, exit, heading, headingInset, ...row }: NoteListRowProps) {
  return (
    <NoteRowTransition in={visible} onExited={onExited} enter={enter} exit={exit}>
      {heading && (
        <Typography component="h3" sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary',
          pl: (theme) => `calc(${theme.spacing(1.25)} + ${headingInset}px)`, pt: 1, pb: 0.5 }}>
          {heading}
        </Typography>
      )}
      <NoteRow component="div" {...row} />
    </NoteRowTransition>
  )
}, sameExceptOnExited)
