import { tr } from '../../utils/tr.ts'
import { useEffect, useRef, useState } from 'react'
import { Box, Typography, alpha, useMediaQuery } from '@mui/material'
import type { Theme } from '@mui/material'

// 思考阶段只用与具体动作无关的短语，避免承诺未实际执行的步骤
export const THINKING_PHRASES = [
  tr('想一想'),
  tr('理一理头绪'),
  tr('组织一下语言'),
  tr('梳理一下思路'),
  tr('琢磨一下'),
  tr('斟酌一下细节'),
]

const recentByList = new WeakMap()

/** 从短语表里随机取一句；同一张表最近用过的几句不重复 */
export const pickThinkingPhrase = (phrases = THINKING_PHRASES) => {
  if (phrases.length <= 1) return phrases[0] || ''
  const recent = recentByList.get(phrases) || []
  const memory = Math.min(3, phrases.length - 1)
  let next
  do {
    next = phrases[Math.floor(Math.random() * phrases.length)]
  } while (recent.includes(next))
  recent.push(next)
  while (recent.length > memory) recent.shift()
  recentByList.set(phrases, recent)
  return next
}

// 很淡的文字明暗流动：起点和终点都落在纯 base 色带内，循环无缝衔接
export const shimmerTextSx = (theme: Theme) => {
  const dark = theme.palette.mode === 'dark'
  const base = alpha(theme.palette.text.secondary, dark ? 0.72 : 0.78)
  const highlight = alpha(theme.palette.text.primary, dark ? 0.96 : 0.92)
  return {
    display: 'inline-block',
    color: base,
    backgroundImage: `linear-gradient(90deg, ${base} 0%, ${base} 40%, ${highlight} 50%, ${base} 60%, ${base} 100%)`,
    backgroundSize: '260% 100%',
    backgroundPosition: '100% 0',
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    animation: 'flota-text-shimmer 1.6s linear infinite',
    '@keyframes flota-text-shimmer': {
      from: { backgroundPosition: '100% 0' },
      to: { backgroundPosition: '0% 0' },
    },
    '@media (prefers-reduced-motion: reduce)': {
      animation: 'none',
      backgroundImage: 'none',
      WebkitTextFillColor: 'unset',
      color: 'text.secondary',
    },
  }
}

const FADE_OUT_MS = 140
const FADE_IN_MS = 180

interface ThinkingTextProps {
  text?: string
  fontSize?: number
  shimmer?: boolean
  sx?: any
}

/** 切换文案时旧句淡出、新句淡入；默认带轻柔明暗流动 */
export const ThinkingText = ({ text, fontSize = 12, shimmer = true, sx }: ThinkingTextProps) => {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [shown, setShown] = useState(text || '')
  const [visible, setVisible] = useState(true)
  const shownRef = useRef(shown)
  shownRef.current = shown

  useEffect(() => {
    const next = text || ''
    if (next === shownRef.current) return undefined
    if (reducedMotion) {
      setShown(next)
      setVisible(true)
      return undefined
    }
    setVisible(false)
    const timer = window.setTimeout(() => {
      setShown(next)
      setVisible(true)
    }, FADE_OUT_MS)
    return () => window.clearTimeout(timer)
  }, [text, reducedMotion])

  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        opacity: visible ? 1 : 0,
        transition: reducedMotion
          ? 'none'
          : `opacity ${visible ? FADE_IN_MS : FADE_OUT_MS}ms cubic-bezier(0.2, 0, 0, 1)`,
      }}
    >
      <Typography
        component="span"
        sx={[
          (theme) => ({
            fontSize,
            lineHeight: 1.5,
            ...(shimmer ? shimmerTextSx(theme) : { color: 'text.secondary' }),
          }),
          ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
        ]}
      >
        {shown}
      </Typography>
    </Box>
  )
}
