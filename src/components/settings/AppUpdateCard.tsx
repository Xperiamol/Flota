import { useEffect, useState } from 'react'
import { tr } from '../../utils/tr.ts'
import { Box, Button, CircularProgress, LinearProgress, Switch, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { Autorenew as AutorenewRounded, CheckRounded, Download as DownloadRounded, ErrorOutline, RocketLaunchRounded } from '../common/AppIcons'

const megabytes = (bytes) => (bytes / 1024 / 1024).toFixed(0)

const statusOf = (info, managedByStore, progress) => {
  if (progress?.phase === 'downloading') return { key: 'downloading', text: tr('正在下载 {0} / {1} MB', megabytes(progress.received), megabytes(progress.total)), color: 'primary', Icon: DownloadRounded }
  if (progress?.phase === 'ready') return { key: 'ready', text: progress.mode === 'open' ? tr('打开后拖进「应用程序」替换旧版') : tr('{0} 已下载，重启后完成更新', progress.version), color: 'primary', Icon: RocketLaunchRounded }
  if (progress?.phase === 'error') return { key: 'failed', text: progress.error, color: 'warning', Icon: ErrorOutline }
  if (managedByStore) return { key: 'store', text: tr('由 Microsoft Store 自动更新'), color: 'success', Icon: CheckRounded }
  if (info.checking) return { key: 'checking', text: tr('正在检查更新…'), color: 'primary' }
  if (info.hasUpdate) return { key: 'update', text: tr('新版本 {0} 已发布', info.latestVersion), color: 'primary', Icon: RocketLaunchRounded }
  if (info.error) return { key: 'error', text: info.error, color: 'warning', Icon: ErrorOutline }
  if (info.checked) return { key: 'latest', text: tr('已是最新版本'), color: 'success', Icon: CheckRounded }
  return { key: 'idle', text: tr('还没有检查过更新'), color: null, Icon: AutorenewRounded }
}

interface AppUpdateCardProps {
  version?: string
  info?: any
  autoCheck?: boolean
  onAutoCheckChange?: (...args: any[]) => void
  onCheck?: () => any
  managedByStore?: boolean
}

/**
 * 设置 → 关于：当前版本、更新状态、手动检查，以及「启动时自动检查更新」开关。
 * 商店版（managedByStore）只显示版本，按钮打开商店的「下载和更新」。
 */
export default function AppUpdateCard({ version, info, autoCheck, onAutoCheckChange, onCheck, managedByStore = false }: AppUpdateCardProps) {
  const [progress, setProgress] = useState<any>(null)
  useEffect(() => {
    window.electronAPI?.system?.updateStatus?.().then(setProgress)
    return window.electronAPI?.system?.onUpdateStatus?.(setProgress)
  }, [])
  const status = statusOf(info || {}, managedByStore, progress)
  const run = (name) => () => window.electronAPI?.system?.[name]?.().then(setProgress)
  const openDownload = () => window.electronAPI?.system?.openExternal?.(info.downloadUrl)

  return (
    <Box sx={(theme) => ({
      maxWidth: 460, mx: 'auto', mb: 4, textAlign: 'left', borderRadius: '16px',
      bgcolor: theme.custom?.surface?.inset || 'action.hover',
      border: `1px solid ${theme.palette.divider}`,
    })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.75 }}>
        <Box sx={(theme) => {
          const tone = status.color ? theme.palette[status.color].main : theme.palette.text.secondary
          return {
            width: 40, height: 40, borderRadius: '12px', flexShrink: 0,
            display: 'grid', placeItems: 'center',
            color: tone, bgcolor: alpha(tone, theme.palette.mode === 'dark' ? 0.18 : 0.1),
            transition: 'background-color 200ms ease, color 200ms ease',
          }
        }}>
          {status.key === 'checking'
            ? <CircularProgress size={18} thickness={5} color="inherit" />
            : <status.Icon sx={{ fontSize: 22 }} />}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 15, fontWeight: 650, lineHeight: 1.35 }}>
            Flota {version ? `v${version}` : ''}
          </Typography>
          <Typography sx={{ fontSize: 12.5, mt: 0.125, lineHeight: 1.45, color: status.key === 'update' ? 'primary.main' : 'text.secondary' }}>
            {status.text}
          </Typography>
        </Box>
        {status.key === 'store' ? (
          <Button variant="outlined" size="small" sx={{ flexShrink: 0 }}
            onClick={() => window.electronAPI?.system?.openSystemPage?.('store-updates')}>{tr('打开商店')}</Button>
        ) : status.key === 'downloading' ? (
          <Button variant="outlined" size="small" onClick={run('cancelUpdate')} sx={{ flexShrink: 0 }}>{tr('暂停')}</Button>
        ) : status.key === 'ready' ? (
          <Button variant="contained" size="small" disableElevation onClick={run('installUpdate')} sx={{ flexShrink: 0 }}>
            {progress.mode === 'open' ? tr('退出并安装') : tr('重启并更新')}
          </Button>
        ) : status.key === 'failed' ? (
          <Box sx={{ display: 'flex', gap: 1, flexShrink: 0 }}>
            <Button size="small" onClick={openDownload}>{tr('浏览器下载')}</Button>
            <Button variant="outlined" size="small" onClick={run('downloadUpdate')}>{tr('重试')}</Button>
          </Box>
        ) : status.key === 'update' && info.installable ? (
          <Button variant="contained" size="small" disableElevation startIcon={<DownloadRounded />}
            onClick={run('downloadUpdate')} sx={{ flexShrink: 0 }}>{tr('下载更新')}</Button>
        ) : status.key === 'update' ? (
          <Button variant="contained" size="small" disableElevation startIcon={<DownloadRounded />}
            onClick={openDownload} sx={{ flexShrink: 0 }}>{tr('前往下载')}</Button>
        ) : (
          <Button variant="outlined" size="small" disabled={status.key === 'checking'}
            onClick={onCheck} sx={{ flexShrink: 0 }}>
            {status.key === 'error' ? tr('重试') : tr('检查更新')}
          </Button>
        )}
      </Box>
      {status.key === 'downloading' && (
        <LinearProgress variant="determinate" aria-label={tr('下载更新')}
          value={progress.total ? progress.received / progress.total * 100 : 0} sx={{ mx: 2, mb: 1.75, borderRadius: 2 }} />
      )}
      {!managedByStore && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 2, py: 1.25, borderTop: 1, borderColor: 'divider' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 13.5, fontWeight: 500 }}>{tr('启动时自动检查更新')}</Typography>
          </Box>
          <Switch checked={autoCheck} onChange={(event) => onAutoCheckChange(event.target.checked)}
            inputProps={{ 'aria-label': tr('启动时自动检查更新') }} />
        </Box>
      )}
    </Box>
  )
}
