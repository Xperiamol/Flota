import { Box, Button, Collapse, Typography } from '@mui/material'
import { tr } from '../../utils/tr.ts'
import { HelpOutline, OpenInNew } from '../common/AppIcons'
import { GuideHint, GuideStep } from '../common/GuideStep'
import PanelIconButton from '../common/PanelIconButton'
import type { SetupGuideContent } from './setupGuides'

interface ToggleProps {
  open: boolean
  onToggle: () => void
}

/** 标题右侧的「?」：展开或收起配置步骤 */
export function SetupGuideButton({ open, onToggle }: ToggleProps) {
  return (
    <PanelIconButton title={open ? tr('收起配置步骤') : tr('怎么配置')} aria-expanded={open} onClick={onToggle}
      sx={open ? { color: 'primary.main' } : undefined}>
      <HelpOutline />
    </PanelIconButton>
  )
}

/** 配置步骤：就地展开在输入框上方，可以边看边填 */
export default function SetupGuide({ guide, open }: { guide: SetupGuideContent | null; open: boolean }) {
  return (
    <Collapse in={open && Boolean(guide)} unmountOnExit>
      {guide && (
        <Box sx={(theme) => ({
          mt: 1, mb: 2, px: 2, py: 0.75, borderRadius: '14px',
          bgcolor: theme.custom?.surface?.inset || 'action.hover', border: `1px solid ${theme.palette.divider}`,
        })}>
          <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {guide.steps.map((step, index) => (
              <GuideStep key={step.title} index={index + 1} title={step.title}>
                {step.hint && <GuideHint>{step.hint}</GuideHint>}
                {step.link && (
                  <Button size="small" endIcon={<OpenInNew />} sx={{ mt: 0.5, ml: -0.75 }}
                    onClick={() => window.electronAPI?.system?.openExternal?.(step.link.url)}>{step.link.label}</Button>
                )}
              </GuideStep>
            ))}
          </Box>
          {guide.issues?.length > 0 && (
            <Box sx={{ borderTop: 1, borderColor: 'divider', py: 1.25, display: 'grid', gap: 0.75 }}>
              {guide.issues.map((issue) => (
                <Typography key={issue.when} variant="caption" component="div" sx={{ lineHeight: 1.6, color: 'text.secondary' }}>
                  <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>{issue.when}</Box>{tr('：')}{issue.fix}
                </Typography>
              ))}
            </Box>
          )}
        </Box>
      )}
    </Collapse>
  )
}
