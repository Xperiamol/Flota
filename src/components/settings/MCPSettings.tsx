import { useEffect, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { ContentCopy } from '../common/AppIcons';
import McpHttpSection from './McpHttpSection';
import SetupGuide, { SetupGuideButton } from './SetupGuide';
import { mcpGuide } from './setupGuides';
import { tr } from '../../utils/tr.ts';
import { notifyError, notifySuccess } from '../../utils/notify';
import { settingsFieldGroupSx, settingsSectionSx, sectionDescriptionSx, sectionTitleSx } from '../../styles/commonStyles';

export default function MCPSettings() {
  const [config, setConfig] = useState('');
  const [hasLegacy, setHasLegacy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    void window.electronAPI?.mcp?.getConfig().then((result) => {
      if (!result?.success) return notifyError(result?.error || tr('读取 MCP 配置失败'));
      setConfig(JSON.stringify({ mcpServers: { flota: result.data.server } }, null, 2));
      setHasLegacy(result.data.hasLegacy);
    });
  }, []);

  const copy = async () => {
    await navigator.clipboard.writeText(config);
    notifySuccess(tr('已复制配置'));
  };

  const removeLegacy = async () => {
    const result = await window.electronAPI.mcp.removeLegacy();
    if (!result?.success) return notifyError(result?.error || tr('删除失败'));
    setHasLegacy(false);
    notifySuccess(tr('已删除旧版组件'));
  };

  return (
    <Box>
      <Box sx={settingsSectionSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Typography variant="subtitle1" sx={sectionTitleSx}>{tr('本机接入（Claude Desktop 等）')}</Typography>
          <SetupGuideButton open={guideOpen} onToggle={() => setGuideOpen((open) => !open)} />
        </Box>
        <Typography variant="caption" sx={{ ...sectionDescriptionSx, mb: 1.5 }}>{tr('连接后，客户端可以读写你的笔记和待办；加锁笔记和密码箱读不到。')}</Typography>
        <SetupGuide guide={mcpGuide()} open={guideOpen} />
        <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
          <Box component="pre" sx={{ m: 0, mb: 1.5, p: 1.5, borderRadius: 2, bgcolor: 'action.hover', fontSize: 12, overflow: 'auto' }}>{config}</Box>
          <Button size="small" startIcon={<ContentCopy fontSize="small" />} onClick={copy} disabled={!config}>{tr('复制配置')}</Button>
          {hasLegacy && <Button size="small" color="error" onClick={removeLegacy} sx={{ ml: 1 }}>{tr('删除旧版组件')}</Button>}
        </Box>
      </Box>
      <McpHttpSection />
    </Box>
  );
}
