import React from 'react';
import { createTheme, alpha, darken, getContrastRatio, lighten } from '@mui/material/styles';
import { ArrowDropDown, CheckCircle, Error as ErrorIcon, Info, Warning } from '../components/common/AppIcons';
import { choiceChipStyles } from './choiceChipStyles';
import { EASING, DURATION_MS } from '../utils/animationConfig';
import { createMaterials, glassSx, RADIUS } from './materials';
import type { Materials } from './materials';
import { checkboxParts } from './checkboxStyles';
import { motionStyles } from './motion';

export interface FlotaThemeCustom {
    material: Materials;
    radius: typeof RADIUS;
    surface: Record<'hover' | 'active' | 'pressed' | 'control' | 'controlHover' | 'inset' | 'insetHover'
        | 'subtleBorder' | 'strongBorder' | 'shadowSoft' | 'shadowMedium', string>;
    onWallpaper: boolean;
    gradients: { primary: string };
}

declare module '@mui/material/styles' {
    interface Theme { custom: FlotaThemeCustom }
    interface ThemeOptions { custom?: FlotaThemeCustom }
}

const checkboxIcon = React.createElement('span', { className: 'FlotaCheckbox-icon' });
const checkboxCheckedIcon = React.createElement('span', { className: 'FlotaCheckbox-icon FlotaCheckbox-iconChecked' });
const checkboxIndeterminateIcon = React.createElement('span', { className: 'FlotaCheckbox-icon FlotaCheckbox-iconIndeterminate' });
const radioIcon = React.createElement('span', { className: 'FlotaRadio-icon' });
const radioCheckedIcon = React.createElement('span', { className: 'FlotaRadio-icon FlotaRadio-iconChecked' });

/** 深色底上主色也要当文字用：不够亮就逐步调亮，到能看清为止 */
const readableOnDark = (color, background) => {
    let result = color;
    for (let step = 1; step <= 12 && getContrastRatio(result, background) < 5; step++) result = lighten(color, step * 0.06);
    return result;
};

/** 主色在深色下为了当文字用调亮过，再垫在白字后面就看不清了：实心按钮用压深一点的同一个颜色 */
const solidBehindWhite = (color) => {
    if (getContrastRatio(color, '#fff') < 3) return color; // 本来就是浅色，按钮上配的是深色字
    let result = color;
    for (let step = 1; step <= 12 && getContrastRatio(result, '#fff') < 4.5; step++) result = darken(color, step * 0.04);
    return result;
};

/**
 * Create the application theme based on mode and primary color
 * @param {string} mode - 'light' or 'dark'
 * @param {string} chosenColor - Hex color string
 * @param {object} [options]
 * @param {boolean} [options.onWallpaper] - 设了自定义壁纸：面板半透明，面板内的分组需要自己的底色
 * @returns {object} MUI Theme object
 */
