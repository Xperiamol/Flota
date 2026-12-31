import { tr } from '../../utils/tr.ts'
import { timeGreeting } from '../../utils/greeting.ts';
import SlidingHighlight from '../common/SlidingHighlight';
import React, { useState, useMemo } from 'react';
import LockIcon from '@mui/icons-material/LockOutlined';
import { useTranslation } from '../../utils/i18n';
import { Box, ButtonBase, Tooltip, Typography, Zoom } from '@mui/material';
import {
  Hub,
  Person as AvatarIcon,
  WavingHand,
  Code
} from '../common/AppIcons';
import {
  FlotaNoteIcon as StickyNote2,
  FlotaTodoIcon as CheckBox,
  FlotaCalendarIcon as CalendarToday,
  FlotaTimelineIcon as Timeline,
  FlotaSettingsIcon as Settings,
  FlotaHomeIcon as HomeIcon,
  FlotaPluginIcon as Store,
} from '../common/FlotaIcons';
import { Add, HelpOutline, PushPinOutlined } from '../common/AppIcons';
import { alpha, useTheme } from '@mui/material/styles';
import { useStore } from '../../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import { usePluginViewsBySurface } from '../../store/usePluginViews';
import { useSidebarOrder } from '../../store/useSidebarOrder';
import logger from '../../utils/logger';
import { EASING, DURATION_MS } from '../../utils/animationConfig';
import RecentNotesRail from './RecentNotesRail';
import AppContextMenu from '../common/AppContextMenu';
import { useWidgetStore, ensureWidgetsLoaded, widgetViewId, parseWidgetViewId, openWidgetHome } from '../../store/useWidgetStore';
import FlotaAIIcon from '../common/FlotaAIIcon';
import { WidgetGlyph, resolveWidgetIcon } from '../widgets/widgetIcons';
import { liquidGlassSx, usePaneOpacity } from '../../styles/paneStyles';
import { createInstanceInteractive } from '../../utils/widgets/widgetActions';
import { isWeb } from '../../utils/isWeb';
import { usePluginIcons } from '../../plugins/pluginIcons';
import { buildPluginTooltip, findDuplicatePluginIconIds, getPluginInitial } from '../../utils/sidebarPluginIcons.ts';

// 全局统一动效曲线（Apple "spring-out" 风）
const NAV_EASING = EASING.standard;
const NAV_DURATION = DURATION_MS.normal;
const NAV_DURATION_FAST = DURATION_MS.fast;

interface NavItemProps {
  active?: boolean
  tooltip?: string
  onClick?: (event: React.MouseEvent) => void
  children: React.ReactNode
  draggable?: boolean
  isDragging?: boolean
  isDragOver?: boolean
  dragOverAfter?: boolean
  onDragStart?: (event: React.DragEvent) => void
  onDragOver?: (event: React.DragEvent) => void
  onDragLeave?: (event: React.DragEvent) => void
  onDrop?: (event: React.DragEvent) => void
  onDragEnd?: (event: React.DragEvent) => void
  onContextMenu?: (event: React.MouseEvent) => void
  tourId?: string
  sliding?: boolean
}

