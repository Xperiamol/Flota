import { tr, locale } from '../../utils/tr.ts'
import { requireSyncSuccess } from '../../utils/syncResult'
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  Typography,
  Button,
  TextField,
  Switch,
  FormControlLabel,
  Alert,
  AlertTitle,
  Stack,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Radio,
  RadioGroup,
  Stepper,
  Step,
  StepLabel,
  Avatar,
  IconButton,
  Chip,
  Divider,
  Collapse,
  Tooltip,
  CircularProgress,
  LinearProgress,
  Link as MuiLink,
  Paper,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Delete as DeleteIcon,
  CloudDone as CloudDoneIcon,
  CloudOff as CloudOffIcon,
  CloudSync as CloudSyncIcon,
  CloudQueue as CloudQueueIcon,
  ErrorOutline as ErrorOutlineIcon,
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
  CheckCircle as CheckCircleIcon,
  HelpOutline as HelpOutlineIcon,
  PlayArrow as PlayArrowIcon,
  Logout as LogoutIcon,
} from '../common/AppIcons';
import SetupGuide, { SetupGuideButton } from '../settings/SetupGuide';
import { nutstoreGuide } from '../settings/setupGuides';
import { spacing } from '../../styles/commonStyles';
import { useError } from '../common/ErrorProvider';
import { NUTSTORE_BASE_URL, isNutstoreUrl, getWebdavServerLabel } from './webdavProvider';
import ConnectPhoneCard from './ConnectPhoneCard';

const DEFAULT_BASE_URL = NUTSTORE_BASE_URL;
const DEFAULT_ROOT_PATH = '/Flota/';
const NUTSTORE_HELP_URL = 'https://help.jianguoyun.com/?p=2064';

const SYNC_INTERVAL_OPTIONS = [
  { value: 1, label: tr('每 1 分钟') },
  { value: 5, label: tr('每 5 分钟') },
  { value: 10, label: tr('每 10 分钟') },
  { value: 30, label: tr('每 30 分钟') },
  { value: 60, label: tr('每 1 小时') },
];

const NUTSTORE_ERROR_HINTS = {
  auth: {
    title: tr('账号或应用密码不正确'),
    advice: tr('请确认坚果云用户名（邮箱）正确，且使用的是「应用密码」而不是登录密码。'),
  },
  network: {
    title: tr('无法连接到坚果云'),
    advice: tr('请检查网络连接，必要时尝试切换到代理或更稳定的网络。'),
  },
  quota: {
    title: tr('坚果云空间不足'),
    advice: tr('请前往坚果云释放空间，或升级套餐后再试。'),
  },
  server: {
    title: tr('坚果云服务暂时不可用'),
    advice: tr('稍后再试一次；若长时间无响应可以查看坚果云官方状态页。'),
  },
};

const WEBDAV_ERROR_HINTS = {
  auth: {
    title: tr('用户名或密码不正确'),
    advice: tr('请核对 WebDAV 服务端配置里的用户名和密码。'),
  },
  network: {
    title: tr('无法连接到 WebDAV 服务器'),
    advice: tr('请检查网络，以及 WebDAV 地址、域名解析和 HTTPS 证书是否正常。'),
  },
  quota: {
    title: tr('WebDAV 服务器空间不足'),
    advice: tr('请清理服务器磁盘空间后再试。'),
  },
  server: {
    title: tr('WebDAV 服务器暂时不可用'),
    advice: tr('稍后再试；自建服务器请确认 WebDAV 服务和反向代理都在正常运行。'),
  },
};

const UNKNOWN_ERROR_HINT = {
  title: tr('同步失败'),
  advice: tr('请稍后重试。如果问题持续存在，可点击「测试连接」获取更详细的诊断信息。'),
};

const getErrorHint = (category, baseUrl) => {
  const hints = isNutstoreUrl(baseUrl) ? NUTSTORE_ERROR_HINTS : WEBDAV_ERROR_HINTS;
  return hints[category] || UNKNOWN_ERROR_HINT;
};

const createEmptyDraft = () => ({
  username: '',
  password: '',
  baseUrl: DEFAULT_BASE_URL,
  rootPath: DEFAULT_ROOT_PATH,
});

const buildConfigPayload = (draft, hasSavedPassword) => {
  const payload: { username: any; baseUrl: any; rootPath: any; password?: any } = {
    username: draft.username,
    baseUrl: draft.baseUrl,
    rootPath: draft.rootPath,
  };

  // 密码框为空且已有保存密码时，省略 password 字段，让后端复用已保存凭据。
  // 只有用户显式输入新密码时，才更新保存的应用密码。
  if (draft.password || !hasSavedPassword) {
    payload.password = draft.password;
  }

  return payload;
};

