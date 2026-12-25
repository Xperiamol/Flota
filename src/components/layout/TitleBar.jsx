import React, { useEffect, useState } from 'react';
import { Close, HorizontalRule, WebAsset } from '../common/AppIcons';
import { Box, Typography, Tooltip } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { PushPinOutlined as PushPinOutlinedIcon } from '../common/AppIcons';
import { createTransitionString, ANIMATIONS } from '../../utils/animationConfig';
import { useStore } from '../../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '../../utils/i18n';
import SyncStatusIndicator from '../sync/SyncStatusIndicator';
import TitleBarAIButton from './TitleBarAIButton';
import OpenNoteButton from '../notes/OpenNoteButton';
import { PANE_GAP } from '../../styles/paneStyles';
import { usePageTitle } from '../../utils/pageTitle';

const STANDALONE_TITLES = { todo: '待办', widget: '组件' };

const TitleBar = ({ isStandalone = false, windowType = null, onMinibarClick, isMinibarMode = false, children }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { titleBarStyle } = useStore(useShallow((state) => ({
    titleBarStyle: state.titleBarStyle,
  })));
  const isMac = titleBarStyle === 'mac';
  const [isAlwaysOnTop, setIsAlwaysOnTop] = useState(false);

  useEffect(() => {
    const windowApi = window.electronAPI?.window;
    if (!windowApi) return undefined;

    let disposed = false;
    windowApi.isAlwaysOnTop?.().then((value) => {
      if (!disposed) setIsAlwaysOnTop(Boolean(value));
    }).catch(() => {});

    const unsubscribe = windowApi.onAlwaysOnTopChanged?.((value) => {
      setIsAlwaysOnTop(Boolean(value));
    });

    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, []);

  // 当前页面的名字（笔记、回收站、设置 · 外观、插件页面……），规则见 utils/pageTitle
  const pageTitle = usePageTitle();
  // 独立窗口：笔记窗口显示笔记标题，其他显示窗口类型
  const standaloneNoteTitle = useStore((state) => {
    if (!isStandalone || windowType !== 'note') return null;
    const note = state.notes.find((item) => String(item.id) === String(state.selectedNoteId));
    return note ? (note.title?.trim() || '未命名笔记') : '笔记';
  });
  const standaloneTitle = standaloneNoteTitle || STANDALONE_TITLES[windowType] || 'Flota';

  const handleToggleAlwaysOnTop = async () => {
    if (window.electronAPI?.window?.toggleAlwaysOnTop) {
      const value = await window.electronAPI.window.toggleAlwaysOnTop();
      setIsAlwaysOnTop(Boolean(value));
    }
  };

  const handleMinibar = async () => {
    if (onMinibarClick) {
      onMinibarClick();
    } else if (window.electronAPI) {
      await window.electronAPI.window.setSize(200, 40);
    }
  };

  const pinButton = (
    <AlwaysOnTopButton
      active={isAlwaysOnTop}
      onClick={handleToggleAlwaysOnTop}
      theme={theme}
      label={t(`toolbar.windowButtons.${isAlwaysOnTop ? 'unpin' : 'pin'}`)}
    />
  );

  if (!isStandalone) {
    return (
      <Box sx={{
        display: 'flex',
        alignItems: 'center',
        height: '44px',
        flexShrink: 0,
        WebkitAppRegion: 'drag',
        userSelect: 'none',
        position: 'relative',
        zIndex: 1000,
      }}>
        <Box sx={{
          display: 'flex',
          alignItems: 'center',
          flexShrink: 0,
          gap: '2px',
          ml: isMac ? '76px' : '6px',
          WebkitAppRegion: 'no-drag',
        }}>
          {pinButton}
          <OpenNoteButton />
        </Box>
        <Typography
          key={pageTitle}
          variant="body2"
          noWrap
          sx={{
            fontSize: 14,
            fontWeight: 600,
            flexShrink: 0,
            // 两字、三字的页面名占同样宽度，切换页面时后面的按钮不跳
            minWidth: 44,
            maxWidth: 200,
            ml: isMac ? 1.5 : `${52 + 2 * PANE_GAP - (6 + 28 + 2 + 28)}px`,
            mr: 0.5,
            animation: 'flota-fade-in 220ms ease backwards',
            '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          }}
        >
          {pageTitle}
        </Typography>
        <Box sx={{ flex: 1, minWidth: 0, height: '100%' }}>{children}</Box>
        <Box sx={{
          display: 'flex',
          alignItems: 'center',
          flexShrink: 0,
          gap: '2px',
          mr: '12px',
          WebkitAppRegion: 'no-drag',
        }}>
          <TitleBarAIButton />
          <SyncStatusIndicator />
        </Box>
        {!isMac && <WindowControls />}
      </Box>
    );
  }

  return (
    <Box
      sx={{
        width: '100%',
        height: '32px',
        backgroundColor: 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        WebkitAppRegion: 'drag',
        userSelect: 'none',
        position: 'relative',
        zIndex: 1000,
        // 标题栏直接放在应用背景上
        background: 'transparent',
      }}
    >
      {/* 左上角窗口工具组 */}
      <Box
        sx={{
          position: 'absolute',
          left: isMac ? '76px' : '6px',
          top: '2px',
          display: 'flex',
          alignItems: 'center',
          gap: '2px',
          WebkitAppRegion: 'no-drag',
        }}
      >
        {pinButton}
        <Tooltip title={t('toolbar.minibarMode')} placement="bottom">
          <Box
            onClick={handleMinibar}
            sx={{
              width: '28px',
              height: '28px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              borderRadius: '7px',
              color: theme.palette.text.secondary,
              opacity: 0.58,
              transition: createTransitionString(ANIMATIONS.button),
              '&:hover': {
                opacity: 1,
                backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)',
              },
              '&:active': {
                backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
              },
            }}
          >
            <Box
              sx={{
                width: '10px',
                height: '2px',
                backgroundColor: 'currentColor',
                borderRadius: '1px',
                marginBottom: '3px',
              }}
            />
            <Box
              sx={{
                width: '10px',
                height: '2px',
                backgroundColor: 'currentColor',
                borderRadius: '1px',
              }}
            />
          </Box>
        </Tooltip>
      </Box>

      {!isMac && <WindowControls standalone />}

      {/* 应用标题 - 居中 */}
      {!isMinibarMode && (
        <Typography
          key={standaloneTitle}
          variant="body2"
          sx={{
            animation: 'flota-fade-in 220ms ease backwards',
            fontSize: '13px',
            fontWeight: 500,
            color: theme.palette.text.primary,
            opacity: 0.8,
            letterSpacing: '0.3px',
            textAlign: 'center',
          }}
        >
          {standaloneTitle}
        </Typography>
      )}

      {/* 右侧：AI 入口 + 同步状态（Windows 样式时让出窗口控制按钮的位置） */}
      {(
        <Box
          sx={{
            position: 'absolute',
            right: titleBarStyle === 'windows' ? '140px' : '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            WebkitAppRegion: 'no-drag',
          }}
        >
          <SyncStatusIndicator />
        </Box>
      )}
    </Box>
  );
};

const WindowControls = ({ standalone = false }) => {
  const { t } = useTranslation();
  const buttons = [
    { action: 'minimize', Icon: HorizontalRule },
    { action: 'maximize', Icon: WebAsset },
    { action: 'close', Icon: Close },
  ];

  return (
    <Box sx={{
      ...(standalone && { position: 'absolute', right: 0 }),
      display: 'flex',
      flexShrink: 0,
      height: standalone ? '32px' : '100%',
      WebkitAppRegion: 'no-drag',
    }}>
      {buttons.map(({ action, Icon }) => {
        const isClose = action === 'close';
        const label = t(`toolbar.windowButtons.${action}`);
        return (
          <Tooltip key={action} title={label} placement="bottom">
            <Box
              component="button"
              type="button"
              aria-label={label}
              onClick={() => window.electronAPI?.window?.[action]()}
              sx={(theme) => ({
                width: '46px',
                height: '100%',
                p: 0,
                border: 0,
                background: 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                ...(standalone && { transition: createTransitionString(ANIMATIONS.button) }),
                ...(isClose && { position: 'relative', zIndex: 10000 }),
                '&:hover': isClose ? {
                  backgroundColor: theme.palette.error.main,
                  '& svg': { color: theme.palette.error.contrastText || '#ffffff' },
                } : {
                  backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)',
                },
                '&:active': {
                  backgroundColor: isClose
                    ? theme.palette.error.dark || '#c50d1d'
                    : theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
                },
              })}
            >
              <Icon sx={{ fontSize: 16, color: 'text.primary' }} />
            </Box>
          </Tooltip>
        );
      })}
    </Box>
  );
};

const AlwaysOnTopButton = ({ active, onClick, theme, label }) => (
  <Tooltip title={label} placement="bottom">
    <Box
      onClick={onClick}
      role="button"
      aria-pressed={active}
      aria-label={label}
      sx={{
        width: '28px',
        height: '28px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        position: 'relative',
        borderRadius: '7px',
        color: active ? theme.palette.primary.main : theme.palette.text.secondary,
        opacity: active ? 1 : 0.58,
        backgroundColor: active
          ? (theme.palette.mode === 'dark' ? 'rgba(144, 202, 249, 0.12)' : 'rgba(25, 118, 210, 0.08)')
          : 'transparent',
        transition: createTransitionString(ANIMATIONS.button),
        '&:hover': {
          opacity: 1,
          backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)',
        },
        '&:active': {
          backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
        },
      }}
    >
      <PushPinOutlinedIcon
        sx={{
          fontSize: 14,
          transform: active ? 'rotate(-35deg)' : 'none',
          transition: 'transform 160ms ease',
        }}
      />
    </Box>
  </Tooltip>
);

export default TitleBar;
