import { tr, locale } from '../../utils/tr.ts'
import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from '../../utils/i18n';
import {
  Box,
  Typography,
  TextField,
  Button,
  Switch,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Slider,
  CircularProgress,
  Link,
  ListItemText,
  FormHelperText,
} from '@mui/material';
import {
  Check as CheckIcon,
  ExpandMore as ExpandMoreIcon
} from '../common/AppIcons';
import { settingsFieldGroupSx, settingsRowSx, settingsSectionSx, sectionTitleSx } from '../../styles/commonStyles';
import { AgentHero, CapabilityGrid } from './AIAgentShowcase';
import { usePrefsStore } from '../../store/usePrefsStore';
import { useHomeStore } from '../../store/useHomeStore';
import { isAIModelReady } from '../../utils/aiCore/modelReadiness.ts';

const isEnabledSetting = (value) => value === true || value === 'true' || value === 1 || value === '1';

const REPEAT_LABELS = { once: tr('一次'), daily: tr('每天'), weekdays: tr('每个工作日'), weekly: tr('每周'), monthly: tr('每月') };
const formatRunTime = (ms) => new Date(ms).toLocaleString(locale(), { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// AI 给自己安排的定时任务（对话里让 AI 安排，这里查看和取消）
const AutomationList = ({ disabledSx }) => {
  const [tasks, setTasks] = useState(null);
  const load = async () => {
    const res = await window.electronAPI?.ai?.listAutomations?.();
    setTasks(res?.success ? res.data.filter((task) => !task.finished) : []);
  };
  useEffect(() => { load(); }, []);
  const remove = async (id) => {
    await window.electronAPI?.ai?.removeAutomation?.(id);
    load();
  };
  return (
    <Box sx={settingsSectionSx}>
      <Typography variant="h6" sx={sectionTitleSx}>{tr('定时任务')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{tr('在对话里让 AI 安排，比如「每天早上 8 点把今天的待办和日程整理成简报」。到点后 AI 会自己完成并发通知，需要写入的内容仍要你确认。')}</Typography>
      {tasks && tasks.length === 0 && <Typography variant="body2" color="text.secondary" sx={disabledSx}>{tr('还没有定时任务')}</Typography>}
      {(tasks || []).map((task) => (
        <Box key={task.id} className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2, '& > *': disabledSx })}>
          <ListItemText
            primary={task.title}
            secondary={tr('{0} · 下次 {1}{2}', REPEAT_LABELS[task.repeat] || task.repeat, formatRunTime(task.nextRunAt), task.lastStatus === 'failed' ? tr(' · 上次没有完成') : '')}
            slotProps={{ primary: { sx: { fontWeight: 650 } }, secondary: { title: task.prompt } }}
          />
          <Button size="small" color="inherit" onClick={() => remove(task.id)}>{tr('取消')}</Button>
        </Box>
      ))}
    </Box>
  );
};

interface AISettingsProps {
  showSnackbar: (message: string, severity?: any) => void
}

