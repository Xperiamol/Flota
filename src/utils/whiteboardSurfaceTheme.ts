import { alpha } from '@mui/material/styles'
import { createMaterials } from '../styles/materials'

// 深色主题由 Excalidraw 把整张画布反色实现，背景必须按浅色存。早期版本在深色模式下自动写入过
// #1e1e1e / #121212（都不在画布背景预设里），反色后反而成了浅灰，读取时当作默认白底。
export const canvasBackground = color => (!color || /^#(1e1e1e|121212)$/i.test(color) ? '#ffffff' : color)

export const createWhiteboardSurfaceTokens = ({ isDark, primaryColor }) => {
  const accent = primaryColor || '#1976d2'
  const text = isDark ? '#f2f2f3' : '#1f1f22'
  const muted = isDark ? '#9d9da5' : '#6e6e76'
  // 与 MUI 浮层共用同一种材质（styles/materials.js 的 popover），白板菜单不做成独立的实心卡片。
  const popover = createMaterials(isDark).popover
  const glassBackground = popover.backgroundColor
  const glassBackgroundImage = popover.backgroundImage
  const glassBorder = popover.border
  const glassShadow = popover.boxShadow
  const hover = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(22,22,24,0.04)'
  const pressed = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(22,22,24,0.10)'
  const selected = alpha(accent, isDark ? 0.22 : 0.12)
  const selectedBorder = alpha(accent, isDark ? 0.52 : 0.34)

  return {
    accent,
    text,
    muted,
    glassBackground,
    glassBackgroundImage,
    glassBorder,
    glassBlur: popover.backdropFilter,
    glassShadow,
    hover,
    pressed,
    selected,
    selectedBorder,
  }
}

// Apply Flota's shared floating-surface vocabulary to Excalidraw's controls.
export const createWhiteboardSurfaceSx = ({ isDark, primaryColor }) => {
  const tokens = createWhiteboardSurfaceTokens({ isDark, primaryColor })
  const {
    accent,
    text,
    muted,
    glassBackground,
    glassBackgroundImage,
    glassBorder,
    glassBlur,
    glassShadow,
    hover,
    pressed,
    selected,
    selectedBorder,
  } = tokens

  // Excalidraw 在 .excalidraw / .theme--dark 上声明了自己的变量，设在外层容器上会被盖掉。
  const variables = {
    '--color-primary': accent,
    '--color-primary-hover': accent,
    '--color-primary-darker': accent,
    '--color-primary-darkest': accent,
    '--color-selection': accent,
    '--color-on-primary-container': accent,
    '--color-surface-primary-container': selected,
    '--button-selected-bg': selected,
    '--button-selected-hover-bg': alpha(accent, isDark ? 0.28 : 0.17),
    '--button-selected-border': selectedBorder,
    '--button-color': accent,
    '--island-bg-color': glassBackground,
    '--popup-bg-color': glassBackground,
    '--text-primary-color': text,
    '--icon-fill-color': muted,
    '--keybinding-color': muted,
    '--color-slider-track': selectedBorder,
    '--color-slider-thumb': accent,
  }

  return {
    '& .excalidraw, & .excalidraw.theme--dark': variables,
    '& .excalidraw .HintViewer': { display: 'none !important' },
    '& .excalidraw .App-menu_top': {
      position: 'relative !important',
      // 顶部对齐：属性面板展开会撑高这一行，居中对齐会让菜单和素材库按钮跟着往下跳。
      alignItems: 'start !important',
      gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr) !important',
      gap: '12px !important',
    },
    '& .excalidraw .App-menu_top > *': { alignSelf: 'start' },
    // 两侧按钮高 40，中间工具条高 48：下移 4px 共用一条中线。
    '& .excalidraw .App-menu_top > .App-menu_top__left': {
      gridColumn: '1 !important',
      marginTop: '4px',
    },
    '& .excalidraw .App-menu_top > .shapes-section': {
      position: 'absolute !important',
      top: '0 !important',
      left: '50% !important',
      transform: 'translateX(-50%) !important',
      zIndex: 3,
    },
    '& .excalidraw .shapes-section > :not(.flota-whiteboard-toolbar), & .excalidraw .App-top-bar section:has(.App-toolbar--mobile) > :not(.flota-whiteboard-toolbar)': {
      display: 'none !important',
    },
    '& .excalidraw .layer-ui__wrapper__top-right': {
      gridColumn: '3 !important',
      marginTop: '4px',
      alignItems: 'center',
      justifyContent: 'flex-end',
      zIndex: 2,
    },

    // The native toolbar remains mounted for Excalidraw internals. Flota's
    // toolbar is portalled into the same stable slot and owns the visible UI.
    '& .excalidraw footer.App-toolbar': {
      background: 'transparent !important',
      border: 'none !important',
      boxShadow: 'none !important',
    },
    '& .excalidraw .Island.App-toolbar': {
      height: 'fit-content',
      padding: '4px !important',
      backgroundColor: `${glassBackground} !important`,
      backgroundImage: `${glassBackgroundImage} !important`,
      backdropFilter: `${glassBlur} !important`,
      WebkitBackdropFilter: `${glassBlur} !important`,
      border: `${glassBorder} !important`,
      borderRadius: '12px !important',
      boxShadow: `${glassShadow} !important`,
      overflow: 'visible',
    },
    '& .excalidraw .Island.App-toolbar::before': { display: 'none !important' },
    '& .excalidraw .App-toolbar-content': {
      gap: '2px',
      background: 'transparent !important',
    },
    '& .excalidraw .App-toolbar-container .ToolIcon__icon': {
      border: '1px solid transparent !important',
      borderRadius: '8px !important',
      background: 'transparent !important',
      boxShadow: 'none !important',
      transition: 'background-color 120ms ease, border-color 120ms ease, color 120ms ease',
    },
    '& .excalidraw .App-toolbar-container .ToolIcon__icon:hover': {
      background: `${hover} !important`,
      color: `${text} !important`,
    },
    '& .excalidraw .App-toolbar-container .ToolIcon .ToolIcon_type_radio:checked + .ToolIcon__icon, & .excalidraw .App-toolbar-container .ToolIcon .ToolIcon_type_checkbox:checked + .ToolIcon__icon, & .excalidraw .App-toolbar-container .ToolIcon--selected .ToolIcon__icon': {
      background: `${selected} !important`,
      borderColor: `${selectedBorder} !important`,
      color: `${accent} !important`,
      '--icon-fill-color': accent,
      '--keybinding-color': accent,
    },
    '& .excalidraw .App-toolbar__divider': {
      marginInline: '4px',
      opacity: 1,
      borderColor: `${isDark ? alpha('#ffffff', 0.08) : alpha('#161618', 0.08)} !important`,
    },

    // Main menu and library use the same control geometry.
    '& .excalidraw .main-menu-trigger, & .excalidraw .sidebar-trigger': {
      minWidth: '40px',
      height: '40px',
      padding: '0 11px',
      border: `${glassBorder} !important`,
      borderRadius: '10px !important',
      backgroundColor: `${glassBackground} !important`,
      backgroundImage: `${glassBackgroundImage} !important`,
      backdropFilter: `${glassBlur} !important`,
      WebkitBackdropFilter: `${glassBlur} !important`,
      color: `${muted} !important`,
      boxShadow: `${glassShadow} !important`,
      fontSize: '12px',
      fontWeight: 650,
      whiteSpace: 'nowrap',
    },
    '& .excalidraw .main-menu-trigger:hover, & .excalidraw .sidebar-trigger:hover': {
      backgroundColor: `${hover} !important`,
      color: `${text} !important`,
      borderColor: `${alpha(accent, 0.28)} !important`,
    },
    '& .excalidraw .sidebar-trigger.active': {
      background: `${selected} !important`,
      color: `${accent} !important`,
      borderColor: `${selectedBorder} !important`,
    },

    // Bottom action groups, including Flota's fit and restore buttons.
    '& .excalidraw .zoom-actions, & .excalidraw .undo-redo-buttons': {
      display: 'flex',
      alignItems: 'stretch',
      backgroundColor: `${glassBackground} !important`,
      backgroundImage: `${glassBackgroundImage} !important`,
      backdropFilter: `${glassBlur} !important`,
      WebkitBackdropFilter: `${glassBlur} !important`,
      border: `${glassBorder} !important`,
      borderRadius: '10px !important',
      boxShadow: `${glassShadow} !important`,
      overflow: 'hidden',
    },
    '& .excalidraw .zoom-actions .zoom-button, & .excalidraw .undo-redo-buttons button, & .excalidraw .flota-native-control': {
      width: '36px',
      height: '36px',
      minWidth: '36px',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 0,
      border: '0 !important',
      borderRight: `1px solid ${isDark ? alpha('#ffffff', 0.08) : alpha('#161618', 0.08)} !important`,
      borderRadius: '0 !important',
      background: 'transparent !important',
      color: `${muted} !important`,
      cursor: 'pointer',
    },
    '& .excalidraw .zoom-actions > :last-child, & .excalidraw .undo-redo-buttons > :last-child button': {
      borderRight: '0 !important',
    },
    '& .excalidraw .zoom-actions .zoom-button:hover, & .excalidraw .undo-redo-buttons button:hover, & .excalidraw .flota-native-control:hover': {
      background: `${hover} !important`,
      color: `${text} !important`,
    },
    '& .excalidraw .zoom-actions .zoom-button:active, & .excalidraw .undo-redo-buttons button:active, & .excalidraw .flota-native-control:active': {
      background: `${pressed} !important`,
    },
    '& .excalidraw .reset-zoom-button': { width: '56px !important' },
    '& .excalidraw .flota-native-control svg': { width: 18, height: 18 },
    '& .excalidraw .flota-native-control:focus-visible': {
      outline: `2px solid ${accent}`,
      outlineOffset: '-3px',
    },

    // Mobile Excalidraw wraps its property sheet and footer in one full-width
    // island. Keep the shared floating property card separate from the footer.
    '& .excalidraw .App-bottom-bar > .Island': {
      background: 'transparent !important',
      boxShadow: 'none !important',
      border: '0 !important',
      overflow: 'visible',
      pointerEvents: 'none',
    },
    '& .excalidraw .App-mobile-menu': {
      position: 'absolute !important',
      pointerEvents: 'auto',
      margin: '0 !important',
    },
    '& .excalidraw .App-bottom-bar footer.App-toolbar': {
      width: 'fit-content',
      maxWidth: '100%',
      pointerEvents: 'auto',
      backgroundColor: `${glassBackground} !important`,
      backgroundImage: `${glassBackgroundImage} !important`,
      border: `${glassBorder} !important`,
      borderRadius: '10px',
      boxShadow: `${glassShadow} !important`,
    },
    '& .excalidraw .App-bottom-bar .ToolIcon__icon': {
      borderRadius: '8px',
      transition: 'background-color 120ms ease, color 120ms ease, transform 80ms ease',
      '&:hover': { backgroundColor: hover },
      '&:active': { backgroundColor: pressed, transform: 'scale(.94)' },
    },

    // Contextual property card
    '& .excalidraw .App-menu__left, & .excalidraw .App-mobile-menu': {
      width: '220px',
      padding: '44px 12px 12px !important',
      backgroundColor: `${glassBackground} !important`,
      backgroundImage: `${glassBackgroundImage} !important`,
      backdropFilter: `${glassBlur} !important`,
      WebkitBackdropFilter: `${glassBlur} !important`,
      border: `${glassBorder} !important`,
      borderRadius: '12px',
      boxShadow: `${glassShadow} !important`,
      overflowY: 'auto',
      overscrollBehavior: 'contain',
    },
    '& .excalidraw .App-menu__left .panelColumn, & .excalidraw .App-mobile-menu .panelColumn': {
      padding: '0 !important',
      background: 'transparent !important',
      border: '0 !important',
      boxShadow: 'none !important',
      overflow: 'visible',
    },
    '& .excalidraw .flota-properties-header': {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: '40px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '0 6px 0 12px',
      color: text,
      borderBottom: `1px solid ${isDark ? alpha('#ffffff', 0.08) : alpha('#161618', 0.08)}`,
      fontSize: '12px',
      fontWeight: 650,
      letterSpacing: '.02em',
    },
    '& .excalidraw .flota-properties-header button': {
      width: '30px', height: '30px', minWidth: '30px', borderRight: '0 !important', borderRadius: '7px !important',
    },

    // Native popups keep their behavior while sharing Flota's glass menu style.
    '& .excalidraw .dropdown-menu .dropdown-menu-container, & .excalidraw .context-menu, & .excalidraw [data-radix-popper-content-wrapper] .Island, & .excalidraw .Modal__content': {
      backgroundColor: `${glassBackground} !important`,
      backgroundImage: `${glassBackgroundImage} !important`,
      border: `${glassBorder} !important`,
      borderRadius: '12px !important',
      boxShadow: `${glassShadow} !important`,
      backdropFilter: `${glassBlur} !important`,
      WebkitBackdropFilter: `${glassBlur} !important`,
    },
    '& .excalidraw .dropdown-menu-item, & .excalidraw .context-menu-item': {
      minHeight: '36px',
      margin: '2px 6px',
      width: 'calc(100% - 12px)',
      borderRadius: '10px',
    },
    '& .excalidraw .dropdown-menu-item:hover, & .excalidraw .context-menu-item:hover, & .excalidraw .dropdown-menu-item:focus, & .excalidraw .context-menu-item:focus': {
      background: `${hover} !important`,
      color: `${text} !important`,
    },
    '& .excalidraw .dropdown-menu-item:active, & .excalidraw .context-menu-item:active': {
      background: `${pressed} !important`,
    },
    '& .excalidraw .context-menu-item:hover .context-menu-item__label, & .excalidraw .context-menu-item:hover .context-menu-item__shortcut': {
      color: `${text} !important`,
    },
    '& .excalidraw .flota-context-menu-item': {
      color: `${text} !important`,
    },
    '& .excalidraw .context-menu-item-separator': {
      borderTopColor: isDark ? alpha('#ffffff', 0.08) : alpha('#161618', 0.08),
    },
    // 只有选中图片时才往里放东西，空着时不能占一条空白。
    '& .excalidraw .flota-context-menu-host:empty': { display: 'none' },
    '& .excalidraw .flota-context-menu-host': {
      marginBottom: '4px',
      paddingBottom: '4px',
      borderBottom: `1px solid ${isDark ? alpha('#ffffff', 0.08) : alpha('#161618', 0.08)}`,
    },
    '& .excalidraw input, & .excalidraw textarea, & .excalidraw select': {
      borderRadius: '8px',
    },
    '@media (max-width: 760px)': {
      '& .excalidraw .App-menu_top': { gap: '6px !important' },
    },
  }
}