export const createAppTheme = (mode = 'light', chosenColor = '#1976d2', { onWallpaper = false } = {}) => {
    // Ensure mode is valid
    const validMode = mode === 'dark' ? 'dark' : 'light';
    const isDark = validMode === 'dark';

    // Modern color palettes
    // Dark: Slate 900 / 800
    // Light: Cool Gray / White
    const backgroundDefault = isDark ? '#131315' : '#ecece8';
    const backgroundPaper = isDark ? '#1f1f22' : '#ffffff';
    const primaryColor = isDark ? readableOnDark(chosenColor, backgroundPaper) : chosenColor;

    const solidPrimary = isDark ? solidBehindWhite(primaryColor) : primaryColor;

    // 全应用的材质（菜单 / 弹窗 / 浮窗 / 横条 …）定义在 materials.js，组件用 glassSx(theme, 材质名) 取用。
    const materials = createMaterials(isDark);
    const checkboxLook = checkboxParts({ isDark, primaryColor });
    const popoverSx = glassSx({ custom: { material: materials } }, 'popover');

    // Surface tokens — 用于替换全应用的 rgba(255,255,255,0.x) / rgba(0,0,0,0.x) 硬编码
    const surface = {
        // 半透明覆盖：用于 hover/active/selected 等
        hover:    isDark ? 'rgba(255,255,255,0.06)' : 'rgba(22,22,24,0.04)',
        active:   isDark ? 'rgba(255,255,255,0.10)' : 'rgba(22,22,24,0.06)',
        pressed:  isDark ? 'rgba(255,255,255,0.14)' : 'rgba(22,22,24,0.08)',
        // 表单与嵌入面板使用同一层低对比材质，避免透明、灰底、白底混用。
        control: onWallpaper
            ? (isDark ? 'rgba(22,22,26,0.4)' : 'rgba(255,255,255,0.5)')
            : (isDark ? 'rgba(255,255,255,0.035)' : 'rgba(22,22,24,0.025)'),
        controlHover: onWallpaper
            ? (isDark ? 'rgba(30,30,34,0.5)' : 'rgba(255,255,255,0.62)')
            : (isDark ? 'rgba(255,255,255,0.055)' : 'rgba(22,22,24,0.04)'),
        // 面板内的分组底色（首页卡片、四象限等）：比面板略深一点，不用边框。
        // 设了壁纸时面板是半透明的，淡淡的深色底等于没有：壁纸里的暗块会透上来，
        // 看起来像卡片带了阴影、每张深浅不一。这时改用统一的浅玻璃底（不加投影）。
        inset: onWallpaper
            ? (isDark ? 'rgba(22,22,26,0.42)' : 'rgba(255,255,255,0.5)')
            : (isDark ? 'rgba(255,255,255,0.035)' : 'rgba(22,22,24,0.028)'),
        insetHover: onWallpaper
            ? (isDark ? 'rgba(30,30,34,0.52)' : 'rgba(255,255,255,0.62)')
            : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(22,22,24,0.05)'),
        // 细分割线
        subtleBorder:  isDark ? 'rgba(255,255,255,0.08)' : 'rgba(22,22,24,0.08)',
        strongBorder:  isDark ? 'rgba(255,255,255,0.14)' : 'rgba(22,22,24,0.12)',
        // 阴影
        shadowSoft:   isDark ? '0 4px 16px rgba(0,0,0,0.32)' : '0 4px 16px rgba(22,22,24,0.06)',
        shadowMedium: isDark ? '0 12px 32px rgba(0,0,0,0.4)' : '0 12px 32px rgba(22,22,24,0.10)',
    };

    return createTheme({
        palette: {
            mode: validMode,
            primary: {
                main: primaryColor,
            },
            secondary: {
                main: isDark ? '#a1a1aa' : '#6e6e76',
            },
            error: {
                main: isDark ? '#f87171' : '#dc2626',
            },
            warning: {
                main: isDark ? '#fbbf24' : '#b45309',
            },
            info: {
                main: isDark ? '#60a5fa' : '#2563eb',
            },
            success: {
                main: isDark ? '#34d399' : '#059669',
            },
            divider: surface.subtleBorder,
            background: {
                default: backgroundDefault,
                paper: backgroundPaper,
            },
            text: {
                primary: isDark ? '#f2f2f3' : '#1f1f22',
                secondary: isDark ? '#9d9da5' : '#66666e',
            },
            action: {
                hover: surface.hover,
                selected: surface.active,
                disabledBackground: surface.hover,
                focus: alpha(primaryColor, 0.16),
            },
        },
        shape: {
            // sx 中的数字圆角会乘以该基数：1 / 1.5 / 2 对应 8 / 12 / 16px。
            borderRadius: 8,
        },
        transitions: {
            easing: {
                easeInOut: EASING.standard,
                easeOut: EASING.decelerate,
                easeIn: EASING.accelerate,
                sharp: EASING.emphasize,
            },
            duration: {
                shortest: DURATION_MS.fast,
                shorter: DURATION_MS.fast,
                short: DURATION_MS.normal,
                standard: DURATION_MS.normal,
                complex: DURATION_MS.slow,
                enteringScreen: DURATION_MS.slow,
                leavingScreen: DURATION_MS.normal,
            },
        },
        typography: {
            fontFamily: [
                '"OPPOSans"',
                '-apple-system',
                'BlinkMacSystemFont',
                '"Segoe UI"',
                'Roboto',
                '"PingFang SC"',
                '"Microsoft YaHei"',
                '"Noto Sans SC"',
                '"Helvetica Neue"',
                'Arial',
                'sans-serif',
                '"Apple Color Emoji"',
                '"Segoe UI Emoji"',
                '"Segoe UI Symbol"',
            ].join(','),
            h1: { fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.2 },
            h2: { fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.2 },
            h3: { fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.3 },
            h4: { fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.3 },
            h5: { fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.4 },
            h6: { fontWeight: 600, letterSpacing: '0em', lineHeight: 1.4 },
            button: { fontWeight: 600, textTransform: 'none', letterSpacing: '0.01em' },
            body1: { letterSpacing: '0.01em', lineHeight: 1.6 },
            body2: { letterSpacing: '0.01em', lineHeight: 1.6 },
        },
        components: {
            MuiCssBaseline: {
                styleOverrides: {
                    ...motionStyles,
                    // 不经过 React / MUI 的界面（如预览里直接拼 DOM 的音频播放器）用它跟随主题色
                    ':root': {
                        '--flota-primary': primaryColor,
                    },
                    body: {
                        backgroundColor: backgroundDefault,
                        // 很淡的中性明暗过渡：让浮在上面的玻璃外框有东西可透，不引入颜色
                        backgroundImage: isDark
                            ? 'linear-gradient(165deg, #18181a 0%, #131315 55%, #0f0f11 100%)'
                            : 'linear-gradient(165deg, #f0f0ed 0%, #eaeae6 55%, #e4e4df 100%)',
                        backgroundAttachment: 'fixed',
                    },
                },
            },
            MuiPaper: {
                styleOverrides: {
                    root: {
                        backgroundImage: 'none',
                    },
                    elevation1: {
                        boxShadow: isDark
                            ? '0 3px 12px rgba(0, 0, 0, 0.26)'
                            : '0 3px 12px rgba(22,22,24, 0.055)',
                    },
                    elevation2: {
                        boxShadow: isDark
                            ? '0 8px 24px rgba(0, 0, 0, 0.3)'
                            : '0 8px 24px rgba(22,22,24, 0.08)',
                    }
                }
            },
            MuiButtonBase: {
                styleOverrides: {
                    root: {
                        '&.Mui-focusVisible': {
                            outline: `2px solid ${primaryColor}`,
                            outlineOffset: -2,
                        },
                    },
                },
            },
            MuiButton: {
                styleOverrides: {
                    root: {
                        borderRadius: RADIUS.sm,
                        boxShadow: 'none',
                        transition: 'background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease, color 160ms ease',
                        // 禁止 hover 位移/缩放：有些页面会在 sx 里写 transform，这里统一压掉，避免“按钮飘动”
                        '&:hover': {
                            transform: 'none !important',
                            boxShadow: 'none',
                        },
                        '&:active': {
                            transform: 'none !important',
                            boxShadow: 'none',
                        },
                    },
                    text: {
                        '&:hover': {
                            backgroundColor: alpha(primaryColor, isDark ? 0.12 : 0.08),
                        },
                    },
                    outlined: {
                        borderColor: surface.strongBorder,
                        backgroundColor: 'transparent',
                        '&:hover': {
                            borderColor: isDark ? 'rgba(255,255,255,0.24)' : 'rgba(0,0,0,0.2)',
                            backgroundColor: surface.hover,
                        },
                    },
                    contained: {
                        boxShadow: 'none',
                        '&:hover': { boxShadow: 'none' },
                    },
                    containedPrimary: {
                        backgroundColor: solidPrimary,
                        backgroundImage: 'none',
                        boxShadow: 'none',
                        '&:hover': {
                            backgroundColor: solidPrimary,
                            backgroundImage: 'none',
                            filter: 'brightness(0.94)',
                            boxShadow: 'none',
                        }
                    }
                },
            },
            MuiIconButton: {
                // 涟漪从点击处扩散并铺满按钮，再按按钮自身的圆角裁切：
                // 圆形按钮仍是圆的，圆角方形按钮（面板按钮、小窗按钮等）就是圆角方形，
                // 不会在方按钮里出现一个居中的小圆
                defaultProps: {
                    centerRipple: false,
                },
                styleOverrides: {
                    // 注意：不要在 root 设置 borderRadius，让 IconButton 维持 MUI 默认的 50%（圆形），
                    // 否则像 CalendarView / TodoList 里完成任务的勾选按钮会变成圆角方形。
                    root: {
                        transition: 'background-color 160ms ease, color 160ms ease, box-shadow 160ms ease',
                        '&:hover': {
                            backgroundColor: alpha(primaryColor, isDark ? 0.12 : 0.08),
                            boxShadow: 'none',
                        },
                        '&:active': {
                            boxShadow: 'none',
                        },
                    },
                },
            },
            MuiSwitch: {
                // 全应用统一的 iOS 风格开关：没有涟漪；按下时滑块被拉长；弹性过渡；
                // 关闭态底槽带一点内阴影；键盘聚焦时显示描边。标准 46×28，小号 36×22（同比例）。
                defaultProps: {
                    disableRipple: true,
                },
                styleOverrides: {
                    root: {
                        width: 46,
                        height: 28,
                        padding: 0,
                        overflow: 'visible',
                        '--flota-switch-travel': '18px',
                        '--flota-switch-thumb': '22px',
                        '&.MuiSwitch-sizeSmall': {
                            width: 36,
                            height: 22,
                            '--flota-switch-travel': '14px',
                            '--flota-switch-thumb': '16px',
                            '& .MuiSwitch-switchBase': { padding: 3 },
                        },
                        // 按下时滑块拉长（打开时向左拉长，关闭时向右拉长）
                        '&:active .MuiSwitch-switchBase:not(.Mui-disabled) .MuiSwitch-thumb': {
                            width: 'calc(var(--flota-switch-thumb) + 5px)',
                        },
                        '&:active .MuiSwitch-switchBase.Mui-checked:not(.Mui-disabled)': {
                            transform: 'translateX(calc(var(--flota-switch-travel) - 5px))',
                        },
                    },
                    switchBase: {
                        padding: 3,
                        transition: 'transform 260ms cubic-bezier(0.34, 1.36, 0.64, 1)',
                        '&:hover': { backgroundColor: 'transparent' },
                        '&.Mui-checked': {
                            transform: 'translateX(var(--flota-switch-travel))',
                            color: '#fff',
                            '&:hover': { backgroundColor: 'transparent' },
                            '& + .MuiSwitch-track': {
                                opacity: 1,
                                border: `1px solid ${alpha(primaryColor, isDark ? 0.5 : 0.35)}`,
                                backgroundColor: primaryColor,
                                boxShadow: `inset 0 1px 2px ${alpha('#000', 0.12)}`,
                            },
                        },
                        '&.Mui-focusVisible + .MuiSwitch-track': {
                            outline: `2px solid ${alpha(primaryColor, 0.55)}`,
                            outlineOffset: 2,
                        },
                        '&.Mui-disabled': {
                            '& .MuiSwitch-thumb': { boxShadow: 'none' },
                            '& + .MuiSwitch-track': { opacity: 0.4 },
                        },
                        '&.Mui-disabled.Mui-checked + .MuiSwitch-track': { opacity: 0.4 },
                    },
                    thumb: {
                        width: 'var(--flota-switch-thumb)',
                        height: 'var(--flota-switch-thumb)',
                        borderRadius: 999,
                        backgroundColor: '#ffffff',
                        boxShadow: isDark
                            ? '0 1px 2px rgba(0,0,0,0.4), 0 3px 8px rgba(0,0,0,0.3)'
                            : '0 1px 2px rgba(22,22,24,0.14), 0 3px 8px rgba(22,22,24,0.12)',
                        transition: 'width 200ms cubic-bezier(0.34, 1.36, 0.64, 1), box-shadow 180ms ease',
                    },
                    track: {
                        borderRadius: 999,
                        opacity: 1,
                        boxSizing: 'border-box',
                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(22,22,24,0.06)'}`,
                        backgroundColor: isDark ? 'rgba(120,120,128,0.32)' : 'rgba(120,120,128,0.2)',
                        boxShadow: isDark ? 'inset 0 1px 2px rgba(0,0,0,0.35)' : 'inset 0 1px 2px rgba(22,22,24,0.08)',
                        transition: 'background-color 220ms ease, border-color 220ms ease, box-shadow 220ms ease',
                    },
                },
            },
            MuiSlider: {
                // 与开关同一套材质：底槽带内阴影，已选段用主题色，白色滑块带投影；没有涟漪光圈，键盘聚焦显示描边
                styleOverrides: {
                    root: {
                        color: primaryColor,
                        height: 4,
                        padding: '13px 0',
                        '&.MuiSlider-sizeSmall': { height: 3 },
                    },
                    rail: {
                        opacity: 1,
                        backgroundColor: isDark ? 'rgba(120,120,128,0.32)' : 'rgba(120,120,128,0.2)',
                        boxShadow: isDark ? 'inset 0 1px 2px rgba(0,0,0,0.35)' : 'inset 0 1px 1px rgba(22,22,24,0.08)',
                    },
                    track: {
                        border: 'none',
                    },
                    thumb: {
                        width: 18,
                        height: 18,
                        backgroundColor: '#ffffff',
                        boxShadow: isDark
                            ? '0 1px 2px rgba(0,0,0,0.4), 0 3px 8px rgba(0,0,0,0.3)'
                            : '0 1px 2px rgba(22,22,24,0.14), 0 3px 8px rgba(22,22,24,0.12)',
                        transition: 'transform 160ms ease, box-shadow 160ms ease',
                        '&::before': { boxShadow: 'none' },
                        '&:hover, &.Mui-active': {
                            boxShadow: isDark
                                ? '0 1px 2px rgba(0,0,0,0.45), 0 4px 10px rgba(0,0,0,0.35)'
                                : '0 1px 2px rgba(22,22,24,0.16), 0 4px 10px rgba(22,22,24,0.16)',
                        },
                        '&.Mui-active': { transform: 'translate(-50%, -50%) scale(1.08)' },
                        '&.Mui-focusVisible': {
                            boxShadow: `0 0 0 3px ${alpha(primaryColor, 0.28)}`,
                        },
                        '.MuiSlider-sizeSmall &': { width: 14, height: 14 },
                    },
                    mark: {
                        width: 3,
                        height: 3,
                        borderRadius: '50%',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.35)' : 'rgba(22,22,24,0.25)',
                    },
                    markActive: { backgroundColor: 'rgba(255,255,255,0.85)' },
                    markLabel: { fontSize: 11, color: isDark ? 'rgba(235,235,240,0.55)' : 'rgba(22,22,24,0.5)' },
                    valueLabel: {
                        fontSize: 11,
                        fontWeight: 600,
                        borderRadius: 6,
                        padding: '2px 6px',
                        backgroundColor: isDark ? 'rgba(60,60,66,0.95)' : 'rgba(22,22,24,0.85)',
                    },
                },
            },
            MuiCheckbox: {
                defaultProps: {
                    icon: checkboxIcon,
                    checkedIcon: checkboxCheckedIcon,
                    indeterminateIcon: checkboxIndeterminateIcon,
                    disableRipple: true,
                },
                styleOverrides: {
                    root: {
                        padding: 6,
                        borderRadius: 8,
                        transition: 'background-color 150ms ease',
                        '& .FlotaCheckbox-icon': checkboxLook.box,
                        '& .FlotaCheckbox-iconChecked, & .FlotaCheckbox-iconIndeterminate': checkboxLook.checked,
                        '& .FlotaCheckbox-iconChecked::after': checkboxLook.checkmark,
                        '& .FlotaCheckbox-iconIndeterminate::after': {
                            content: '""',
                            position: 'absolute',
                            left: 4,
                            top: 7,
                            width: 8,
                            height: 2,
                            borderRadius: 2,
                            backgroundColor: '#ffffff',
                        },
                        '&:hover': {
                            backgroundColor: isDark ? 'rgba(255,255,255,0.055)' : 'rgba(22,22,24,0.045)',
                        },
                        '&.Mui-focusVisible .FlotaCheckbox-icon': {
                            boxShadow: checkboxLook.focusRing,
                        },
                        '&.Mui-disabled': {
                            opacity: 0.4,
                        },
                        '&:active .FlotaCheckbox-icon': {
                            transform: 'scale(0.92)',
                        },
                    },
                },
            },
            MuiRadio: {
                defaultProps: {
                    icon: radioIcon,
                    checkedIcon: radioCheckedIcon,
                    disableRipple: true,
                },
                styleOverrides: {
                    root: {
                        padding: 6,
                        borderRadius: '50%',
                        transition: 'background-color 150ms ease',
                        '& .FlotaRadio-icon': {
                            position: 'relative',
                            display: 'inline-block',
                            width: 18,
                            height: 18,
                            boxSizing: 'border-box',
                            borderRadius: '50%',
                            border: `1.5px solid ${alpha(isDark ? '#d1d1d5' : '#4d4d55', isDark ? 0.58 : 0.68)}`,
                            backgroundColor: isDark ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.42)',
                            transition: 'border-color 150ms ease, box-shadow 150ms ease, transform 150ms ease',
                        },
                        '& .FlotaRadio-iconChecked': {
                            borderColor: primaryColor,
                        },
                        '& .FlotaRadio-iconChecked::after': {
                            content: '""',
                            position: 'absolute',
                            inset: 4,
                            borderRadius: '50%',
                            backgroundColor: primaryColor,
                        },
                        '&:hover': {
                            backgroundColor: isDark ? 'rgba(255,255,255,0.055)' : 'rgba(22,22,24,0.045)',
                        },
                        '&.Mui-focusVisible .FlotaRadio-icon': {
                            boxShadow: `0 0 0 3px ${alpha(primaryColor, 0.22)}`,
                        },
                        '&.Mui-disabled': {
                            opacity: 0.4,
                        },
                        '&:active .FlotaRadio-icon': {
                            transform: 'scale(0.92)',
                        },
                    },
                },
            },
            MuiOutlinedInput: {
                styleOverrides: {
                    root: {
                        borderRadius: RADIUS.sm,
                        backgroundColor: surface.control,
                        transition: 'background-color 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease',
                        '&:hover': {
                            backgroundColor: surface.controlHover,
                        },
                        '&.Mui-focused': {
                            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff',
                        }
                    },
                    notchedOutline: {
                        border: `1px solid ${surface.subtleBorder}`,
                    },
                }
            },
            MuiDialog: {
                styleOverrides: {
                    paper: {
                        ...popoverSx,
                        borderRadius: RADIUS.lg,
                        // 弹窗遮罩本身已经淡入，这里补上轻微的放大上浮
                        animation: `flota-dialog-in 240ms ${EASING.standard} backwards`,
                    }
                }
            },
            MuiDialogTitle: {
                styleOverrides: {
                    root: {
                        padding: '20px 24px 12px',
                        fontSize: '1.05rem',
                        fontWeight: 700,
                        letterSpacing: '-0.01em',
                    }
                }
            },
            MuiDialogContent: {
                styleOverrides: {
                    root: {
                        padding: '12px 24px 20px',
                        fontSize: '0.9rem',
                    },
                    dividers: {
                        borderTopColor: alpha(isDark ? '#ffffff' : '#000000', isDark ? 0.08 : 0.10),
                        borderBottomColor: alpha(isDark ? '#ffffff' : '#000000', isDark ? 0.08 : 0.10),
                    }
                }
            },
            MuiDialogActions: {
                styleOverrides: {
                    root: {
                        padding: '0 24px 20px',
                        gap: 8,
                    }
                }
            },
            MuiMenu: {
                styleOverrides: {
                    paper: {
                        ...popoverSx,
                        borderRadius: RADIUS.md,
                    }
                }
            },
            MuiPopover: {
                styleOverrides: {
                    paper: {
                        ...popoverSx,
                        borderRadius: RADIUS.md,
                    }
                }
            },
            MuiAutocomplete: {
                styleOverrides: {
                    paper: {
                        ...popoverSx,
                        borderRadius: RADIUS.md,
                    }
                }
            },
            MuiSnackbar: {
                styleOverrides: {
                    // 顶部提示落在 46px 标题栏之下，不盖住栏里的多选按钮；sm 断点要单独覆盖 MUI 自带的 24px
                    root: ({ ownerState }) => (ownerState.anchorOrigin?.vertical === 'top'
                        ? { top: 54, '@media (min-width: 600px)': { top: 54 } }
                        : {}),
                }
            },
            MuiSnackbarContent: {
                styleOverrides: {
                    root: {
                        ...popoverSx,
                        borderRadius: RADIUS.md,
                        color: isDark ? '#fafafa' : '#1f1f22',
                    }
                }
            },
            MuiMenuList: {
                styleOverrides: {
                    root: {
                        paddingTop: 8,
                        paddingBottom: 8,
                    }
                }
            },
            MuiMenuItem: {
                styleOverrides: {
                    root: {
                        minHeight: 40,
                        fontSize: '0.875rem',
                        lineHeight: 1.6,
                        borderRadius: RADIUS.sm,
                        marginLeft: 6,
                        marginRight: 6,
                        marginTop: 2,
                        marginBottom: 2,
                        // 菜单打开时第一项会自动获得焦点：用底色表示即可，再描蓝框像是已经选中
                        '&.Mui-focusVisible': { outline: 'none' },
                    }
                }
            },
            MuiInputLabel: {
                styleOverrides: {
                    root: {
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        letterSpacing: '0.005em',
                    }
                }
            },
            MuiSelect: {
                defaultProps: { IconComponent: ArrowDropDown },
                styleOverrides: {
                    select: {
                        fontSize: '0.9rem',
                        paddingTop: 10,
                        paddingBottom: 10,
                    },
                    icon: {
                        opacity: 0.75,
                    }
                }
            },
            MuiAlert: {
                defaultProps: {
                    iconMapping: {
                        success: React.createElement(CheckCircle),
                        error: React.createElement(ErrorIcon),
                        info: React.createElement(Info),
                        warning: React.createElement(Warning),
                    },
                },
            },
            // 标签：实心蓝色药丸换成浅底色小标签，圆角收小
            MuiChip: {
                styleOverrides: {
                    root: ({ ownerState, theme }) => ({
                        borderRadius: RADIUS.sm,
                        fontWeight: 500,
                        // 统一可点击选项；状态和可删除标签仍保留各自的语义色。
                        ...(['default', 'primary'].includes(ownerState.color || 'default') && {
                            '&&.MuiChip-clickable': {
                                ...choiceChipStyles(theme, ownerState.color === 'primary'),
                                '& .MuiChip-label': { paddingLeft: 9, paddingRight: 9 },
                                '& .MuiChip-icon': { color: 'inherit', fontSize: 15 },
                            },
                        }),
                    }),
                    filled: {
                        '&.MuiChip-colorPrimary': {
                            backgroundColor: alpha(primaryColor, isDark ? 0.2 : 0.1),
                            color: isDark ? '#ffffff' : primaryColor,
                        },
                        '&.MuiChip-colorPrimary.MuiChip-clickable:hover': {
                            backgroundColor: alpha(primaryColor, isDark ? 0.28 : 0.16),
                        },
                        '&.MuiChip-colorDefault': {
                            backgroundColor: surface.active,
                        },
                    },
                    outlined: {
                        borderColor: surface.strongBorder,
                    },
                    iconColorPrimary: {
                        color: 'inherit',
                    },
                },
            },
            MuiDrawer: {
                styleOverrides: {
                    paper: {
                        backgroundColor: backgroundDefault,
                        borderRight: 'none',
                    }
                }
            },
            MuiListItemButton: {
                styleOverrides: {
                    root: {
                        borderRadius: RADIUS.sm,
                        margin: '4px 8px',
                        transition: 'background-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease',
                        '&:hover': {
                            transform: 'none !important',
                        },
                        '&:active': {
                            transform: 'none !important',
                        },
                        '&.Mui-selected': {
                            backgroundColor: alpha(primaryColor, isDark ? 0.16 : 0.1),
                            '&:hover': {
                                backgroundColor: alpha(primaryColor, isDark ? 0.22 : 0.14),
                                transform: 'none !important',
                            },
                        },
                    }
                }
            },
            MuiListItemText: {
                defaultProps: {
                    primaryTypographyProps: {
                        variant: 'body2',
                        fontWeight: 600,
                    },
                    secondaryTypographyProps: {
                        variant: 'caption',
                        color: 'text.secondary',
                    },
                },
                styleOverrides: {
                    root: {
                        // 恢复列表项的默认“呼吸感”，避免整体高度被压扁
                        marginTop: 4,
                        marginBottom: 4,
                    },
                    primary: {
                        lineHeight: 1.6,
                    },
                    secondary: {
                        display: 'block',
                        marginTop: 4,
                        lineHeight: 1.6,
                    }
                }
            }
        },
        // Custom theme properties for easy access in components
        custom: {
            material: materials,
            radius: RADIUS,
            surface,
            onWallpaper,
            gradients: {
                primary: `linear-gradient(135deg, ${primaryColor} 0%, ${alpha(primaryColor, 0.8)} 100%)`,
            }
        }
    });
};