const AISettings = ({ showSnackbar }: AISettingsProps) => {
  const { t } = useTranslation();
  const aiGreeting = usePrefsStore(state => state.aiGreeting);
  const aiBarHidden = useHomeStore((state) => state.aiBarHidden);
  const [config, setConfig] = useState({
    enabled: false,
    provider: 'openai',
    apiKey: '',
    apiUrl: '',
    model: 'gpt-3.5-turbo',
    temperature: 0.7,
    temperatureEnabled: false,
    apiFormat: 'openai',
    limitMaxTokens: false,
    maxTokens: 2000,
    visionEnabled: false,
    autoTitleEnabled: false,
    autoTagsEnabled: false,
    canvasSvgEnabled: true,
    webSearchEnabled: false,
    webSearchProvider: 'feedcoop',
    webSearchApiKey: '',
    webSearchApiUrl: '',
    webSearchCount: 5
  });

  const [providers, setProviders] = useState([]);
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [testing, setTesting] = useState(false);
  const [testingWebSearch, setTestingWebSearch] = useState(false);
  const [saving, setSaving] = useState(false);
  // 配置加载完成前不允许保存：否则初始默认值（enabled=false、空密钥）会覆盖真实配置，
  // 表现为 AI 功能“莫名其妙被关闭”
  const loadedRef = useRef(false);
  // 只有用户改过的密钥才回写，避免把本机暂时无法解密（显示为空）的密钥覆盖掉
  const dirtySecretsRef = useRef(new Set());

  useEffect(() => {
    loadConfig();
    loadProviders();
  }, []);

  const loadConfig = async () => {
    try {
      if (window.electronAPI?.ai) {
        const result = await window.electronAPI.ai.getConfig();
        if (result?.success && result.data) {
          setConfig(result.data);
          updateSelectedProvider(result.data.provider);
          loadedRef.current = true;
        }
      }
    } catch (error) {
      console.error('加载AI配置失败:', error);
      if (showSnackbar) showSnackbar(t('ai.loadConfigFailed'), 'error');
    }
  };

  const loadProviders = async () => {
    try {
      if (window.electronAPI?.ai) {
        const result = await window.electronAPI.ai.getProviders();
        if (result?.success && result.data) {
          setProviders(result.data);
          if (result.data.length > 0) {
            updateSelectedProvider(config.provider);
          }
        }
      }
    } catch (error) {
      console.error('加载AI提供商列表失败:', error);
    }
  };

  const updateSelectedProvider = (providerId) => {
    const provider = providers.find(p => p.id === providerId);
    setSelectedProvider(provider);
  };

  const handleConfigChange = async (field, value) => {
    if (field === 'apiKey' || field === 'webSearchApiKey') dirtySecretsRef.current.add(field);
    const newConfig = {
      ...config,
      [field]: value
    };
    if (field === 'webSearchProvider' && value !== config.webSearchProvider) {
      // Never forward the previous provider's key to a different service.
      newConfig.webSearchApiKey = '';
      dirtySecretsRef.current.add('webSearchApiKey');
    }
    setConfig(newConfig);

    // 自动保存逻辑：除了文本输入框外，其他修改立即保存
    // 文本输入框(apiKey, apiUrl)在 onBlur 时保存，避免频繁IO
    if (!['apiKey', 'apiUrl', 'webSearchApiKey', 'webSearchApiUrl'].includes(field)) {
      await saveConfigToBackend(newConfig);
    }
  };

  const handleTextBlur = async () => {
    await saveConfigToBackend(config);
  };

  const saveConfigToBackend = async (configToSave) => {
    if (!loadedRef.current) return;
    const payload = { ...configToSave };
    if (!dirtySecretsRef.current.has('apiKey')) delete payload.apiKey;
    if (!dirtySecretsRef.current.has('webSearchApiKey')) delete payload.webSearchApiKey;
    setSaving(true);
    try {
      const result = await window.electronAPI.ai.saveConfig(payload);
      if (!result?.success) {
        if (showSnackbar) showSnackbar(result.error || t('ai.saveFailed'), 'error');
      } else {
        window.dispatchEvent(new Event('flota:settings-updated'));
        if (showSnackbar) showSnackbar(t('ai.configSaved'), 'success');
      }
    } catch (error) {
      console.error('保存AI配置失败:', error);
      if (showSnackbar) showSnackbar(t('ai.saveFailed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleProviderChange = (providerId) => {
    const provider = providers.find(p => p.id === providerId);
    setSelectedProvider(provider);

    const newConfig = {
      ...config,
      provider: providerId,
      // 切换提供商时，更新默认模型
      model: (provider && provider.models && provider.models.length > 0) ? provider.models[0] : config.model
    };

    setConfig(newConfig);
    saveConfigToBackend(newConfig);
  };

  const handleTestConnection = async () => {
    if (!config.apiKey) {
      if (showSnackbar) showSnackbar(t('ai.enterApiKey'), 'warning');
      return;
    }

    if (config.provider === 'custom' && !config.apiUrl) {
      if (showSnackbar) showSnackbar(t('ai.enterCustomApiUrl'), 'warning');
      return;
    }

    setTesting(true);

    try {
      const result = await window.electronAPI.ai.testConnection(config);
      if (result?.success) {
        if (showSnackbar) showSnackbar(result.message || t('ai.connectionTestSuccess'), 'success');
      } else {
        if (showSnackbar) showSnackbar(result.error || t('ai.connectionTestFailed'), 'error');
      }
    } catch (error) {
      if (showSnackbar) showSnackbar(error.message || t('ai.connectionTestFailed'), 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleTestWebSearch = async () => {
    if (!isEnabledSetting(config.webSearchEnabled)) {
      if (showSnackbar) showSnackbar(tr('请先开启联网搜索'), 'warning');
      return;
    }
    if (!config.webSearchApiKey) {
      if (showSnackbar) showSnackbar(tr('请先填写联网搜索 API Key'), 'warning');
      return;
    }
    if (config.webSearchProvider === 'custom' && !config.webSearchApiUrl) {
      if (showSnackbar) showSnackbar(tr('请先填写自定义搜索端点'), 'warning');
      return;
    }

    setTestingWebSearch(true);
    try {
      const result = await window.electronAPI.ai.testWebSearch(config);
      if (result?.success) {
        if (showSnackbar) showSnackbar(result.message || tr('联网搜索测试成功'), 'success');
      } else {
        if (showSnackbar) showSnackbar(result?.error || tr('联网搜索测试失败'), 'error');
      }
    } catch (error) {
      if (showSnackbar) showSnackbar(error.message || tr('联网搜索测试失败'), 'error');
    } finally {
      setTestingWebSearch(false);
    }
  };

  const getProviderDocLink = (providerId) => {
    const links = {
      openai: 'https://platform.openai.com/api-keys',
      deepseek: 'https://platform.deepseek.com/api_keys',
      qwen: 'https://dashscope.console.aliyun.com/apiKey',
      anthropic: 'https://console.anthropic.com/settings/keys'
    };
    return links[providerId] || null;
  };

  const ready = isAIModelReady(config);
  const scrollToModel = () => document.getElementById('ai-settings-model')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const disabledSx = { opacity: config.enabled ? 1 : 0.45, transition: 'opacity 160ms ease' };

  return (
    <Box>
      {/* 主视觉：它是谁、现在连着哪个模型、能看到多少东西 */}
      <AgentHero
        enabled={Boolean(config.enabled)}
        ready={ready}
        providerName={selectedProvider?.name || providers.find((provider) => provider.id === config.provider)?.name}
        model={config.model}
        onToggle={(value) => handleConfigChange('enabled', value)}
        onConfigure={scrollToModel}
      />

      {/* 能力：每一项都对应真实的工具，需要额外配置的直接在卡片上开关 */}
      <Box sx={disabledSx}>
        <CapabilityGrid
          ready={ready}
          toggles={{ webSearchEnabled: isEnabledSetting(config.webSearchEnabled), visionEnabled: isEnabledSetting(config.visionEnabled) }}
          onToggle={(field, value) => handleConfigChange(field, value)}
        />
      </Box>

      <Box id="ai-settings-model" sx={{ ...settingsSectionSx(), scrollMarginTop: 16 }}>
        <Typography variant="h6" sx={sectionTitleSx}>{tr('模型服务')}</Typography>

        <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
          <FormControl fullWidth size="small">
            <InputLabel>{t('ai.provider')}</InputLabel>
            <Select value={config.provider} label={t('ai.provider')} onChange={(e) => handleProviderChange(e.target.value)}>
              {providers.map(provider => (
                <MenuItem key={provider.id} value={provider.id}>
                  <Box>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{provider.name}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{provider.description}</Typography>
                  </Box>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
        <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
          <TextField
            fullWidth
            size="small"
            label={t('ai.apiKey')}
            type="password"
            value={config.apiKey}
            onChange={(e) => handleConfigChange('apiKey', e.target.value)}
            onBlur={handleTextBlur}
            placeholder={t('ai.apiKeyPlaceholder')}
            helperText={selectedProvider && getProviderDocLink(config.provider) && (
              <Link
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  if (window.electronAPI?.system) {
                    window.electronAPI.system.openExternal(getProviderDocLink(config.provider));
                  }
                }}
              >
                {t('ai.howToGetApiKey')}
              </Link>
            )}
          />
        </Box>
        {config.provider === 'custom' && (
          <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
            <FormControl fullWidth size="small">
              <InputLabel>{tr('接口格式')}</InputLabel>
              <Select value={config.apiFormat === 'anthropic' ? 'anthropic' : 'openai'} label={tr('接口格式')} onChange={(e) => handleConfigChange('apiFormat', e.target.value)}>
                <MenuItem value="openai">{tr('OpenAI 格式（/chat/completions）')}</MenuItem>
                <MenuItem value="anthropic">{tr('Anthropic 格式（/v1/messages）')}</MenuItem>
              </Select>
              <FormHelperText>{tr('服务商同时支持两种时，用 Claude 选 Anthropic 格式，工具调用更稳定')}</FormHelperText>
            </FormControl>
          </Box>
        )}
        {config.provider === 'custom' && (
          <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
            <TextField
              fullWidth
              size="small"
              label={t('ai.apiUrl')}
              value={config.apiUrl}
              onChange={(e) => handleConfigChange('apiUrl', e.target.value)}
              onBlur={handleTextBlur}
              placeholder={t('ai.apiUrlPlaceholder')}
              helperText={t('ai.apiUrlDesc')}
            />
          </Box>
        )}
        <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
          {selectedProvider && selectedProvider.models && selectedProvider.models.length > 0 ? (
            <FormControl fullWidth size="small">
              <InputLabel>{t('ai.model')}</InputLabel>
              <Select value={config.model} label={t('ai.model')} onChange={(e) => handleConfigChange('model', e.target.value)}>
                {selectedProvider.models.map(model => (
                  <MenuItem key={model} value={model}>{model}</MenuItem>
                ))}
              </Select>
            </FormControl>
          ) : (
            <TextField
              fullWidth
              size="small"
              label={t('ai.modelName')}
              value={config.model}
              onChange={(e) => handleConfigChange('model', e.target.value)}
              onBlur={handleTextBlur}
              placeholder={t('ai.modelPlaceholder')}
            />
          )}
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', pt: 1 }}>
          <Button
            variant="outlined"
            size="small"
            onClick={handleTestConnection}
            disabled={!config.apiKey || testing}
            startIcon={testing ? <CircularProgress size={16} /> : <CheckIcon />}
          >
            {testing ? t('ai.testing') : t('ai.testConnection')}
          </Button>
        </Box>
      </Box>

      {/* 联网搜索：常驻显示（关闭时也能先填好密钥），开关与上面能力卡片上的是同一个设置 */}
      <Box id="ai-settings-web" sx={{ ...settingsSectionSx(), scrollMarginTop: 16 }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="h6" sx={sectionTitleSx}>{tr('联网搜索')}</Typography>

            </Box>
            <Switch
              checked={isEnabledSetting(config.webSearchEnabled)}
              onChange={(e) => handleConfigChange('webSearchEnabled', e.target.checked)}
              inputProps={{ 'aria-label': tr('启用联网搜索') }}
            />
          </Box>
          <Box sx={{ opacity: isEnabledSetting(config.webSearchEnabled) ? 1 : 0.5, transition: 'opacity 160ms ease' }}>
          <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
            <FormControl fullWidth size="small">
              <InputLabel>{tr('搜索服务商')}</InputLabel>
              <Select
                value={config.webSearchProvider || 'feedcoop'}
                label={tr('搜索服务商')}
                onChange={(e) => handleConfigChange('webSearchProvider', e.target.value)}
              >
                <MenuItem value="feedcoop">FeedCoop</MenuItem>
                <MenuItem value="deepseek">{tr('DeepSeek 搜索')}</MenuItem>
                <MenuItem value="custom">{tr('自定义端点')}</MenuItem>
              </Select>
            </FormControl>
          </Box>
          <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
            <TextField
              fullWidth
              size="small"
              label={tr('搜索 API 密钥')}
              helperText={config.webSearchProvider === 'deepseek' ? tr('填写 DeepSeek 官方 API Key，切换服务商后需重新填写。') : tr('切换服务商后需重新填写密钥。')}
              type="password"
              value={config.webSearchApiKey || ''}
              onChange={(e) => handleConfigChange('webSearchApiKey', e.target.value)}
              onBlur={handleTextBlur}
              placeholder={tr('填写联网搜索服务的 API Key')}
            />
          </Box>
          {config.webSearchProvider === 'custom' && (
            <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
              <TextField
                fullWidth
                size="small"
                label={tr('自定义搜索端点')}
                value={config.webSearchApiUrl || ''}
                onChange={(e) => handleConfigChange('webSearchApiUrl', e.target.value)}
                onBlur={handleTextBlur}
                placeholder="https://.../web-search"
                helperText={tr('需兼容官方联网搜索接口的请求/响应结构')}
              />
            </Box>
          )}
          <Box className="flota-setting-row" sx={settingsFieldGroupSx}>
            <Typography variant="body2" color="text.secondary" gutterBottom>{tr('单次返回结果数：')}{typeof config.webSearchCount === 'number' && !isNaN(config.webSearchCount) ? config.webSearchCount : 5}
            </Typography>
            <Slider
              value={typeof config.webSearchCount === 'number' && !isNaN(config.webSearchCount) ? config.webSearchCount : 5}
              onChange={(_, value) => handleConfigChange('webSearchCount', value)}
              min={1}
              max={20}
              step={1}
              marks={[{ value: 1, label: '1' }, { value: 10, label: '10' }, { value: 20, label: '20' }]}
              valueLabelDisplay="auto"
            />
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', pt: 1 }}>
            <Button
              variant="outlined"
              size="small"
              onClick={handleTestWebSearch}
              disabled={!config.webSearchApiKey || testingWebSearch}
              startIcon={testingWebSearch ? <CircularProgress size={16} /> : <CheckIcon />}
            >
              {testingWebSearch ? tr('测试中...') : tr('测试联网搜索')}
            </Button>
          </Box>
          </Box>
        </Box>

      <Box sx={settingsSectionSx}>
        <Typography variant="h6" sx={sectionTitleSx}>{tr('画布')}</Typography>

        <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2, ...disabledSx })}>
          <ListItemText
            primary={tr('允许 AI 绘制 SVG')}
            secondary={tr('开启时 AI 可以在画布里画插画、海报等矢量图；关闭后只用可编辑的图形和文字，也不会改动已有 SVG 的画面')}
            slotProps={{ primary: { sx: { fontWeight: 650 } } }}
          />
          <Switch
            checked={config.canvasSvgEnabled !== false}
            onChange={(e) => handleConfigChange('canvasSvgEnabled', e.target.checked)}
            color="primary"
            disabled={!config.enabled}
          />
        </Box>
      </Box>

      <AutomationList disabledSx={disabledSx} />

      <Box sx={settingsSectionSx}>
        <Typography variant="h6" sx={sectionTitleSx}>{tr('自动整理')}</Typography>

        <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2, ...disabledSx })}>
          <ListItemText
            primary={tr('自动 AI 标题')}
            secondary={tr('仅当笔记标题为空（或为「未命名」）时生成简洁标题')}
            slotProps={{ primary: { sx: { fontWeight: 650 } } }}
          />
          <Switch
            checked={isEnabledSetting(config.autoTitleEnabled)}
            onChange={(e) => handleConfigChange('autoTitleEnabled', e.target.checked)}
            color="primary"
            disabled={!config.enabled}
          />
        </Box>
        <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2, ...disabledSx })}>
          <ListItemText
            primary={tr('自动 AI 标签')}
            secondary={tr('根据正文推荐标签；保留你已有的标签，只追加建议供你点击采纳')}
            slotProps={{ primary: { sx: { fontWeight: 650 } } }}
          />
          <Switch
            checked={isEnabledSetting(config.autoTagsEnabled)}
            onChange={(e) => handleConfigChange('autoTagsEnabled', e.target.checked)}
            color="primary"
            disabled={!config.enabled}
          />
        </Box>
        <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2 })}>
          <ListItemText
            primary={tr('AI 写问候')}
            secondary={tr('每天一次，会把今天的待办标题、最近笔记标题和偏好记忆发给你设置的模型')}
            slotProps={{ primary: { sx: { fontWeight: 650 } } }}
          />
          <Switch
            checked={aiGreeting}
            onChange={event => usePrefsStore.getState().setPref('aiGreeting', event.target.checked)}
            inputProps={{ 'aria-label': tr('AI 写问候') }}
          />
        </Box>
      </Box>

      <Box sx={settingsSectionSx}>
        <Typography variant="h6" sx={sectionTitleSx}>{tr('入口')}</Typography>

        <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2 })}>
          <ListItemText
            primary={tr('首页显示「问 FlotaAI」输入框')}
            secondary={tr('在首页直接提问；也可以在首页点输入框右侧的 × 隐藏')}
            slotProps={{ primary: { sx: { fontWeight: 650 } } }}
          />
          <Switch
            checked={!aiBarHidden}
            onChange={(e) => useHomeStore.getState().setAiBarHidden(!e.target.checked)}
            color="primary"
          />
        </Box>
      </Box>

      <Box sx={settingsSectionSx}>
        <Accordion
          disableGutters
          elevation={0}
          sx={(theme) => ({
            bgcolor: 'transparent',
            border: `1px solid ${theme.palette.divider}`,
            borderRadius: 2,
            '&:before': { display: 'none' },
          })}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon fontSize="small" />}>
            <Box>
              <Typography variant="subtitle1" sx={sectionTitleSx}>{tr('高级设置')}</Typography>

            </Box>
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0 }}>
            <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2, mb: 2 })}>
              <ListItemText
                primary={tr('自定义温度')}
                secondary={tr('默认关闭，由模型使用自己的默认值。部分模型只接受默认温度，开启后可能报错。')}
                slotProps={{ primary: { sx: { fontWeight: 650 } } }}
              />
              <Switch
                checked={isEnabledSetting(config.temperatureEnabled)}
                onChange={(e) => handleConfigChange('temperatureEnabled', e.target.checked)}
                color="primary"
              />
            </Box>
            <Box className="flota-setting-row" sx={(theme) => ({ ...settingsFieldGroupSx(theme), '& > *': { opacity: isEnabledSetting(config.temperatureEnabled) ? 1 : 0.45 } })}>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                {t('ai.temperature')}: {typeof config.temperature === 'number' && !isNaN(config.temperature) ? config.temperature : 0.7}
              </Typography>
              <Slider
                value={typeof config.temperature === 'number' && !isNaN(config.temperature) ? config.temperature : 0.7}
                onChange={(_, value) => handleConfigChange('temperature', value)}
                min={0}
                max={2}
                step={0.1}
                marks={[{ value: 0, label: '0' }, { value: 1, label: '1' }, { value: 2, label: '2' }]}
                valueLabelDisplay="auto"
                disabled={!isEnabledSetting(config.temperatureEnabled)}
              />
              <Typography variant="caption" color="text.secondary">{t('ai.temperatureDesc')}</Typography>
            </Box>
            <Box className="flota-setting-row" sx={(theme) => ({ ...settingsRowSx(theme), display: 'flex', alignItems: 'center', gap: 2, mb: 2 })}>
              <ListItemText
                primary={tr('限制最大输出长度')}
                secondary={tr('默认关闭；开启后使用下面的自定义值，关闭时遇到单次输出上限会自动续写。')}
                slotProps={{ primary: { sx: { fontWeight: 650 } } }}
              />
              <Switch
                checked={isEnabledSetting(config.limitMaxTokens)}
                onChange={(e) => handleConfigChange('limitMaxTokens', e.target.checked)}
                color="primary"
              />
            </Box>
            <Box className="flota-setting-row" sx={(theme) => ({ ...settingsFieldGroupSx(theme), '& > *': { opacity: isEnabledSetting(config.limitMaxTokens) ? 1 : 0.45 } })}>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                {t('ai.maxTokens')}: {typeof config.maxTokens === 'number' && !isNaN(config.maxTokens) ? config.maxTokens : 2000}
              </Typography>
              <Slider
                value={typeof config.maxTokens === 'number' && !isNaN(config.maxTokens) ? config.maxTokens : 2000}
                onChange={(_, value) => handleConfigChange('maxTokens', value)}
                min={100}
                max={128000}
                step={1000}
                marks={[{ value: 100, label: '100' }, { value: 32000, label: '32K' }, { value: 128000, label: '128K' }]}
                valueLabelDisplay="auto"
                disabled={!isEnabledSetting(config.limitMaxTokens)}
              />
              <Typography variant="caption" color="text.secondary">
                {isEnabledSetting(config.limitMaxTokens) ? t('ai.maxTokensDesc') : tr('当前关闭：不限制回复总长度；按服务商默认单次长度生成并自动续写，可随时停止。仍受模型上下文容量限制。')}
              </Typography>
            </Box>
          </AccordionDetails>
        </Accordion>
      </Box>
    </Box>
  );
};

export default AISettings;
