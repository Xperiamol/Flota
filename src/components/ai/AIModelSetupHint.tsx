import { Box, Button, Typography } from '@mui/material'
import { tr } from '../../utils/tr.ts'
import type { RefObject } from 'react'

interface AIModelSetupHintProps {
  modelReady: boolean
  buttonRef?: RefObject<HTMLButtonElement>
}

export default function AIModelSetupHint({ modelReady, buttonRef }: AIModelSetupHintProps) {
  if (modelReady !== false) return null

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <Typography variant="caption" color="text.secondary">{tr('还没有配置模型')}</Typography>
      <Button
        ref={buttonRef}
        size="small"
        onClick={() => window.electronAPI.widgets.openInMain({ view: 'settings', settingsTab: 3 })}
        sx={{ flexShrink: 0, minWidth: 0 }}
      >
        {tr('去配置')}
      </Button>
    </Box>
  )
}
