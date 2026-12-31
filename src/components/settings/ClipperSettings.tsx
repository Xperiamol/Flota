import { tr, locale } from '../../utils/tr.ts'
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, IconButton, ListItemText, Switch, Tooltip, Typography,
} from '@mui/material';
import TagInput from '../common/TagInput';
import { CheckCircle, DeleteOutline, WifiOff } from '../common/AppIcons';
import ClipperInstallGuide from './ClipperInstallGuide';
import { notifyError, notifySuccess, confirmAction, promptInput } from '../../utils/notify';
import { settingsRowSx, settingsSectionSx, sectionDescriptionSx, sectionTitleSx } from '../../styles/commonStyles';

const formatTime = (value) => (value ? new Date(value).toLocaleString(locale()) : '—');

const Row = ({ primary, secondary, children }) => (
  <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2 })}>
    <ListItemText primary={primary} secondary={secondary} sx={{ minWidth: 0 }}
      slotProps={{ primary: { sx: { fontWeight: 650 } }, secondary: { sx: { wordBreak: 'break-all' } } }} />
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, whiteSpace: 'nowrap' }}>{children}</Box>
  </Box>
);

/**
 * 设置 → 网页剪藏：本地接收服务状态、浏览器扩展配对、剪藏偏好。
 */
export default function ClipperSettings() {
  const [status, setStatus] = useState(null);
  const [pairing, setPairing] = useState(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    const result = await window.electronAPI?.clipper?.status();
    if (result?.success) {
      setStatus(result.data);
      if (result.data.pairing) setPairing(result.data.pairing);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // 配对码倒计时；配对成功后设备列表会变化，定时刷新状态
  useEffect(() => {
    if (!pairing) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
      load();
    }, 2000);
    return () => clearInterval(timer);
  }, [pairing, load]);

  useEffect(() => {
    if (pairing && pairing.expiresAt <= now) setPairing(null);
  }, [pairing, now]);

  const createCode = async () => {
    const result = await window.electronAPI.clipper.createPairingCode();
    if (!result?.success) return notifyError(result?.error || tr('生成配对码失败'));
    setPairing(result.data);
    setNow(Date.now());
  };

  const revoke = async (client) => {
    const ok = await confirmAction({ title: tr('取消配对'), message: tr('取消与「{0}」的配对？该设备需要重新配对才能继续剪藏。', client.name), confirmText: tr('取消配对') });
    if (!ok) return;
    await window.electronAPI.clipper.revokeClient(client.id);
    load();
  };

  const saveSetting = async (patch) => {
    const result = await window.electronAPI.clipper.saveSettings(patch);
    if (!result?.success) return notifyError(result?.error || tr('保存失败'));
    setStatus((current) => ({ ...current, settings: result.data }));
  };

  if (!status) return null;
  const settings = status.settings || {};
  const secondsLeft = pairing ? Math.max(0, Math.round((pairing.expiresAt - now) / 1000)) : 0;

  return (
    <Box>
      <Box sx={settingsSectionSx}>

        {!status.pluginEnabled && (
          <Alert severity="warning" sx={{ mb: 1.5, borderRadius: 2 }}>{tr('“网页剪藏”插件未启用，浏览器扩展暂时无法发送内容。请在插件中心启用它。')}</Alert>
        )}
        <Row
          primary={tr('本地接收服务')}
          secondary={status.running ? tr('运行中 · 127.0.0.1:{0}（只接受本机的浏览器扩展）', status.port) : tr('未启动：端口 47831–47835 可能都被占用')}
        >
          {status.running ? <CheckCircle color="success" /> : <WifiOff color="disabled" />}
        </Row>
      </Box>

      <Box sx={settingsSectionSx}>
        <ClipperInstallGuide
          status={status}
          onPairClick={async () => {
            await createCode();
            document.getElementById('clipper-pairing')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
        />
      </Box>

      <Box sx={settingsSectionSx} id="clipper-pairing">
        <Typography variant="subtitle1" sx={sectionTitleSx}>{tr('配对')}</Typography>
        <Typography variant="caption" sx={{ ...sectionDescriptionSx, mb: 1.5 }}>{tr('在扩展弹窗中输入配对码。配对码 5 分钟内有效，只能使用一次。')}</Typography>
        <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2 })}>
          {pairing ? (
            <>
              <Typography sx={{ fontSize: 30, fontWeight: 700, letterSpacing: 8, fontFamily: 'ui-monospace, Menlo, monospace', color: 'primary.main' }}>
                {pairing.code}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>{tr('{0} 秒后失效', secondsLeft)}</Typography>
              <Button size="small" onClick={createCode}>{tr('重新生成')}</Button>
            </>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>{tr('生成一个配对码，在浏览器扩展中输入完成配对')}</Typography>
              <Button variant="contained" size="small" disabled={!status.running} onClick={createCode}>{tr('生成配对码')}</Button>
            </>
          )}
        </Box>
        {(status.clients || []).map((client) => (
          <Row key={client.id} primary={client.name} secondary={tr('配对于 {0} · 最近使用 {1}', formatTime(client.createdAt), formatTime(client.lastUsedAt))}>
            <Chip size="small" color="success" variant="outlined" label={tr('已配对')} />
            <Tooltip title={tr('取消配对')}>
              <IconButton size="small" onClick={() => revoke(client)}><DeleteOutline fontSize="small" /></IconButton>
            </Tooltip>
          </Row>
        ))}
      </Box>

      <Box sx={settingsSectionSx}>
        <Typography variant="subtitle1" sx={sectionTitleSx}>{tr('剪藏偏好')}</Typography>

        {/* 剪藏用标签归类：每篇剪藏自动打上这些标签，在扩展弹窗里还可以再增减 */}
        <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme) })}>
          <ListItemText primary={tr('默认标签')} secondary={tr('每篇剪藏自动加上这些标签，在笔记列表里按标签就能筛出所有剪藏；扩展弹窗里还可以再增减')}
            slotProps={{ primary: { sx: { fontWeight: 650 } } }} sx={{ mt: 0, mb: 1 }} />
          <TagInput
            value={(settings.defaultTags || []).join(',')}
            onChange={(value) => saveSetting({ defaultTags: value })}
            placeholder={tr('例如：剪藏、稍后读')}
            maxTags={10}
            sx={{ width: '100%' }}
          />
        </Box>
        <Row primary={tr('AI 摘要')} secondary={tr('在笔记开头生成 3–5 条要点（需要已配置 AI，会消耗额度）')}>
          <Switch checked={Boolean(settings.aiSummary)} onChange={(event) => saveSetting({ aiSummary: event.target.checked })} />
        </Row>
        <Row primary={tr('AI 自动标签')} secondary={tr('根据内容补充标签，优先复用已有标签')}>
          <Switch checked={Boolean(settings.aiTags)} onChange={(event) => saveSetting({ aiTags: event.target.checked })} />
        </Row>
        <Row primary={tr('创建阅读待办')} secondary={tr('每次剪藏同时创建一条“阅读：标题”待办')}>
          <Switch checked={Boolean(settings.createTodo)} onChange={(event) => saveSetting({ createTodo: event.target.checked })} />
        </Row>
      </Box>
    </Box>
  );
}

/** 应用内剪藏：命令面板“剪藏网页链接”调用 */
export const clipUrlFromApp = async () => {
  const url = await promptInput({ title: tr('剪藏网页链接'), message: tr('粘贴网页链接，Flota 会抓取正文并保存为笔记（公众号等需要登录的页面建议用浏览器扩展）。'), placeholder: 'https://', confirmText: tr('剪藏') });
  if (!url) return null;
  const result = await window.electronAPI.clipper.clipUrl((url as string).trim());
  if (!result?.success) {
    notifyError(result?.error || tr('剪藏失败'));
    return null;
  }
  const { data } = result;
  notifySuccess(data.duplicate ? tr('这个链接已经剪藏过：{0}', data.title) : tr('已剪藏：{0}', data.title));
  return data;
};
