import { tr } from '../../utils/tr.ts'
import React, { useEffect, useRef, useState } from 'react'
import { Box, alpha } from '@mui/material'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ContentCopy as CopyIcon, Check as CheckIcon } from '../common/AppIcons'
import PanelIconButton from '../common/PanelIconButton'
import rehypeCaret from '../../utils/aiCore/rehypeCaret.ts'
import type { ReactNode } from 'react'

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

const REMARK_PLUGINS = [remarkGfm]
const REHYPE_NONE = []
const REHYPE_CARET_ACTIVE = [[rehypeCaret, { fading: false }]]
const REHYPE_CARET_FADING = [[rehypeCaret, { fading: true }]]

interface CodeBlockProps {
  children?: ReactNode
  compact?: boolean
}

function CodeBlock({ children, compact }: CodeBlockProps) {
  const preRef = useRef(null)
  const [copied, setCopied] = useState(false)
  const timerRef = useRef(null)

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  const handleCopy = () => {
    const text = preRef.current?.textContent || ''
    if (!text) return
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1400)
    }).catch(() => {})
  }

  return (
    <Box
      sx={(theme) => ({
        position: 'relative',
        borderRadius: '10px',
        bgcolor: alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.07 : 0.045),
        '&:hover .code-copy-btn, &:focus-within .code-copy-btn': { opacity: 1 },
      })}
    >
      <Box
        ref={preRef}
        component="pre"
        sx={{
          m: 0,
          px: compact ? 1.25 : 1.5,
          py: compact ? 1 : 1.25,
          overflowX: 'auto',
          fontSize: compact ? 12 : 12.5,
          lineHeight: 1.6,
          fontFamily: MONO_FONT,
          whiteSpace: 'pre',
          wordBreak: 'normal',
          overflowWrap: 'normal',
          userSelect: 'text',
          // react-markdown 10.x 不再传 inline，这里用 CSS 让 pre 里的 code 透明无内边距
          '& code': {
            p: 0,
            bgcolor: 'transparent',
            borderRadius: 0,
            fontSize: 'inherit',
            fontFamily: 'inherit',
          },
        }}
      >
        {children}
      </Box>
      <Box
        className="code-copy-btn"
        sx={(theme) => ({
          position: 'absolute',
          top: 6,
          right: 6,
          opacity: copied ? 1 : 0,
          borderRadius: 1,
          bgcolor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.72 : 0.85),
          transition: 'opacity 160ms cubic-bezier(0.2, 0, 0, 1)',
          '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
        })}
      >
        <PanelIconButton
          size="sm"
          title={copied ? tr('已复制') : tr('复制代码')}
          onClick={handleCopy}
          stopDrag={false}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </PanelIconButton>
      </Box>
    </Box>
  )
}

