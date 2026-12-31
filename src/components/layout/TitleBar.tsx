import { tr } from '../../utils/tr.ts'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Add as AddIcon, Close, HorizontalRule, WebAsset } from '../common/AppIcons';
import { Box, Typography, Tooltip, alpha } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { PushPinOutlined as PushPinOutlinedIcon } from '../common/AppIcons';
import { createTransitionString, ANIMATIONS } from '../../utils/animationConfig';
import { useStore } from '../../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '../../utils/i18n';
import SyncStatusIndicator from '../sync/SyncStatusIndicator';
import TitleBarAIButton from './TitleBarAIButton';
import { isWeb } from '../../utils/isWeb';
import OpenNoteButton from '../notes/OpenNoteButton';
import PanelIconButton from '../common/PanelIconButton';
import { FlotaSidebarIcon as SidebarIcon } from '../common/FlotaIcons';
import { wallpaperControlGlassSx } from '../../styles/paneStyles';
import { usePageTitle } from '../../utils/pageTitle';

const STANDALONE_TITLES = { todo: tr('待办'), widget: tr('组件') };

interface TitleBarProps {
  isStandalone?: boolean
  windowType?: string | null
  onMinibarClick?: () => unknown
  isMinibarMode?: boolean
  sidebarToggle?: { open: boolean; onToggle: () => void } | null
  left?: React.ReactNode
  center?: React.ReactNode
  right?: React.ReactNode
  hidePageTitle?: boolean
  onWallpaper?: boolean
}

