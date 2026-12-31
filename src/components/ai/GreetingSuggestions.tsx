import { Box, ButtonBase, Chip, Tooltip, Typography } from '@mui/material'
import { DURATION, EASING } from '../../utils/animationConfig'

const reducedMotion = { '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }

interface GreetingLineProps {
  line?: any
  aiLine?: any
  onClick?: (...args: any[]) => void
  sx?: any
}

export function GreetingLine({ line, aiLine, onClick, sx }: GreetingLineProps) {
  return (
    <Typography component="div" variant="body2" sx={{ color: 'text.secondary', ...sx }}>
      <Box
        component={onClick ? ButtonBase : 'div'}
        onClick={onClick}
        title={aiLine || line}
        sx={{
          display: 'block', maxWidth: '100%', textAlign: 'inherit', font: 'inherit',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          ...(onClick && { '&:hover, &.Mui-focusVisible': { color: 'text.primary' } }),
        }}
      >
        {aiLine ? <Box component="span" key={aiLine} sx={{
          '@keyframes greetingRewrite': { from: { opacity: 0 }, to: { opacity: 1 } },
          animation: `greetingRewrite ${DURATION.slow} ${EASING.standard}`,
          ...reducedMotion,
        }}>{aiLine}</Box> : line}
      </Box>
    </Typography>
  )
}

interface GreetingSuggestionsProps {
  suggestions: any[]
  onSelect: (...args: any[]) => void
  sx?: any
}

export default function GreetingSuggestions({ suggestions, onSelect, sx }: GreetingSuggestionsProps) {
  return (
    // 建议晚一步才到，先占好位置，下面的内容不跳
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: .75, minHeight: 28, ...sx }}>
      {suggestions.map(({ id, label, prompt }, index) => (
        <Tooltip key={id} title={prompt}>
          <Chip size="small" label={label} onClick={() => onSelect(prompt)} sx={{
            maxWidth: '100%', height: 28, borderRadius: '9px', fontSize: 12, bgcolor: 'action.hover',
            '&:hover': { bgcolor: 'action.selected' },
            '@keyframes greetingSuggestionIn': {
              from: { opacity: 0, transform: 'translateY(6px)' },
              to: { opacity: 1, transform: 'translateY(0)' },
            },
            animation: `greetingSuggestionIn ${DURATION.normal} ${EASING.standard} ${index * 40}ms both`,
            ...reducedMotion,
          }} />
        </Tooltip>
      ))}
    </Box>
  )
}
