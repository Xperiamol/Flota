import { Box, ListItem, ListItemText, Typography } from '@mui/material'
import { settingsRowSx } from '../../styles/commonStyles'
import type { ReactNode } from 'react'

interface SettingRowProps {
  primary?: ReactNode
  secondary?: ReactNode
  action?: ReactNode
  disabled?: boolean
}

/** 设置里的一行：左边名称和说明，右边控件。所有设置页共用，保证行高、字号、分割线一致 */
export function SettingRow({ primary, secondary, action, disabled = false }: SettingRowProps) {
  return (
    <ListItem
      data-setting-label={typeof primary === 'string' ? primary : undefined}
      className="flota-setting-row" sx={(theme) => ({
        ...settingsRowSx(theme),
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        // 只让内容变淡，分组卡片的底色保持连续
        '& > *': { opacity: disabled ? 0.45 : 1, transition: 'opacity 160ms ease' },
      })}
    >
      <ListItemText
        primary={primary}
        secondary={secondary}
        slotProps={{
          primary: { sx: { fontWeight: 500, fontSize: '0.9rem' } },
          secondary: { sx: { mt: 0.25 } },
        }}
        sx={{ flex: '1 1 auto', minWidth: 0, mr: 1 }}
      />
      <Box sx={{ flex: '0 0 auto' }}>{action}</Box>
    </ListItem>
  )
}

interface SettingBlockProps {
  primary?: ReactNode
  secondary?: ReactNode
  children?: ReactNode
}

/** 控件太宽、放不进一行右侧的设置（色板、壁纸）：名称和说明在上，内容在下。字号和间距同 SettingRow */
export function SettingBlock({ primary, secondary, children }: SettingBlockProps) {
  return (
    <ListItem
      data-setting-label={primary}
      className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'block' })}
    >
      <Typography sx={{ fontWeight: 500, fontSize: '0.9rem' }}>{primary}</Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25, mb: 1.5 }}>{secondary}</Typography>
      {children}
    </ListItem>
  )
}

interface SettingGroupLabelProps {
  children?: ReactNode
  first?: boolean
}

/** 设置页里的小分组标题（启动、窗口、笔记列表……） */
export function SettingGroupLabel({ children, first = false }: SettingGroupLabelProps) {
  return (
    <Typography sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary', letterSpacing: '0.02em', mt: first ? 0.5 : 2.5, mb: 0.75, px: 2 }}>
      {children}
    </Typography>
  )
}