const TitleBar = ({ isStandalone = false, windowType = null, onMinibarClick, isMinibarMode = false, sidebarToggle = null, left, center, right, hidePageTitle = false, onWallpaper = false }: TitleBarProps) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { titleBarStyle } = useStore(useShallow((state) => ({
    titleBarStyle: state.titleBarStyle,
  })));
  const isMac = !isWeb && titleBarStyle === 'mac';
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
    return note ? (note.title?.trim() || tr('未命名笔记')) : tr('笔记');
  });
  const getViewTitle = () => (isStandalone ? (standaloneNoteTitle || STANDALONE_TITLES[windowType] || 'Flota') : pageTitle);

  const handleMinimize = async () => {
    if (window.electronAPI) {
      await window.electronAPI.window.minimize();
    }
  };

  const handleMaximize = async () => {
    if (window.electronAPI) {
      await window.electronAPI.window.maximize();
    }
  };

  const handleClose = async () => {
    if (window.electronAPI) {
      await window.electronAPI.window.close();
    }
  };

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

  const windowControls = isMac || isWeb ? null : (
    <Box
      sx={{
        position: 'absolute',
        right: 0,
        top: 0,
        display: 'flex',
        alignItems: 'center',
        height: '100%',
        WebkitAppRegion: 'no-drag',
      }}
    >
      {/* 最小化按钮 */}
      <Tooltip title={t('toolbar.windowButtons.minimize')} placement="bottom">
        <Box
          onClick={handleMinimize}
          sx={{
            width: '46px',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            transition: createTransitionString(ANIMATIONS.button),
            '&:hover': {
              backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)',
            },
            '&:active': {
              backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
            },
          }}
        >
          <HorizontalRule sx={{ fontSize: 16, color: 'text.primary' }} />
        </Box>
      </Tooltip>

      {/* 最大化按钮 */}
      <Tooltip title={t('toolbar.windowButtons.maximize')} placement="bottom">
        <Box
          onClick={handleMaximize}
          sx={{
            width: '46px',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            transition: createTransitionString(ANIMATIONS.button),
            '&:hover': {
              backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)',
            },
            '&:active': {
              backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
            },
          }}
        >
          <WebAsset sx={{ fontSize: 16, color: 'text.primary' }} />
        </Box>
      </Tooltip>

      {/* 关闭按钮 */}
      <Tooltip title={t('toolbar.windowButtons.close')} placement="bottom">
        <Box
          onClick={handleClose}
          sx={{
            width: '46px',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            position: 'relative',
            zIndex: 10000,
            transition: createTransitionString(ANIMATIONS.button),
            '&:hover': {
              backgroundColor: theme.palette.error.main,
              '& svg': {
                color: theme.palette.error.contrastText || '#ffffff',
              }
            },
            '&:active': {
              backgroundColor: theme.palette.error.dark || '#c50d1d',
            },
          }}
        >
          <Close sx={{ fontSize: 16, color: 'text.primary' }} />
        </Box>
      </Tooltip>
    </Box>
  );

  const windowTools = (
    <>
      {sidebarToggle && (
        <PanelIconButton
          title={sidebarToggle.open ? tr('收起侧栏') : tr('展开侧栏')}
          aria-expanded={sidebarToggle.open}
          onClick={sidebarToggle.onToggle}
          sx={windowToolSx}
        >
          <SidebarIcon />
        </PanelIconButton>
      )}
        {!isWeb && <AlwaysOnTopButton
          active={isAlwaysOnTop}
          onClick={handleToggleAlwaysOnTop}
          label={t(`toolbar.windowButtons.${isAlwaysOnTop ? 'unpin' : 'pin'}`)}
        />}
        {!isStandalone && !isWeb && <OpenNoteButton />}
        {isStandalone && (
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
        )}
    </>
  );

  if (!isStandalone && !isMinibarMode) {
    return (
      <MainTitleBar
        isMac={isMac}
        windowControls={windowControls}
        windowTools={windowTools}
        left={left}
        center={center || (!hidePageTitle && <Typography noWrap sx={{ fontSize: 13, fontWeight: 500, opacity: 0.8 }}>{pageTitle}</Typography>)}
        right={right}
        onWallpaper={onWallpaper}
      />
    );
  }

  return (
    <Box sx={{
      width: '100%', height: 32, display: 'flex', alignItems: 'center',
      justifyContent: 'center', WebkitAppRegion: 'drag', userSelect: 'none',
      position: 'relative', zIndex: 1000,
    }}>
      <Box sx={{
        position: 'absolute', left: isMac ? MAC_TOOLS_INSET : '6px', top: '2px',
        display: 'flex', alignItems: 'center', gap: '2px', WebkitAppRegion: 'no-drag',
      }}>
        {windowTools}
      </Box>
      {windowControls}

      {/* 应用标题 - 居中 */}
      {!isMinibarMode && (
        <Typography
          key={getViewTitle()}
          variant="body2"
          sx={{
            animation: 'flota-fade-in 220ms ease backwards',
            fontSize: '13px',
            fontWeight: 500,
            color: theme.palette.text.primary,
            opacity: 0.8,
            letterSpacing: '0.3px',
            textAlign: 'center',
            // 主窗口：居中在左侧栏以外的内容区上，与下方工具栏的切换按钮同一条中线
            pl: isStandalone ? 0 : '60px',
          }}
        >
          {getViewTitle()}
        </Typography>
      )}

      {/* 右侧：AI 入口 + 同步状态（Windows 样式时让出窗口控制按钮的位置） */}
      {(
        <Box
          sx={{
            position: 'absolute',
            right: titleBarStyle === 'windows' ? '140px' : '10px',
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

// 给系统红绿灯让位：灯组右缘约 70px，再留出和按钮之间的呼吸感
const MAC_TOOLS_INSET = '82px';

const COMPACT_BUTTON_SX = {
  minWidth: 28,
  px: 0.5,
  '& > .titlebar-label': { display: 'none' },
  '& > .MuiButton-startIcon': { m: 0 },
};

function MainTitleBar({ isMac, windowControls, windowTools, left, center, right, onWallpaper }) {
  const rowRef = useRef(null);
  const leftRef = useRef(null);
  const centerRef = useRef(null);
  const rightRef = useRef(null);
  const [pinned, setPinned] = useState(false);

  useLayoutEffect(() => {
    const row = rowRef.current;
    const leftGroup = leftRef.current;
    const centerGroup = centerRef.current;
    const rightGroup = rightRef.current;
    // 只有两侧都有余量时才固定在窗口中线，避免窄窗互相遮挡。
    const measure = () => {
      const side = (row.clientWidth - centerGroup.scrollWidth) / 2;
      const needed = (group) => {
        const actions = group.querySelector('[data-titlebar-actions]');
        return group.offsetWidth + (actions ? actions.scrollWidth - actions.clientWidth : 0);
      };
      setPinned(Math.max(needed(leftGroup), needed(rightGroup)) + 8 <= side);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(leftGroup);
    observer.observe(centerGroup);
    observer.observe(rightGroup);
    return () => observer.disconnect();
  }, [center, left, right]);

  return (
    <Box ref={rowRef} data-main-titlebar sx={(theme) => ({
      '--flota-window-controls-inset': isMac || isWeb ? '0px' : '140px',
      height: 46,
      flexShrink: 0,
      display: 'flex',
      alignItems: 'center',
      gap: 1,
      position: 'relative',
      zIndex: 200,
      containerType: 'inline-size',
      WebkitAppRegion: 'drag',
      userSelect: 'none',
      '& :is(button, [role="button"], input, .flota-segmented)': { WebkitAppRegion: 'no-drag' },
      '& .MuiButton-root': { whiteSpace: 'nowrap' },
      '& .MuiIconButton-root': { width: 28, height: 28, p: 0, flexShrink: 0 },
      '@container (max-width: 900px)': { '& .titlebar-optional-label': COMPACT_BUTTON_SX },
      '@container (max-width: 740px)': { '& .titlebar-create': COMPACT_BUTTON_SX },
      ...(onWallpaper ? {
        '& .flota-segmented, & :is(.MuiIconButton-root, .MuiButton-text, .MuiButton-outlined)': wallpaperControlGlassSx(theme),
      } : {}),
    })}>
      <Box ref={leftRef} sx={{
        display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0,
        pl: isMac ? MAC_TOOLS_INSET : '6px',
      }}>
        {windowTools}
        {left && (
          <>
            <Box sx={{ width: '1px', height: 18, bgcolor: 'divider', mx: '10px', flexShrink: 0 }} />
            <Box data-titlebar-actions sx={{
              display: 'flex', alignItems: 'center', gap: 1, minWidth: 0,
              overflowX: 'auto', scrollbarWidth: 'none', py: '3px',
              '& > *': { flexShrink: 0 }, WebkitAppRegion: 'no-drag',
            }}>
              {left}
            </Box>
          </>
        )}
      </Box>
      <Box ref={centerRef} sx={{
        display: 'flex', justifyContent: 'center', alignItems: 'center',
        minWidth: 0, flexShrink: 0, maxWidth: '25%', mx: 'auto',
        ...(pinned && { position: 'absolute', left: '50%', transform: 'translateX(-50%)', mx: 0 }),
      }}>
        {center}
      </Box>
      <Box ref={rightRef} sx={{
        display: 'flex', alignItems: 'center', gap: '4px', ml: 'auto', flexShrink: 1,
        pr: 'calc(10px + var(--flota-window-controls-inset))', minWidth: 0,
      }}>
        <Box data-titlebar-actions sx={{ display: 'flex', alignItems: 'center', gap: '4px', overflowX: 'auto', scrollbarWidth: 'none', py: '3px', '& > *': { flexShrink: 0 } }}>{right}</Box>
        <TitleBarAIButton />
        <SyncStatusIndicator />
      </Box>
      {windowControls}
    </Box>
  );
}

export const windowToolSx = (theme: any, active = false) => ({
  width: 28,
  height: 28,
  flexShrink: 0,
  borderRadius: '7px',
  color: active ? 'primary.main' : 'text.secondary',
  opacity: active ? 1 : 0.58,
  bgcolor: active ? alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.12 : 0.08) : 'transparent',
  '&:hover': { opacity: 1, bgcolor: active ? alpha(theme.palette.primary.main, 0.16) : 'action.hover' },
});

const AlwaysOnTopButton = ({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) => (
  <PanelIconButton title={label} onClick={onClick} aria-pressed={active} sx={(theme) => windowToolSx(theme, active)}>
    <PushPinOutlinedIcon sx={{
      fontSize: '14px !important',
      transform: active ? 'rotate(-35deg)' : 'none',
      transition: 'transform 160ms ease',
      '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
    }} />
  </PanelIconButton>
);

export default TitleBar;
