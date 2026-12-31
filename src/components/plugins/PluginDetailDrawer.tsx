import { tr } from '../../utils/tr.ts'
import React from 'react'
import {
  Box,
  Typography,
  Stack,
  IconButton,
  Tooltip,
  Card,
  CardContent,
  CardActions,
  Button,
  Chip,
  Divider,
  Drawer,
  List,
  ListItem,
  ListItemText,
  Alert,
  Avatar
} from '@mui/material'
import {
  CloudDownloadRounded,
  DeleteRounded,
  PowerSettingsNewRounded,
  RocketLaunchRounded,
  ErrorOutline,
  FolderOpenRounded
} from '../common/AppIcons'
import { getDisplayCategories, formatPermissions, permissionDescriptions, pluginDisplayName } from './pluginUtils'
import type { ReactNode } from 'react'

interface PluginDetailDrawerProps {
  plugin: any
  open: boolean
  onClose: () => void
  onInstall?: (pluginId: any) => void
  onEnableToggle?: (pluginId: any, enable: boolean) => void
  onUninstall?: (pluginId: any) => void
  pendingAction?: any
  onExecuteCommand?: (pluginId: any, command: any) => void
  commandPending?: any
  onOpenFolder?: (...args: any[]) => void
  avatarContent?: ReactNode
  actions?: ReactNode
  extra?: ReactNode
  metaLabel?: ReactNode
}

const PluginDetailDrawer = ({
  plugin,
  open,
  onClose,
  onInstall,
  onEnableToggle,
  onUninstall,
  pendingAction,
  onExecuteCommand,
  commandPending,
  onOpenFolder,
  // 以下用于组件等非插件条目：替换头像、操作区，并在描述后插入额外内容（使用说明、试用预览）
  avatarContent,
  actions,
  extra,
  metaLabel
}: PluginDetailDrawerProps) => {
  if (!plugin) return null

  const permissions = formatPermissions(plugin.permissions)
  const categories = getDisplayCategories(plugin)
  const commands = Array.isArray(plugin.commands) ? plugin.commands : []

  return (
    <Drawer anchor="right" open={open} onClose={onClose} sx={{ '& .MuiDrawer-paper': { width: extra ? 480 : 400, maxWidth: '100vw', p: 3 } }}>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Avatar variant="circular"
            src={plugin.icon || undefined}
            sx={{
              bgcolor: avatarContent ? 'action.hover' : plugin.icon ? undefined : 'primary.main',
              color: plugin.icon ? undefined : 'primary.contrastText',
              width: 56, height: 56, borderRadius: '14px', fontSize: avatarContent ? 28 : undefined
            }}>
            {avatarContent || (!plugin.icon && (pluginDisplayName(plugin).trim().slice(0, 2).toUpperCase() || 'P'))}
          </Avatar>
          <Box>
            <Typography variant="h5" sx={{ lineHeight: 1.2 }}>
              {pluginDisplayName(plugin)}
            </Typography>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
              <Chip size="small" label={metaLabel || tr('版本 {0}', plugin.manifest?.version || plugin.version || tr('未知'))} />
              {plugin.manifest?.minAppVersion && (
                <Chip size="small" variant="outlined" label={tr('最低版本 {0}', plugin.manifest.minAppVersion)} />
              )}
            </Stack>
          </Box>
        </Stack>

        <Typography variant="body1" color="text.secondary">
          {plugin.shortDescription || plugin.description || plugin.manifest?.description || tr('暂无详细描述')}
        </Typography>

        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
          {categories.map((category) => (
            <Chip key={category} label={category} variant="outlined" />
          ))}
        </Stack>

        <Divider />

        {actions ? <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>{actions}</Stack> : <Stack direction="row" spacing={1}>
          <Button variant="contained" startIcon={<CloudDownloadRounded />}
            disabled={pendingAction === 'install'} onClick={() => onInstall(plugin.id)}>
            {plugin.installed ? tr('重新安装') : tr('安装插件')}
          </Button>
          <Button variant={plugin.enabled ? 'outlined' : 'contained'}
            color={plugin.enabled ? 'warning' : 'primary'}
            startIcon={<PowerSettingsNewRounded />}
            disabled={pendingAction === 'toggle'}
            onClick={() => onEnableToggle(plugin.id, !plugin.enabled)}>
            {plugin.enabled ? tr('禁用') : tr('启用')}
          </Button>
          {plugin.installed && (
            <>
              <Tooltip title={tr('打开插件位置')}>
                <IconButton color="primary" onClick={() => onOpenFolder(plugin.id)}>
                  <FolderOpenRounded />
                </IconButton>
              </Tooltip>
              <Button color="error" variant="text" startIcon={<DeleteRounded />}
                disabled={pendingAction === 'uninstall'} onClick={() => onUninstall(plugin.id)}>{tr('卸载')}</Button>
            </>
          )}
        </Stack>}

        {extra}

        {permissions.length > 0 && (
          <Box>
            <Typography variant="subtitle1" sx={{ mb: 1 }}>{tr('权限需求')}</Typography>
            <List dense>
              {permissions.map((permission) => (
                <ListItem key={permission} disableGutters>
                  <ListItemText primary={permission} slotProps={{ primary: { variant: 'body2' } }}
                    secondary={permissionDescriptions[permission] || tr('自定义权限')} />
                </ListItem>
              ))}
            </List>
          </Box>
        )}

        {commands.length > 0 && (
          <Box>
            <Typography variant="subtitle1" sx={{ mb: 1 }}>{tr('可用命令')}</Typography>
            <Stack spacing={1}>
              {commands.map((command) => (
                <Card key={command.id} variant="outlined">
                  <CardContent sx={{ pb: 1 }}>
                    <Typography variant="subtitle2">{command.title || command.id}</Typography>
                    {command.description && (
                      <Typography variant="body2" color="text.secondary">{command.description}</Typography>
                    )}
                  </CardContent>
                  <CardActions sx={{ justifyContent: 'flex-end', pt: 0 }}>
                    <Button size="small" variant="contained" startIcon={<RocketLaunchRounded />}
                      disabled={commandPending === command.id}
                      onClick={() => onExecuteCommand(plugin.id, command.id)}>{tr('运行')}</Button>
                  </CardActions>
                </Card>
              ))}
            </Stack>
          </Box>
        )}

        {plugin.lastError && (
          <Alert severity="error" icon={<ErrorOutline />}>{plugin.lastError}</Alert>
        )}
      </Stack>
    </Drawer>
  )
}

export default PluginDetailDrawer