const createComponents = (compact) => ({
  h1: ({ children }) => (
    <Box component="h1" sx={{ m: 0, fontSize: compact ? 16 : 18, fontWeight: 650, lineHeight: 1.35, letterSpacing: '-0.01em' }}>
      {children}
    </Box>
  ),
  h2: ({ children }) => (
    <Box component="h2" sx={{ m: 0, fontSize: compact ? 15 : 16, fontWeight: 650, lineHeight: 1.4 }}>
      {children}
    </Box>
  ),
  h3: ({ children }) => (
    <Box component="h3" sx={{ m: 0, fontSize: compact ? 13.5 : 14.5, fontWeight: 650, lineHeight: 1.45 }}>
      {children}
    </Box>
  ),
  h4: ({ children }) => (
    <Box component="h4" sx={{ m: 0, fontSize: 'inherit', fontWeight: 650, lineHeight: 1.5 }}>
      {children}
    </Box>
  ),
  h5: ({ children }) => (
    <Box component="h5" sx={{ m: 0, fontSize: 'inherit', fontWeight: 650, lineHeight: 1.5 }}>
      {children}
    </Box>
  ),
  h6: ({ children }) => (
    <Box component="h6" sx={{ m: 0, fontSize: 'inherit', fontWeight: 650, lineHeight: 1.5 }}>
      {children}
    </Box>
  ),
  p: ({ children }) => (
    <Box component="p" sx={{ m: 0, fontSize: 'inherit', lineHeight: 'inherit' }}>
      {children}
    </Box>
  ),
  ul: ({ children }) => (
    <Box component="ul" sx={{ m: 0, pl: '1.45em', fontSize: 'inherit', lineHeight: 'inherit', '& ul, & ol': { mt: '0.3em' } }}>
      {children}
    </Box>
  ),
  ol: ({ children }) => (
    <Box component="ol" sx={{ m: 0, pl: '1.45em', fontSize: 'inherit', lineHeight: 'inherit', '& ul, & ol': { mt: '0.3em' } }}>
      {children}
    </Box>
  ),
  li: ({ children }) => (
    <Box
      component="li"
      sx={{
        fontSize: 'inherit',
        lineHeight: 'inherit',
        '& + &': { mt: '0.28em' },
        '& > p': { m: 0 },
        '& > p + p': { mt: '0.4em' },
      }}
    >
      {children}
    </Box>
  ),
  blockquote: ({ children }) => (
    <Box
      component="blockquote"
      sx={(theme) => ({
        m: 0,
        pl: 1.5,
        py: 0.25,
        borderLeft: '2px solid',
        borderColor: alpha(theme.palette.text.primary, 0.2),
        color: 'text.secondary',
        '& > * + *': { mt: '0.45em' },
      })}
    >
      {children}
    </Box>
  ),
  code: ({ children, className }) => (
    <Box
      component="code"
      className={className}
      sx={(theme) => ({
        px: '5px',
        py: '1px',
        borderRadius: '4px',
        fontSize: '0.88em',
        bgcolor: alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.1 : 0.06),
        fontFamily: MONO_FONT,
      })}
    >
      {children}
    </Box>
  ),
  pre: ({ children }) => <CodeBlock compact={compact}>{children}</CodeBlock>,
  table: ({ children }) => (
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%', fontSize: compact ? 12.5 : 13 }}>
        {children}
      </Box>
    </Box>
  ),
  th: ({ children }) => (
    <Box
      component="th"
      sx={{
        borderBottom: '1px solid',
        borderColor: 'divider',
        px: 1.25,
        py: 0.65,
        fontWeight: 600,
        textAlign: 'left',
      }}
    >
      {children}
    </Box>
  ),
  td: ({ children }) => (
    <Box
      component="td"
      sx={{
        borderBottom: '1px solid',
        borderColor: 'divider',
        px: 1.25,
        py: 0.65,
      }}
    >
      {children}
    </Box>
  ),
  hr: () => <Box component="hr" sx={{ border: 'none', borderTop: '1px solid', borderColor: 'divider', m: 0 }} />,
  a: ({ href, children }) => (
    <Box
      component="a"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      sx={{
        color: 'primary.main',
        textDecoration: 'underline',
        textDecorationColor: 'currentColor',
        textDecorationThickness: '1px',
        textUnderlineOffset: 2,
        wordBreak: 'break-word',
        opacity: 0.9,
        '&:hover': { opacity: 1 },
      }}
    >
      {children}
    </Box>
  ),
  strong: ({ children }) => <Box component="strong" sx={{ fontWeight: 650 }}>{children}</Box>,
  em: ({ children }) => <Box component="em" sx={{ fontStyle: 'italic' }}>{children}</Box>,
  del: ({ children }) => <Box component="del" sx={{ opacity: 0.6 }}>{children}</Box>,
})

const MD_COMPONENTS_DEFAULT = createComponents(false)
const MD_COMPONENTS_COMPACT = createComponents(true)

interface ReplyMarkdownProps {
  content: string
  compact?: boolean
  caret?: 'hidden' | 'active' | 'fading' | (string & {})
}

const ReplyMarkdown = React.memo(function ReplyMarkdown({ content, compact = false, caret = 'hidden' }: ReplyMarkdownProps) {
  const rehypePlugins = caret === 'active'
    ? REHYPE_CARET_ACTIVE
    : caret === 'fading'
      ? REHYPE_CARET_FADING
      : REHYPE_NONE

  return (
    <Box
      sx={(theme) => ({
        fontSize: compact ? 13 : 14,
        lineHeight: compact ? 1.65 : 1.7,
        wordBreak: 'break-word',
        userSelect: 'text',
        cursor: 'text',
        // 用相邻兄弟间距替代元素自带外边距，首尾不留白；&& 用来压过子元素自己的 m: 0
        '&& > * + *': { mt: compact ? '0.6em' : '0.7em' },
        '&& > * + h1, && > * + h2': { mt: compact ? '1em' : '1.15em' },
        '&& > * + h3': { mt: compact ? '0.85em' : '0.95em' },
        '&& > h1 + p, && > h2 + p, && > h3 + p': { mt: '0.35em' },
        '& .reply-caret': {
          display: 'inline-block',
          width: 6,
          height: 6,
          borderRadius: '50%',
          bgcolor: alpha(theme.palette.primary.main, 0.7),
          ml: '3px',
          verticalAlign: '0.08em',
          animation: 'flota-reply-caret 1.4s cubic-bezier(0.2, 0, 0, 1) infinite alternate',
          transition: 'opacity 180ms cubic-bezier(0.2, 0, 0, 1)',
        },
        '& .reply-caret.reply-caret-fading': {
          animation: 'none',
          opacity: 0,
        },
        '@keyframes flota-reply-caret': {
          from: { opacity: 0.35 },
          to: { opacity: 1 },
        },
        '@media (prefers-reduced-motion: reduce)': {
          '& .reply-caret': {
            animation: 'none',
            transition: 'none',
            opacity: 0.7,
          },
          '& .reply-caret.reply-caret-fading': {
            opacity: 0,
          },
        },
      })}
    >
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={rehypePlugins}
        components={compact ? MD_COMPONENTS_COMPACT : MD_COMPONENTS_DEFAULT}
      >
        {content}
      </ReactMarkdown>
    </Box>
  )
})

export default ReplyMarkdown