// 单个导航按钮：选中时浅色圆角底 + 主色图标，无 scale/rotate
const NavItem = React.memo(function NavItem({
  active,
  tooltip,
  onClick,
  children,
  draggable = false,
  isDragging = false,
  isDragOver = false,
  dragOverAfter = false,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onContextMenu,
  tourId,
  sliding = false,
}: NavItemProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';

  const hoverBg = theme.palette.action.hover;
  // 底色由 SlidingHighlight 画，切换时从上一项滑过来
  const activeBg = sliding ? 'transparent' : alpha(theme.palette.primary.main, isDark ? 0.18 : 0.1);
  const pressBg = theme.custom?.surface?.pressed || (isDark ? 'rgba(255,255,255,0.14)' : 'rgba(22,22,24,0.08)');

  return (
    <Tooltip title={tooltip} placement="right" enterDelay={400} enterNextDelay={200}>
      <Box
        draggable={draggable}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
        onContextMenu={onContextMenu}
        sx={{
          position: 'relative',
          width: '36px',
          height: '36px',
          opacity: isDragging ? 0.4 : 1,
          transition: `opacity ${NAV_DURATION_FAST}ms ${NAV_EASING}`,
          // 拖到此项上/下方时，出现一条插入指示线
          '&::after': isDragOver
            ? {
                content: '""',
                position: 'absolute',
                left: '2px',
                right: '2px',
                top: dragOverAfter ? 'auto' : '-2px',
                bottom: dragOverAfter ? '-2px' : 'auto',
                height: '2px',
                borderRadius: '2px',
                backgroundColor: theme.palette.primary.main,
                pointerEvents: 'none',
              }
            : undefined,
        }}
      >
        <ButtonBase
          onClick={onClick}
          aria-label={tooltip}
          data-tour={tourId}
          aria-current={active ? 'page' : undefined}
          focusRipple={false}
          disableRipple
          sx={{
            width: '36px',
            height: '36px',
            borderRadius: '10px',
            color: active ? theme.palette.primary.main : theme.palette.text.secondary,
            backgroundColor: active ? activeBg : 'transparent',
            transition: `background-color ${NAV_DURATION}ms ${NAV_EASING}, color ${NAV_DURATION}ms ${NAV_EASING}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            // 关键：完全无 transform，避免抖动/位移
            '&:hover': {
              backgroundColor: active ? activeBg : hoverBg,
              color: active ? theme.palette.primary.main : theme.palette.text.primary,
            },
            '&:active': {
              backgroundColor: pressBg,
              transition: `background-color ${NAV_DURATION_FAST}ms ${NAV_EASING}, color ${NAV_DURATION_FAST}ms ${NAV_EASING}`,
            },
            '&:focus-visible': {
              outline: `2px solid ${theme.palette.primary.main}`,
              outlineOffset: '2px',
            },
            // icon 只过渡颜色，不做 transform
            '& svg, & img': {
              transition: `color ${NAV_DURATION}ms ${NAV_EASING}, opacity ${NAV_DURATION}ms ${NAV_EASING}`,
            },
          }}
        >
          {children}
        </ButtonBase>
      </Box>
    </Tooltip>
  );
});

// 圣诞问候语
const CHRISTMAS_GREETINGS = [
  tr('🎄 圣诞快乐'),
  '🎅 Ho Ho Ho!',
  '✨ Merry Christmas!',
  tr('🎁 愿你的圣诞充满欢乐'),
  tr('❄️ 祝你幸福安康'),
  tr('🌟 愿圣诞之光照亮你的心')
];

const Sidebar = () => {
  const { t } = useTranslation();
  const theme = useTheme();
  const paneOpacityValue = usePaneOpacity();
  const { currentView, setCurrentView, userAvatar, userName, christmasMode } = useStore(useShallow((state) => ({
    currentView: state.currentView,
    setCurrentView: state.setCurrentView,
    userAvatar: state.userAvatar,
    userName: state.userName,
    christmasMode: state.christmasMode,
  })));
  const pluginViews = usePluginViewsBySurface('main:view');
  // 只有在存在非默认 Hub 图标的插件视图时才按需加载完整图标库
  const needsPluginIcons = useMemo(
    () => pluginViews.some((view) => Boolean(view.icon) && view.icon !== 'Hub'),
    [pluginViews]
  );
  const pluginIcons = usePluginIcons(needsPluginIcons);
  // 固定到侧边栏的组件：每个组件一个入口（没有统一的“组件”菜单）
  const allWidgets = useWidgetStore((state) => state.widgets);
  const pinnedWidgets = useMemo(() => allWidgets.filter((widget) => widget.pinned), [allWidgets]);
  const [widgetMenu, setWidgetMenu] = useState(null);
  React.useEffect(() => { ensureWidgetsLoaded(); }, []);
  const savedOrder = useSidebarOrder((s) => s.order);
  const reorderSidebar = useSidebarOrder((s) => s.reorder);
  const [showWelcome, setShowWelcome] = useState(false);
  const [avatarHover, setAvatarHover] = useState(false);
  const [avatarClickCount, setAvatarClickCount] = useState(0);
  const [showDevMode, setShowDevMode] = useState(false);
  // 拖动排序状态：当前被拖动的 id，以及拖到哪个 id 的前/后方
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);
  const [dragOverAfter, setDragOverAfter] = useState(false);

  // 主侧边栏始终显示，不受open prop控制

  const menuItems = [
    {
      id: 'profile',
      icon: <HomeIcon />,
      label: t('sidebar.profile'),
      tooltip: t('sidebar.profileTooltip')
    },
    {
      id: 'notes',
      icon: <StickyNote2 />,
      label: t('common.notes'),
      tooltip: t('sidebar.notesTooltip')
    },
    {
      id: 'todo',
      icon: <CheckBox />,
      label: t('common.todos'),
      tooltip: t('sidebar.todosTooltip')
    },
    {
      id: 'calendar',
      icon: <CalendarToday />,
      label: t('common.calendar'),
      tooltip: t('sidebar.calendarTooltip')
    },
    {
      id: 'timeline',
      icon: <Timeline />,
      label: tr('时间轴'),
      tooltip: tr('时间轴')
    },
    ...pluginViews.map((view) => {
      const ResolvedIcon = (view.icon && pluginIcons?.[view.icon]) || Hub;
      // 图标库加载前先按图标名去重，加载后按实际组件去重，涵盖别称与兜底成 Hub 的冲突
      const iconKey = view.icon ? (pluginIcons ? ResolvedIcon : `plugin:${view.icon}`) : Hub;
      const label = view.title || view.viewId;
      return {
        id: view.navId,
        icon: <ResolvedIcon />,
        iconKey,
        isPluginItem: true,
        label,
        tooltip: buildPluginTooltip(label, view.tooltip),
      };
    }),
    ...pinnedWidgets.map((widget) => {
      const ResolvedIcon = resolveWidgetIcon(widget.manifest?.icon);
      const label = widget.name || widget.manifest?.name || widget.id;
      return {
        id: widgetViewId(widget.id),
        icon: <WidgetGlyph icon={widget.manifest?.icon} />,
        iconKey: ResolvedIcon,
        isPluginItem: true,
        label,
        tooltip: buildPluginTooltip(label, widget.name),
      };
    }),
    ...(isWeb ? [] : [{
      id: 'plugins',
      icon: <Store />,
      label: t('common.plugins'),
      tooltip: t('sidebar.pluginsTooltip')
    }]),
    {
      id: 'ai',
      icon: <FlotaAIIcon sx={{ fontSize: 22 }} />,
      label: 'AI',
      tooltip: t('sidebar.aiTooltip') || 'FlotaAI'
    },
  ];

  // 按用户保存的顺序对导航按钮重排：
  // - 已保存顺序里的 id 按其下标排序
  // - 未保存的新项（首次出现/新装插件视图）保持原有相对顺序，排到末尾
  const orderedMenuItems = useMemo(() => {
    if (!savedOrder || savedOrder.length === 0) return menuItems;
    const rank = new Map(savedOrder.map((id, i) => [id, i]));
    return [...menuItems].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id) : Infinity;
      const rb = rank.has(b.id) ? rank.get(b.id) : Infinity;
      if (ra !== rb) return ra - rb;
      return 0;
    });
  }, [menuItems, savedOrder]);

  const duplicatePluginIconIds = useMemo(
    () => findDuplicatePluginIconIds(orderedMenuItems),
    [orderedMenuItems]
  );

  const handleMenuClick = (itemId) => {
    setCurrentView(itemId);
  };

  // 拖动排序处理
  const handleNavDragStart = (itemId: string) => (e: React.DragEvent) => {
    setDraggingId(itemId);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', itemId);
      } catch (_) {
        // 某些环境 setData 受限，忽略
      }
    }
  };

  const handleNavDragOver = (itemId: string) => (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (itemId === draggingId) {
      setDragOverId(null);
      return;
    }
    // 鼠标在目标上半部分 → 放到前面；下半部分 → 放到后面
    const rect = e.currentTarget.getBoundingClientRect();
    const after = e.clientY - rect.top > rect.height / 2;
    setDragOverAfter(after);
    setDragOverId(itemId);
  };

  const handleNavDragLeave = (itemId) => () => {
    setDragOverId((prev) => (prev === itemId ? null : prev));
  };

  const handleNavDrop = (itemId: string) => (e: React.DragEvent) => {
    e.preventDefault();
    const sourceId = draggingId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
    if (sourceId && sourceId !== itemId) {
      const visibleIds = orderedMenuItems.map((it) => it.id);
      reorderSidebar(visibleIds, sourceId, itemId, dragOverAfter);
    }
    setDraggingId(null);
    setDragOverId(null);
  };

  const handleNavDragEnd = () => {
    setDraggingId(null);
    setDragOverId(null);
  };

  // 处理头像点击
  const handleAvatarClick = () => {
    // 增加点击计数
    const newCount = avatarClickCount + 1;
    setAvatarClickCount(newCount);

    // 点击7次启用开发者工具
    if (newCount >= 7) {
      // 显示开发者模式提示
      setShowDevMode(true);
      setTimeout(() => {
        setShowDevMode(false);
      }, 3000);

      // 切换开发者工具
      if (window.electronAPI && window.electronAPI.window && window.electronAPI.window.toggleDevTools) {
        window.electronAPI.window.toggleDevTools().then(result => {
          if (result && result.success) {
            logger.log('开发者工具已切换');
          } else if (result && result.error) {
            console.warn('切换开发者工具失败:', result.error);
          }
        }).catch(error => {
          console.error('调用开发者工具切换失败:', error);
        });
      }

      // 重置计数
      setAvatarClickCount(0);
    } else {
      // 显示欢迎消息
      setShowWelcome(true);
      setTimeout(() => {
        setShowWelcome(false);
      }, 3000);
    }
  };

  // 获取显示名称
  const displayName = userName || t('profile.defaultUser');

  return (
    <Box
      sx={{
        width: '52px',
        minWidth: '52px',
        maxWidth: '52px',
        height: '100%',
        boxSizing: 'border-box',
        // 浮在背景上的圆角胶囊，和其他面板同一种材质
        ...liquidGlassSx(theme, { opacity: paneOpacityValue }),
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingTop: '10px',
        paddingBottom: '10px',
        position: 'relative',
        zIndex: 100,
        overflow: 'visible',
        minHeight: 0,
        flexShrink: 0
      }}
    >
      {/* 头像区域 */}
      <Box
        sx={{
          position: 'relative',
          marginBottom: '7px',
        }}
      >
        <ButtonBase
          onClick={handleAvatarClick}
          aria-label={displayName}
          onMouseEnter={() => setAvatarHover(true)}
          onMouseLeave={() => setAvatarHover(false)}
          sx={{
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            backgroundColor: userAvatar ? 'transparent' : theme.palette.primary.main,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: 'none',
            overflow: 'hidden',
            cursor: 'pointer',
            // 仅过渡 box-shadow / filter，不做 transform，避免"翻车感"
            transition: `box-shadow ${NAV_DURATION}ms ${NAV_EASING}, filter ${NAV_DURATION}ms ${NAV_EASING}`,
            filter: avatarHover ? 'brightness(1.06)' : 'brightness(1)',
            '&:active': {
              filter: 'brightness(0.94)',
              transition: `filter ${NAV_DURATION_FAST}ms ${NAV_EASING}`,
            },
          }}
        >
          {userAvatar ? (
            <Box
              component="img"
              src={userAvatar}
              alt={tr('用户头像')}
              sx={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                borderRadius: '8px',
              }}
            />
          ) : (
            <AvatarIcon sx={{ color: 'white', fontSize: '20px' }} />
          )}
        </ButtonBase>

        {/* 欢迎消息气泡 */}
        <Zoom in={showWelcome}>
          <Box
            sx={{
              position: 'absolute',
              top: '0%',
              left: '60px',
              transform: 'translateY(-50%)',
              bgcolor: theme.palette.mode === 'dark' ? '#2d2d2d' : '#fff',
              color: theme.palette.mode === 'dark' ? '#fff' : '#000',
              px: 2,
              py: 1.5,
              borderRadius: 2,
              boxShadow: 3,
              whiteSpace: 'nowrap',
              border: `1px solid ${theme.palette.divider}`,
              zIndex: 1000,
              minWidth: '180px',
              '&::before': {
                content: '""',
                position: 'absolute',
                left: -8,
                top: '12px',
                width: 0,
                height: 0,
                borderTop: '8px solid transparent',
                borderBottom: '8px solid transparent',
                borderRight: `8px solid ${theme.palette.mode === 'dark' ? '#2d2d2d' : '#fff'}`,
              },
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <WavingHand sx={{ fontSize: 18, color: theme.palette.primary.main }} />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {christmasMode ? CHRISTMAS_GREETINGS[Math.floor(Math.random() * CHRISTMAS_GREETINGS.length)] : timeGreeting()}{tr('，{0}！', displayName)}</Typography>
            </Box>
          </Box>
        </Zoom>

        {/* 开发者模式提示气泡 */}
        <Zoom in={showDevMode}>
          <Box
            sx={{
              position: 'absolute',
              top: '0%',
              left: '60px',
              transform: 'translateY(-50%)',
              bgcolor: theme.palette.mode === 'dark' ? '#2d2d2d' : '#fff',
              color: theme.palette.mode === 'dark' ? '#fff' : '#000',
              px: 2,
              py: 1.5,
              borderRadius: 2,
              boxShadow: 3,
              whiteSpace: 'nowrap',
              border: `1px solid ${theme.palette.divider}`,
              zIndex: 1000,
              minWidth: '180px',
              '&::before': {
                content: '""',
                position: 'absolute',
                left: -8,
                top: '12px',
                width: 0,
                height: 0,
                borderTop: '8px solid transparent',
                borderBottom: '8px solid transparent',
                borderRight: `8px solid ${theme.palette.mode === 'dark' ? '#2d2d2d' : '#fff'}`,
              },
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Code sx={{ fontSize: 18, color: theme.palette.primary.main }} />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {t('profile.devModeEnabled')}
              </Typography>
            </Box>
          </Box>
        </Zoom>
      </Box>

      {/* 分隔线 */}
      <Box
        sx={{
          width: '32px',
          height: '1px',
          backgroundColor: theme.palette.divider,
          marginBottom: '8px',
          opacity: 0.5,
        }}
      />

      {/* 菜单项 + 最近笔记 — 图标放不下时整列纵向滚动（隐藏滚动条），设置按钮始终固定在底部 */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '2px',
          flex: 1,
          minHeight: 0,
          width: '100%',
          // 上下留 2px，避免拖拽插入线 / focus 描边被滚动容器裁掉
          paddingY: '2px',
          position: 'relative',
          overflowY: 'auto',
          overflowX: 'hidden',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        }}
      >
        <SlidingHighlight selector='[aria-current="page"]' radius={10} color={alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.18 : 0.1)} />
        {orderedMenuItems.map((item) => (
          <NavItem
            sliding
            key={item.id}
            tooltip={item.tooltip}
            tourId={item.id}
            active={currentView === item.id}
            onClick={() => handleMenuClick(item.id)}
            draggable
            isDragging={draggingId === item.id}
            isDragOver={dragOverId === item.id}
            dragOverAfter={dragOverAfter}
            onDragStart={handleNavDragStart(item.id)}
            onDragOver={handleNavDragOver(item.id)}
            onDragLeave={handleNavDragLeave(item.id)}
            onDrop={handleNavDrop(item.id)}
            onDragEnd={handleNavDragEnd}
            onContextMenu={parseWidgetViewId(item.id) ? (event) => {
              event.preventDefault();
              setWidgetMenu({ x: event.clientX, y: event.clientY, widgetId: parseWidgetViewId(item.id) });
            } : undefined}
          >
            {duplicatePluginIconIds.has(item.id) ? (
              <Box
                component="span"
                aria-hidden="true"
                data-plugin-initial
                sx={{
                  width: 20,
                  height: 20,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '13px',
                  fontWeight: 600,
                  lineHeight: 1,
                  userSelect: 'none',
                }}
              >
                {getPluginInitial(item.label)}
              </Box>
            ) : (
              React.cloneElement(item.icon, {
                sx: { fontSize: '20px' }
              })
            )}
          </NavItem>
        ))}

        {/* 最近笔记胶囊 — 仅本区域内部纵向滚动，不影响功能图标和设置按钮的位置 */}
        <RecentNotesRail />
      </Box>

      {/* 底部设置按钮 */}
      <Box
        sx={{
          marginTop: 'auto',
          paddingTop: '8px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '2px',
        }}
      >
        <Box
          sx={{
            width: '32px',
            height: '1px',
            backgroundColor: theme.palette.divider,
            marginBottom: '6px',
            opacity: 0.5,
          }}
        />
        {!isWeb && <NavItem tooltip={tr('密码箱')} active={currentView === 'vault'} onClick={() => handleMenuClick('vault')}>
          <LockIcon sx={{ fontSize: '20px' }} />
        </NavItem>}
        <NavItem
          tooltip={t('sidebar.settingsTooltip')}
          tourId="settings"
          active={currentView === 'settings'}
          onClick={() => handleMenuClick('settings')}
        >
          <Settings sx={{ fontSize: '20px' }} />
        </NavItem>
      </Box>
      <AppContextMenu
        anchor={widgetMenu}
        onClose={() => setWidgetMenu(null)}
        items={widgetMenu ? [
          {
            label: tr('新建实例'),
            icon: <Add fontSize="small" />,
            onClick: () => {
              const widget = allWidgets.find((item) => item.id === widgetMenu.widgetId);
              if (widget) createInstanceInteractive(widget);
            },
          },
          {
            label: tr('使用说明'),
            icon: <HelpOutline fontSize="small" />,
            onClick: () => {
              useWidgetStore.getState().setIntroDismissed(widgetMenu.widgetId, false);
              openWidgetHome(widgetMenu.widgetId);
            },
          },
          { divider: true },
          { label: tr('从侧边栏取消固定'), icon: <PushPinOutlined fontSize="small" />, onClick: () => useWidgetStore.getState().setPinned(widgetMenu.widgetId, false) },
        ] : []}
      />
    </Box>
  );
};

export default React.memo(Sidebar);