const formatRelativeTime = (timestamp) => {
  if (!timestamp) return tr('从未同步');
  const diff = Date.now() - timestamp;
  if (diff < 0) return tr('刚刚');
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return tr('刚刚');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return tr('{0} 分钟前', minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tr('{0} 小时前', hours);
  const days = Math.floor(hours / 24);
  if (days < 30) return tr('{0} 天前', days);
  return new Date(timestamp).toLocaleString(locale());
};

const formatCountdown = (timestamp) => {
  if (!timestamp) return null;
  const diff = timestamp - Date.now();
  if (diff <= 0) return tr('即将同步');
  const minutes = Math.ceil(diff / 60000);
  if (minutes < 60) return tr('约 {0} 分钟后', minutes);
  const hours = Math.ceil(minutes / 60);
  return tr('约 {0} 小时后', hours);
};

const initialOf = (name) => {
  if (!name) return '?';
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed[0].toUpperCase();
};

/* =========================================================
 * 顶部状态卡片
 * ========================================================= */
const StatusHero = ({ syncStatus, syncing, onSyncNow }) => {
  const isEnabled = !!syncStatus?.enabled;
  const isError = syncStatus?.status === 'error' || !!syncStatus?.lastError;
  const lastSyncTime = syncStatus?.lastSyncTime;

  let palette = 'info';
  let Icon = CloudQueueIcon;
  let title = tr('尚未连接同步服务');
  let subtitle = tr('配置 WebDAV 账户后即可在多端同步笔记、图片、待办与设置。');

  if (syncing) {
    palette = 'info';
    Icon = CloudSyncIcon;
    title = tr('正在同步…');
    subtitle = tr('请保持网络畅通，过程中可继续编辑笔记。');
  } else if (isError && isEnabled) {
    palette = 'error';
    Icon = ErrorOutlineIcon;
    title = tr('上次同步未成功');
    subtitle = syncStatus?.lastError || tr('请查看下方错误说明并重试。');
  } else if (isEnabled) {
    palette = 'success';
    Icon = CloudDoneIcon;
    title = tr('同步已启用');
    subtitle = tr('上次同步：{0}', formatRelativeTime(lastSyncTime));
  } else if (syncStatus?.accountConfigured) {
    palette = 'warning';
    Icon = CloudOffIcon;
    title = tr('同步已停用');
    subtitle = tr('账户和应用密码已保存；当前不会自动同步，也不能手动同步。');
  }

  const bg = {
    info: 'rgba(33, 150, 243, 0.08)',
    success: 'rgba(46, 125, 50, 0.10)',
    warning: 'rgba(237, 108, 2, 0.10)',
    error: 'rgba(211, 47, 47, 0.10)',
  }[palette];

  const fg = {
    info: 'info.main',
    success: 'success.main',
    warning: 'warning.main',
    error: 'error.main',
  }[palette];

  return (
    <Paper
      elevation={0}
      sx={{
        p: 2.5,
        mb: 2,
        borderRadius: 1.5,
        bgcolor: bg,
        border: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
        <Avatar sx={{ bgcolor: fg, width: 44, height: 44 }}>
          <Icon />
        </Avatar>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {subtitle}
          </Typography>
          {isEnabled && syncStatus?.config?.autoSync && syncStatus?.nextAutoSyncTime ? (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>{tr('下次自动同步：')}{formatCountdown(syncStatus.nextAutoSyncTime) || '—'}
            </Typography>
          ) : null}
        </Box>
        {isEnabled && (
          <Button
            variant="contained"
            size="small"
            startIcon={syncing ? <CircularProgress color="inherit" size={14} /> : <RefreshIcon />}
            onClick={onSyncNow}
            disabled={syncing}
            sx={{ alignSelf: 'center' }}
          >
            {syncing ? tr('同步中') : tr('立即同步')}
          </Button>
        )}
      </Box>
      {syncing && (
        <LinearProgress sx={{ mt: 1.5, borderRadius: 1 }} />
      )}
    </Paper>
  );
};

/* =========================================================
 * 错误指引
 * ========================================================= */
const ErrorGuide = ({ syncStatus, onRetry }) => {
  if (!syncStatus?.lastError) return null;
  const hint = getErrorHint(syncStatus.lastErrorCategory, syncStatus.config?.baseUrl || DEFAULT_BASE_URL);

  return (
    <Alert
      severity="error"
      sx={{ mb: 2 }}
      action={
        <Button color="inherit" size="small" onClick={onRetry}>{tr('重试同步')}</Button>
      }
    >
      <AlertTitle>{hint.title}</AlertTitle>
      <Typography variant="body2" sx={{ mb: 0.5 }}>
        {hint.advice}
      </Typography>
      <Typography variant="caption" color="text.secondary">{tr('详情：{0}', syncStatus.lastError)}</Typography>
    </Alert>
  );
};

/* =========================================================
 * 空态：尚未配置任何账户
 * ========================================================= */
const EmptyState = ({ onStart }) => (
  <Paper
    elevation={0}
    sx={{
      p: 4,
      textAlign: 'center',
      borderRadius: 1.5,
      border: '1px dashed',
      borderColor: 'divider',
    }}
  >
    <Avatar
      sx={{
        width: 56,
        height: 56,
        bgcolor: 'primary.main',
        mx: 'auto',
        mb: 2,
      }}
    >
      <CloudQueueIcon fontSize="large" />
    </Avatar>
    <Typography variant="h6" sx={{ mb: 1 }}>{tr('连接云端，开始多端同步')}</Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 3, maxWidth: 420, mx: 'auto' }}>{tr('通过 WebDAV 协议，把你的笔记、图片、设置和待办保存到坚果云或你自己的服务器， 并在所有设备上保持一致。')}</Typography>
    <Button variant="contained" size="large" startIcon={<PlayArrowIcon />} onClick={onStart}>{tr('开始配置')}</Button>
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>{tr('使用坚果云？')}{' '}
      <MuiLink
        href={NUTSTORE_HELP_URL}
        target="_blank"
        rel="noopener noreferrer"
        underline="hover"
      >{tr('查看如何生成应用密码')}</MuiLink>
    </Typography>
  </Paper>
);

/* =========================================================
 * 引导式 Setup Wizard
 * ========================================================= */
const SetupWizard = ({
  draft,
  setDraft,
  testing,
  saving,
  testResult,
  switching,
  onTest,
  onFinish,
  onCancel,
}) => {
  const [activeStep, setActiveStep] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  // 第一次配置时直接展开；切换账号的人已经配过一次
  const [guideOpen, setGuideOpen] = useState(!switching);
  // 服务商只决定填哪些字段和文案；真正保存的始终是 draft.baseUrl
  const [provider, setProvider] = useState(() => (isNutstoreUrl(draft.baseUrl) ? 'nutstore' : 'custom'));
  const isNutstore = provider === 'nutstore';
  const baseUrlValid = /^https?:\/\/[^/\s]+/i.test(draft.baseUrl.trim());
  const insecureUrl = /^http:\/\//i.test(draft.baseUrl.trim());

  const handleProviderChange = (next) => {
    setProvider(next);
    setDraft((d) => {
      if (next === 'nutstore') return { ...d, baseUrl: DEFAULT_BASE_URL };
      // 从坚果云切过来时清空地址，避免带着坚果云地址去测自建账号
      return isNutstoreUrl(d.baseUrl) ? { ...d, baseUrl: '' } : d;
    });
  };

  // 当外部 onFinish 失败把 testResult 置为 error 时，回退到「验证连接」步
  useEffect(() => {
    if (testResult?.type === 'error' && activeStep === 2) {
      setActiveStep(1);
    }
  }, [testResult, activeStep]);

  const steps = [tr('填写账户信息'), tr('验证连接'), tr('启用同步')];

  const goNext = () => setActiveStep((s) => Math.min(s + 1, steps.length - 1));
  const goBack = () => setActiveStep((s) => Math.max(s - 1, 0));

  // 必须显式输入用户名 + 密码（不再有"已保存密码"的隐式兜底）
  const canNextFromAccount =
    !!draft.username.trim() && !!draft.password && baseUrlValid;

  const handleTest = async () => {
    const ok = await onTest();
    if (ok) {
      setActiveStep(2);
    }
  };

  return (
    <Paper
      elevation={0}
      sx={{ p: 3, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}
    >
      <Stepper activeStep={activeStep} sx={{ mb: 3 }}>
        {steps.map((label) => (
          <Step key={label}>
            <StepLabel>{label}</StepLabel>
          </Step>
        ))}
      </Stepper>

      {activeStep === 0 && (
        <Stack spacing={2}>
          <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <FormControl size="small">
            <RadioGroup
              row
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value)}
            >
              <FormControlLabel value="nutstore" control={<Radio size="small" />} label={tr('坚果云')} />
              <FormControlLabel value="custom" control={<Radio size="small" />} label={tr('自建或其他 WebDAV')} />
            </RadioGroup>
          </FormControl>
          {isNutstore && <SetupGuideButton open={guideOpen} onToggle={() => setGuideOpen((open) => !open)} />}
          </Box>
          {isNutstore ? (
            <SetupGuide guide={nutstoreGuide()} open={guideOpen} />
          ) : (
            <>
              <TextField
                fullWidth
                autoFocus
                label={tr('WebDAV 地址')}
                value={draft.baseUrl}
                onChange={(e) => setDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                placeholder="https://example.com/dav"
                helperText={insecureUrl ? tr('http 会明文传输密码，建议用 https') : ''}
                error={!!draft.baseUrl.trim() && !baseUrlValid}
                size="small"
              />
            </>
          )}
          <TextField
            fullWidth
            autoFocus={isNutstore}
            label={isNutstore ? tr('坚果云账号（邮箱）') : tr('用户名')}
            value={draft.username}
            onChange={(e) => setDraft((d) => ({ ...d, username: e.target.value }))}
            placeholder={isNutstore ? 'example@domain.com' : ''}
            size="small"
          />
          <TextField
            fullWidth
            label={isNutstore ? tr('应用密码') : tr('密码')}
            type={showPassword ? 'text' : 'password'}
            value={draft.password}
            onChange={(e) => setDraft((d) => ({ ...d, password: e.target.value }))}
            placeholder={isNutstore ? tr('坚果云生成的应用密码') : ''}
            helperText={isNutstore
              ? tr('首次配置或更换账号时需要输入完整的坚果云应用密码')
              : tr('首次配置或更换账号时需要输入完整的密码')}
            size="small"
            slotProps={{
              input: {
              endAdornment: (
                <IconButton size="small" onClick={() => setShowPassword((v) => !v)}>
                  {showPassword ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                </IconButton>
              ),
              },
            }}
          />
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
            <Button onClick={onCancel}>{tr('取消')}</Button>
            <Button variant="contained" onClick={goNext} disabled={!canNextFromAccount}>{tr('下一步')}</Button>
          </Box>
        </Stack>
      )}

      {activeStep === 1 && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">{tr('我们会用刚才填写的信息访问一次')}{isNutstore ? tr('你的坚果云') : tr('WebDAV 服务器')}{tr('，确认账户可以正常连接。 此过程不会修改任何数据。')}</Typography>
          <Box sx={{ p: 2, borderRadius: 1, bgcolor: 'action.hover' }}>
            <Stack spacing={0.5}>
              <Typography variant="caption" color="text.secondary">{tr('将测试以下连接：')}</Typography>
              <Typography variant="body2"><strong>{tr('账号：')}</strong>{draft.username}</Typography>
              <Typography variant="body2"><strong>{tr('WebDAV：')}</strong>{draft.baseUrl}</Typography>
              <Typography variant="body2"><strong>{tr('目录：')}</strong>{draft.rootPath}</Typography>
            </Stack>
          </Box>
          {testResult?.type === 'success' && (
            <Alert severity="success" icon={<CheckCircleIcon />}>{tr('连接成功！正在为你跳转到「启用同步」步骤…')}</Alert>
          )}
          {testResult?.type === 'error' && (
            <Alert severity="error">
              {testResult.text}
              <Box sx={{ mt: 1 }}>
                <Typography variant="caption" color="text.secondary">
                  {isNutstore
                    ? tr('如果你已确认账号和应用密码无误但仍然失败，可能是之前残留的错误配置在干扰，请返回上一步重新填写完整的密码。')
                    : tr('请检查地址、用户名和密码。')}
                </Typography>
              </Box>
            </Alert>
          )}
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Button onClick={goBack}>{tr('上一步')}</Button>
            <Button
              variant="contained"
              onClick={handleTest}
              disabled={testing || !canNextFromAccount}
              startIcon={testing ? <CircularProgress size={14} /> : null}
            >
              {testing ? tr('测试中…') : (testResult?.type === 'error' ? tr('重新测试连接') : tr('测试连接并继续'))}
            </Button>
          </Box>
        </Stack>
      )}

      {activeStep === 2 && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {switching
              ? tr('切换后会立即做一次完整同步。')
              : tr('一切就绪！点击下方按钮启用同步，Flota 会立即执行一次首轮同步，随后保持自动同步。')}
          </Typography>
          <Alert severity="info">
            {switching
              ? tr('首轮同步可能需要较长时间。')
              : tr('首轮同步可能需要较长时间，具体取决于你的笔记和图片数量。')}
          </Alert>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Button onClick={goBack}>{tr('上一步')}</Button>
            <Button
              variant="contained"
              onClick={onFinish}
              disabled={saving}
              startIcon={saving ? <CircularProgress size={14} /> : <CloudDoneIcon />}
            >
              {saving ? (switching ? tr('切换中…') : tr('启用中…')) : (switching ? tr('切换并同步') : tr('启用同步'))}
            </Button>
          </Box>
        </Stack>
      )}
    </Paper>
  );
};

