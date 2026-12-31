import type { ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { CheckCircle } from './AppIcons'

interface GuideStepProps {
  index: number
  done?: boolean
  title: ReactNode
  children?: ReactNode
}

/** 分步指引里的一步：数字圆点 + 标题 + 说明或按钮 */
export function GuideStep({ index, done, title, children }: GuideStepProps) {
  return (
    <Box component="li" sx={{ display: 'flex', gap: 1.5, py: 1.25 }}>
      <Box aria-hidden sx={(theme) => ({
        width: 22, height: 22, borderRadius: '50%', flexShrink: 0, mt: '1px',
        display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700,
        color: done ? theme.palette.success.contrastText : theme.palette.text.secondary,
        bgcolor: done ? theme.palette.success.main : theme.palette.action.selected,
      })}
      >
        {done ? <CheckCircle sx={{ fontSize: 16 }} /> : index}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 650, mb: children ? 0.5 : 0 }}>{title}</Typography>
        {children}
      </Box>
    </Box>
  )
}

export const GuideHint = ({ children }: { children: ReactNode }) => (
  <Typography variant="caption" component="div" color="text.secondary" sx={{ lineHeight: 1.6 }}>{children}</Typography>
)