/* =========================================================
 * 已配置后的管理视图
 * ========================================================= */
const ManageView = ({
  syncStatus,
  draft,
  setDraft,
  loading,
  testing,
  syncing,
  cleaningImages,
  retentionDays,
  setRetentionDays,
  advancedMessage,
  handlers,
  showAdvanced,
  setShowAdvanced,
  showDanger,
  setShowDanger,
}) => {
  const isEnabled = !!syncStatus?.enabled;
  const username = syncStatus?.config?.username || draft.username;
  const hasSavedPassword = !!syncStatus?.config?.hasSavedPassword;
  const autoSync = !!syncStatus?.config?.autoSync;
  const intervalMinutes = Math.round(syncStatus?.config?.autoSyncInterval || 5);
  const savedBaseUrl = syncStatus?.config?.baseUrl || DEFAULT_BASE_URL;
  const savedIsNutstore = isNutstoreUrl(savedBaseUrl);
  const savedRootPath = syncStatus?.config?.rootPath || DEFAULT_ROOT_PATH;
  const hasAdvancedChanges = draft.baseUrl !== savedBaseUrl || draft.rootPath !== savedRootPath || !!draft.password;
  const saveAdvancedIfChanged = () => {
    if (hasAdvancedChanges) handlers.onSave();
  };

  return (
    <Stack spacing={2}>
      {/* 账户卡片 */}
      <Paper
        elevation={0}
        sx={{ p: 2, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Avatar sx={{ bgcolor: 'primary.main', width: 44, height: 44 }}>
            {initialOf(username)}
          </Avatar>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }} noWrap>
                {username || tr('未命名账户')}
              </Typography>
              <Chip
                size="small"
                label={isEnabled ? tr('同步运行中') : tr('同步已停用')}
                color={isEnabled ? 'success' : 'default'}
                variant={isEnabled ? 'filled' : 'outlined'}
              />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {syncStatus?.config?.baseUrl || DEFAULT_BASE_URL}
            </Typography>
          </Box>
          {isEnabled ? (
            <Button
              size="small"
              variant="outlined"
              onClick={handlers.onDisable}
              disabled={loading}
            >{tr('停用同步')}</Button>
          ) : (
            <Button
              size="small"
              variant="contained"
              onClick={handlers.onEnable}
              disabled={loading}
            >{tr('恢复同步')}</Button>
          )}
          <Tooltip title={tr('断开账户')}>
            <IconButton onClick={handlers.onDisconnect} disabled={loading}>
              <LogoutIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      </Paper>

      {/* 连接手机：扫码把同步账号带到手机版（单独的设置项） */}
      <ConnectPhoneCard />

      {/* 自动同步 */}
      <Paper
        elevation={0}
        sx={{ p: 2, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}
      >
        <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>{tr('自动同步')}</Typography>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
            px: 0.5,
            py: 0.25,
          }}
        >
          <Box sx={{ flex: 1, minWidth: 0, pr: 1 }}>
            <Typography variant="body2">{tr('在后台定时同步')}</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
              {isEnabled ? tr('应用运行时按指定间隔自动同步') : tr('同步停用时不会后台同步')}
            </Typography>
          </Box>
          <Switch
            checked={autoSync}
            onChange={(e) => handlers.onToggleAutoSync(e.target.checked)}
            disabled={!isEnabled}
          />
        </Box>
        <Collapse in={autoSync && isEnabled}>
          <FormControl size="small" sx={{ mt: 2, minWidth: 200, ml: 0.5 }}>
            <InputLabel>{tr('同步频率')}</InputLabel>
            <Select
              value={intervalMinutes}
              label={tr('同步频率')}
              onChange={(e) => handlers.onSetInterval(Number(e.target.value))}
            >
              {SYNC_INTERVAL_OPTIONS.map((opt) => (
                <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
              ))}
            </Select>
          </FormControl>
        </Collapse>
      </Paper>

      {/* 维护 */}
      {isEnabled && (
        <Paper
          elevation={0}
          sx={{ p: 2, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}
        >
          <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>{tr('存储维护')}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{tr('清理云端中已不再被任何笔记引用的图片，释放空间。')}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
            <FormControl size="small">
              <RadioGroup
                row
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
              >
                <FormControlLabel value={0} control={<Radio size="small" />} label={tr('全部')} />
                <FormControlLabel value={7} control={<Radio size="small" />} label={tr('超过 7 天')} />
                <FormControlLabel value={30} control={<Radio size="small" />} label={tr('超过 30 天')} />
                <FormControlLabel value={90} control={<Radio size="small" />} label={tr('超过 90 天')} />
              </RadioGroup>
            </FormControl>
            <Button
              variant="outlined"
              size="small"
              onClick={handlers.onCleanup}
              disabled={syncing || cleaningImages}
              startIcon={cleaningImages ? <CircularProgress size={14} /> : <DeleteIcon />}
            >{tr('清理未引用图片')}</Button>
          </Box>
        </Paper>
      )}

      {/* 高级 */}
      <Paper
        elevation={0}
        sx={{ borderRadius: 1.5, border: '1px solid', borderColor: 'divider', overflow: 'hidden' }}
      >
        <Box
          onClick={() => setShowAdvanced((v) => !v)}
          sx={{
            p: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            '&:hover': { bgcolor: 'action.hover' },
          }}
        >
          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>{tr('高级设置')}</Typography>
            <Typography variant="caption" color="text.secondary">{tr('更换服务器或账号、修改远程目录或更新密码')}</Typography>
          </Box>
          {showAdvanced ? <ExpandLessIcon /> : <ExpandMoreIcon />}
        </Box>
        <Collapse in={showAdvanced}>
          <Divider />
          <Box sx={{ p: 2 }}>
            <Stack spacing={2}>
              {advancedMessage && (
                <Alert severity={advancedMessage.type}>
                  {advancedMessage.text}
                </Alert>
              )}
              <TextField
                fullWidth
                size="small"
                label={tr('WebDAV 地址')}
                value={draft.baseUrl}
                onChange={(e) => setDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                onBlur={saveAdvancedIfChanged}
                helperText={tr('离开输入框后保存')}
              />
              <TextField
                fullWidth
                size="small"
                label={tr('远程根目录')}
                value={draft.rootPath}
                onChange={(e) => setDraft((d) => ({ ...d, rootPath: e.target.value }))}
                onBlur={saveAdvancedIfChanged}
                helperText={tr('同步数据保存在 WebDAV 的哪个目录下，修改后会自动保存')}
              />
              <TextField
                fullWidth
                size="small"
                type="password"
                label={savedIsNutstore ? tr('更新应用密码') : tr('更新密码')}
                value={draft.password}
                onChange={(e) => setDraft((d) => ({ ...d, password: e.target.value }))}
                onBlur={saveAdvancedIfChanged}
                placeholder={hasSavedPassword ? tr('留空表示继续使用已保存密码') : tr('请输入完整的密码')}
                helperText={hasSavedPassword
                  ? tr('留空不会清除旧密码；输入新密码并离开输入框后自动更新。')
                  : (savedIsNutstore ? tr('首次配置必须填写完整的坚果云应用密码。') : tr('首次配置必须填写完整的密码。'))}
              />
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Button size="small" variant="outlined" onClick={handlers.onTest} disabled={loading || testing}>
                  {testing ? tr('测试中…') : tr('测试连接')}
                </Button>
                <Button size="small" variant="outlined" onClick={handlers.onSwitch} disabled={loading || syncing}>{tr('更换服务器或账号')}</Button>
              </Stack>
            </Stack>
          </Box>
        </Collapse>
      </Paper>

      {/* 危险区 */}
      <Paper
        elevation={0}
        sx={{ borderRadius: 1.5, border: '1px solid', borderColor: 'error.light', overflow: 'hidden' }}
      >
        <Box
          onClick={() => setShowDanger((v) => !v)}
          sx={{
            p: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            '&:hover': { bgcolor: 'action.hover' },
          }}
        >
          <Box>
            <Typography variant="subtitle2" color="error" sx={{ fontWeight: 600 }}>{tr('危险操作')}</Typography>
            <Typography variant="caption" color="text.secondary">{tr('这些操作不可恢复，请谨慎使用')}</Typography>
          </Box>
          {showDanger ? <ExpandLessIcon /> : <ExpandMoreIcon />}
        </Box>
        <Collapse in={showDanger}>
          <Divider />
          <Box sx={{ p: 2 }}>
            <Stack spacing={1.5}>
              {isEnabled && (
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
                  <Box>
                    <Typography variant="body2">{tr('全量检查同步')}</Typography>
                    <Typography variant="caption" color="text.secondary">{tr('仅用于修复 manifest 异常，不代表“本机覆盖云端”或“云端覆盖本机”')}</Typography>
                  </Box>
                  <Button
                    variant="outlined"
                    size="small"
                    color="warning"
                    onClick={handlers.onForceFull}
                    disabled={syncing}
                  >{tr('检查')}</Button>
                </Box>
              )}
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
                <Box>
                  <Typography variant="body2">{tr('清除所有同步配置和缓存')}</Typography>
                  <Typography variant="caption" color="text.secondary">{tr('将本地保存的账户、密码和同步缓存全部清空')}</Typography>
                </Box>
                <Button
                  variant="outlined"
                  size="small"
                  color="error"
                  onClick={handlers.onClearAll}
                  disabled={loading}
                >{tr('清除')}</Button>
              </Box>
            </Stack>
          </Box>
        </Collapse>
      </Paper>
    </Stack>
  );
};

/* =========================================================
 * 主组件
 * ========================================================= */
const NutcloudSyncSettings = () => {
  const { showError } = useError();

  // 远端状态
  const [syncStatus, setSyncStatus] = useState(null);

  // 草稿（用户输入）
  const [draft, setDraft] = useState(createEmptyDraft());

  // UI 状态
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cleaningImages, setCleaningImages] = useState(false);
  const [message, setMessage] = useState(null);
  const [testResult, setTestResult] = useState(null);

  // 视图模式：auto | setup | switch（已配置时更换服务器或账号，复用 setup 向导）
  const [viewMode, setViewMode] = useState('auto');

  // 折叠区
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showDanger, setShowDanger] = useState(false);

  // 维护
  const [retentionDays, setRetentionDays] = useState(30);

  // 各种确认弹窗
  const [showCleanupDialog, setShowCleanupDialog] = useState(false);
  const [showDisconnectDialog, setShowDisconnectDialog] = useState(false);
  const [forceFullSyncDialog, setForceFullSyncDialog] = useState(false);
  const [clearAllDialog, setClearAllDialog] = useState(false);
  const [cleanupStats, setCleanupStats] = useState({ orphanedCount: 0, totalSizeMB: 0 });

  const accountConfigured = !!syncStatus?.accountConfigured;

  const stage = useMemo(() => {
    if (viewMode === 'setup' || viewMode === 'switch') return 'SETUP';
    if (!accountConfigured) return 'EMPTY';
    return 'MANAGE';
  }, [viewMode, accountConfigured]);

  /* ------------- 数据加载 ------------- */
  const loadStatus = useCallback(async ({ keepPassword = false } = {}) => {
    try {
      const status = await window.electronAPI.sync.getConfig();
      setSyncStatus(status);
      setDraft((prev) => ({
        username: status?.config?.username || '',
        password: keepPassword ? prev.password : '',
        baseUrl: status?.config?.baseUrl || DEFAULT_BASE_URL,
        rootPath: status?.config?.rootPath || DEFAULT_ROOT_PATH,
      }));
    } catch (error) {
      console.error('加载同步状态失败:', error);
      showError(error, tr('加载同步状态失败'));
    }
  }, [showError]);

  useEffect(() => {
    loadStatus();
    const unsubs = [
      window.electronAPI.sync.onSyncStart?.(() => {
        setSyncing(true);
        loadStatus({ keepPassword: true });
      }),
      window.electronAPI.sync.onSyncComplete?.(() => {
        setSyncing(false);
        loadStatus({ keepPassword: true });
      }),
      window.electronAPI.sync.onSyncError?.(() => {
        setSyncing(false);
        loadStatus({ keepPassword: true });
      }),
    ].filter(Boolean);
    return () => unsubs.forEach((u) => u());
  }, [loadStatus]);

  /* ------------- 校验 ------------- */
  const hasSavedPassword = !!syncStatus?.config?.hasSavedPassword;
  const canReuseSavedPassword = hasSavedPassword &&
    draft.username.trim() === (syncStatus?.config?.username || '').trim();
  const advancedMessage = stage === 'MANAGE' && showAdvanced
    ? (
      message?.scope === 'advanced'
        ? message
        : testResult
          ? { ...testResult, scope: 'advanced' }
          : null
    )
    : null;

  const ensureFormValid = ({ allowSavedPassword = false } = {}) => {
    if (!draft.username.trim()) {
      setMessage({ type: 'error', text: tr('请填写账号') });
      return false;
    }
    if (!draft.password && !(allowSavedPassword && canReuseSavedPassword)) {
      setMessage({ type: 'error', text: tr('请填写完整的密码') });
      return false;
    }
    return true;
  };

  /* ------------- 操作 ------------- */
  const handleTest = async () => {
    if (!draft.username.trim() || (!draft.password && !canReuseSavedPassword)) {
      const nextMessage = { type: 'error', text: tr('请先填写账号和完整的密码'), scope: 'advanced' };
      setTestResult(nextMessage);
      if (stage === 'MANAGE') setMessage(nextMessage);
      return false;
    }
    setTesting(true);
    setTestResult(null);
    if (stage === 'MANAGE') setMessage(null);
    try {
      await window.electronAPI.sync.testConnection('Flota-v3', buildConfigPayload(draft, canReuseSavedPassword));
      const nextMessage = { type: 'success', text: tr('连接成功'), scope: 'advanced' };
      setTestResult(nextMessage);
      if (stage === 'MANAGE') setMessage(nextMessage);
      return true;
    } catch (error) {
      const nextMessage = { type: 'error', text: tr('连接失败：{0}', error.message), scope: 'advanced' };
      setTestResult(nextMessage);
      if (stage === 'MANAGE') setMessage(nextMessage);
      return false;
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!ensureFormValid({ allowSavedPassword: true })) return;
    setLoading(true);
    setMessage(null);
    setTestResult(null);
    try {
      await window.electronAPI.sync.saveConfig(buildConfigPayload(draft, canReuseSavedPassword));
      setMessage({ type: 'success', text: tr('账户已保存'), scope: 'advanced' });
      await loadStatus();
    } catch (error) {
      setMessage({ type: 'error', text: tr('保存失败：{0}', error.message), scope: 'advanced' });
    } finally {
      setLoading(false);
    }
  };

  const handleEnable = async () => {
    if (!ensureFormValid({ allowSavedPassword: true })) return;
    const switching = viewMode === 'switch';
    setSaving(true);
    setLoading(true);
    setMessage(null);
    try {
      await window.electronAPI.sync.switchService('Flota-v3', buildConfigPayload(draft, canReuseSavedPassword));
      setMessage({
        type: 'success',
        text: switching ? tr('已切换到 {0}', getWebdavServerLabel(draft.baseUrl)) : tr('同步已启用'),
      });
      setViewMode('auto');
      setTestResult(null);
      await loadStatus();
    } catch (error) {
      setMessage({ type: 'error', text: tr('{0}失败：{1}', switching ? tr('切换') : tr('恢复'), error.message) });
      // 恢复过程中失败（多半是密码错），把测试结果重置为错误，让 wizard 回到验证步骤
      setTestResult({ type: 'error', text: tr('连接被拒绝：{0}', error.message) });
    } finally {
      setSaving(false);
      setLoading(false);
    }
  };

  // 更换服务器或账号：带着当前地址和用户名进入向导，密码必须重新填写
  const handleStartSwitch = () => {
    setDraft((d) => ({ ...d, password: '' }));
    setMessage(null);
    setTestResult(null);
    setViewMode('switch');
  };

  const handleDisable = async () => {
    setLoading(true);
    setMessage(null);
    try {
      await window.electronAPI.sync.disable();
      setMessage({ type: 'success', text: tr('同步已停用，账户和应用密码仍会保留') });
      await loadStatus();
    } catch (error) {
      setMessage({ type: 'error', text: tr('停用失败：{0}', error.message) });
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    setShowDisconnectDialog(false);
    setLoading(true);
    setMessage(null);
    try {
      if (syncStatus?.enabled) {
        await window.electronAPI.sync.disable();
      }
      await window.electronAPI.sync.disconnect();
      setMessage({ type: 'success', text: tr('账户已断开') });
      setSyncStatus(null);
      setDraft(createEmptyDraft());
      setViewMode('auto');
    } catch (error) {
      setMessage({ type: 'error', text: tr('断开失败：{0}', error.message) });
    } finally {
      setLoading(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      const result = await window.electronAPI.sync.manualSync();
      if (result?.offline) {
        setMessage({ type: 'info', text: tr('内容已保存在本机，联网后会自动重试同步') });
        return;
      }
      requireSyncSuccess(result);
      setMessage({
        type: 'success',
        text: tr('同步完成：上传 {0}，下载 {1}，跳过 {2}', result.uploaded || 0, result.downloaded || 0, result.skipped || 0),
      });
      await loadStatus({ keepPassword: true });
    } catch (error) {
      setMessage({ type: 'error', text: tr('同步失败：{0}', error.message) });
    } finally {
      setSyncing(false);
    }
  };

  const confirmForceFullSync = async () => {
    setForceFullSyncDialog(false);
    setSyncing(true);
    setMessage(null);
    try {
      const result = requireSyncSuccess(await window.electronAPI.sync.forceFullSync());
      setMessage({
        type: 'success',
        text: tr('全量检查已完成：上传 {0}', result.uploaded || 0),
      });
      await loadStatus({ keepPassword: true });
    } catch (error) {
      setMessage({ type: 'error', text: tr('全量检查同步失败：{0}', error.message) });
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleAutoSync = async (enabled) => {
    try {
      await window.electronAPI.sync.toggleAutoSync(enabled);
      setMessage({ type: 'success', text: tr('自动同步已{0}', enabled ? tr('启用') : tr('关闭')) });
      await loadStatus({ keepPassword: true });
    } catch (error) {
      setMessage({ type: 'error', text: tr('切换失败：{0}', error.message) });
    }
  };

  const handleSetInterval = async (minutes) => {
    try {
      await window.electronAPI.sync.setAutoSyncInterval(minutes);
      setMessage({ type: 'success', text: tr('同步频率已更新为每 {0} 分钟', minutes) });
      await loadStatus({ keepPassword: true });
    } catch (error) {
      setMessage({ type: 'error', text: tr('设置失败：{0}', error.message) });
    }
  };

  const handleCleanup = async () => {
    if (!window.electronAPI?.sync?.cleanupUnusedImages) {
      setMessage({ type: 'error', text: tr('清理功能不可用') });
      return;
    }
    try {
      setCleaningImages(true);
      const statsResult = await window.electronAPI.sync.getUnusedImagesStats(retentionDays);
      if (!statsResult.success) {
        setMessage({ type: 'error', text: statsResult.error || tr('获取统计信息失败') });
        return;
      }
      const { orphanedCount, totalSizeMB, blocked } = statsResult.data;
      if (blocked) {
        setMessage({ type: 'info', text: tr('你有上锁的笔记或密码箱，应用看不到里面用了哪些图片，为避免误删不会清理') });
        return;
      }
      if (orphanedCount === 0) {
        setMessage({ type: 'info', text: tr('没有需要清理的未引用图片') });
        return;
      }
      setCleanupStats({ orphanedCount, totalSizeMB });
      setShowCleanupDialog(true);
    } catch (error) {
      showError(error, tr('清理图片失败'));
    } finally {
      setCleaningImages(false);
    }
  };

  const handleConfirmCleanup = async () => {
    setShowCleanupDialog(false);
    setCleaningImages(true);
    try {
      const result = await window.electronAPI.sync.cleanupUnusedImages(retentionDays);
      if (result.success) {
        const sizeMB = (result.data.totalSize / 1024 / 1024).toFixed(2);
        setMessage({
          type: 'success',
          text: tr('已清理 {0} 个文件，释放 {1} MB', result.data.deletedCount, sizeMB),
        });
      } else {
        setMessage({ type: 'error', text: result.error || tr('清理失败') });
      }
    } catch (error) {
      showError(error, tr('清理图片失败'));
    } finally {
      setCleaningImages(false);
    }
  };

  const confirmClearAll = async () => {
    setClearAllDialog(false);
    setLoading(true);
    try {
      await window.electronAPI.sync.clearAll();
      setMessage({ type: 'success', text: tr('所有配置和缓存已清除，请重新配置') });
      setSyncStatus(null);
      setDraft(createEmptyDraft());
      setTestResult(null);
      setViewMode('auto');
      // 主动刷新一次，确保 stage 落回 EMPTY
      await loadStatus();
    } catch (error) {
      setMessage({ type: 'error', text: tr('清除失败：{0}', error.message) });
    } finally {
      setLoading(false);
    }
  };

  /* ------------- 渲染 ------------- */
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Box>
          <Typography variant="h6">{tr('WebDAV 同步')}</Typography>
          <Typography variant="caption" color="text.secondary">{tr('坚果云或自建 WebDAV')}</Typography>
        </Box>
        {stage === 'MANAGE' && isNutstoreUrl(syncStatus?.config?.baseUrl || draft.baseUrl) && (
          <Tooltip title={tr('查看坚果云帮助')}>
            <IconButton
              size="small"
              component="a"
              href={NUTSTORE_HELP_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <HelpOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>

      {/* 启用成功后首次同步可能失败，这时不再显示绿色提示 */}
      {message && !(message.type === 'success' && syncStatus?.lastError) && (
        <Alert
          severity={message.type}
          sx={spacing.mb2}
          onClose={() => setMessage(null)}
          action={
            message.type === 'error' && /认证|密码|password|401|403|未授权|凭据|连接失败/i.test(message.text || '') ? (
              <Button
                color="inherit"
                size="small"
                onClick={() => setClearAllDialog(true)}
              >{tr('清除残留配置')}</Button>
            ) : null
          }
        >
          {message.text}
        </Alert>
      )}

      {stage !== 'EMPTY' && stage !== 'SETUP' && (
        <>
          <StatusHero
            syncStatus={syncStatus}
            syncing={syncing || syncStatus?.syncing}
            onSyncNow={handleSyncNow}
          />
          <ErrorGuide syncStatus={syncStatus} onRetry={handleSyncNow} />
        </>
      )}

      {stage === 'EMPTY' && (
        <EmptyState onStart={() => { setViewMode('setup'); setTestResult(null); }} />
      )}

      {stage === 'SETUP' && (
        <>
          {accountConfigured && viewMode === 'setup' && (
            <Alert
              severity="info"
              sx={spacing.mb2}
              action={
                <Button color="inherit" size="small" onClick={() => setClearAllDialog(true)}>{tr('清除残留配置')}</Button>
              }
            >{tr('检测到本地仍保留上次的同步配置（账号：{0}）。 如果要彻底重新配置，请先清除残留。', syncStatus?.config?.username)}</Alert>
          )}
          <SetupWizard
            draft={draft}
            setDraft={setDraft}
            testing={testing}
            saving={saving}
            testResult={testResult}
            switching={viewMode === 'switch'}
            onTest={handleTest}
            onFinish={handleEnable}
            onCancel={() => { setViewMode('auto'); setTestResult(null); loadStatus(); }}
          />
        </>
      )}

      {stage === 'MANAGE' && (
        <ManageView
          syncStatus={syncStatus}
          draft={draft}
          setDraft={setDraft}
          loading={loading}
          syncing={syncing || syncStatus?.syncing}
          cleaningImages={cleaningImages}
          testing={testing}
          retentionDays={retentionDays}
          setRetentionDays={setRetentionDays}
          advancedMessage={advancedMessage}
          showAdvanced={showAdvanced}
          setShowAdvanced={setShowAdvanced}
          showDanger={showDanger}
          setShowDanger={setShowDanger}
          handlers={{
            onEnable: handleEnable,
            onDisable: handleDisable,
            onDisconnect: () => setShowDisconnectDialog(true),
            onSyncNow: handleSyncNow,
            onForceFull: () => setForceFullSyncDialog(true),
            onToggleAutoSync: handleToggleAutoSync,
            onSetInterval: handleSetInterval,
            onCleanup: handleCleanup,
            onTest: handleTest,
            onSave: handleSave,
            onSwitch: handleStartSwitch,
            onClearAll: () => setClearAllDialog(true),
          }}
        />
      )}

      {/* ------------ 弹窗 ------------ */}
      <Dialog open={showCleanupDialog} onClose={() => setShowCleanupDialog(false)}>
        <DialogTitle>{tr('清理未引用图片')}</DialogTitle>
        <DialogContent>
          <Typography>{tr('发现 {0} 个未引用图片，共 {1} MB', cleanupStats.orphanedCount, cleanupStats.totalSizeMB.toFixed(2))}{retentionDays > 0 && tr('，超过 {0} 天未被使用', retentionDays)}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>{tr('此操作不可恢复，确定继续吗？')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowCleanupDialog(false)}>{tr('取消')}</Button>
          <Button onClick={handleConfirmCleanup} variant="contained" color="error">{tr('确认删除')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={forceFullSyncDialog} onClose={() => setForceFullSyncDialog(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{tr('确认全量检查同步')}</DialogTitle>
        <DialogContent>
          <DialogContentText>{tr('将重新读取本地全部正文，并与云端进行比较和同步。保留现有同步基线和云端索引；检查期间的并发修改仍受保护。')}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setForceFullSyncDialog(false)}>{tr('取消')}</Button>
          <Button onClick={confirmForceFullSync} variant="contained" color="warning">{tr('确认检查')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={clearAllDialog} onClose={() => setClearAllDialog(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{tr('确认清除全部配置')}</DialogTitle>
        <DialogContent>
          <DialogContentText>{tr('将清除本地保存的账户、密码和同步缓存，下次需要重新配置。是否继续？')}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setClearAllDialog(false)}>{tr('取消')}</Button>
          <Button onClick={confirmClearAll} variant="contained" color="error">{tr('确认清除')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={showDisconnectDialog} onClose={() => setShowDisconnectDialog(false)}>
        <DialogTitle>{tr('断开同步账户')}</DialogTitle>
        <DialogContent>
          <Typography>{tr('断开后将停止同步并清除已保存的密码。')}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>{tr('本地数据不会受到影响，下次仍可重新配置。')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowDisconnectDialog(false)}>{tr('取消')}</Button>
          <Button onClick={handleConfirmDisconnect} variant="contained" color="error">{tr('确认断开')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default NutcloudSyncSettings;
