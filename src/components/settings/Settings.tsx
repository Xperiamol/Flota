import { tr } from '../../utils/tr.ts'
import React, { useState, useEffect } from 'react';
import {
    MenuItem,
    Box,
    ButtonBase,
    Typography,
    Paper,
    Switch,
    Button,
    TextField,
    Alert,
    Snackbar,
    Divider,
    List,
    ListItem,

    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    LinearProgress,
    Chip,
    Tooltip,

    Portal,
    Slider,
    useTheme
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import {
    GetApp as ImportIcon,
    MoreVert,
    EditNote,
    AutoAwesome,
    Brightness4,
    Brightness7,
    Computer,
    Launch,
    AccountCircle,
    PhotoCamera,
    Delete,
    Restore,
    CheckCircle,
    Warning as WarningIcon,
    Code as CodeIcon,
    Visibility as VisibilityIcon,
    Image as ImageIcon,
    ContentCopy as ContentCopyIcon
} from '../common/AppIcons';
import { useStore } from '../../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import ShortcutInput from '../common/ShortcutInput';
import CloudSyncSettings from '../sync/CloudSyncSettings';
import AISettings from '../ai/AISettings';
import STTSettings from './STTSettings';
import Mem0Settings from './Mem0Settings';
import ProxySettings from './ProxySettings';
import MCPSettings from './MCPSettings';
import TrashRetentionSetting from './TrashRetentionSetting';
import { SettingRow, SettingBlock, SettingGroupLabel } from './SettingRow';
import DesktopCardSettings from './DesktopCardSettings';
import AppUpdateCard from './AppUpdateCard';
import { usePrefsStore } from '../../store/usePrefsStore';
import SegmentedControl from '../common/SegmentedControl';
import FileTypesSetting from './FileTypesSetting';
import OpenSourceLicenses from './OpenSourceLicenses';
import { BrowserNotificationSetting } from '../todos/WebReminders';
import { isWeb } from '../../utils/isWeb';
import { pickFiles, readAsDataUrl } from '../../utils/pickFiles';
import ClipperSettings from './ClipperSettings';
import ConnectPhoneSettings from '../sync/ConnectPhoneSettings';
import UsageWaveCard from '../common/UsageWaveCard';
import ObsidianImportExport from '../ObsidianImportExport/ObsidianImportExport';
import { SUPPORTED_LANGUAGES, t, initI18n } from '../../utils/i18n';
import {
    DEFAULT_SHORTCUTS,
    SHORTCUT_CATEGORIES,
    getShortcutsByCategory,
    checkShortcutConflict,
    resetShortcutsToDefault,
    isMacPlatform
} from '../../utils/shortcutUtils';
import shortcutManager from '../../utils/ShortcutManager';
import { useError } from '../common/ErrorProvider';
import { ALL_TOOLBAR_ITEMS, DEFAULT_TOOLBAR_ORDER, DEFAULT_FLOATING_ORDER } from '../editor/MarkdownToolbar';
import { ALL_CONTEXT_MENU_ITEMS, CONTEXT_MENU_ITEM_LABELS, DEFAULT_CONTEXT_MENU_ITEMS } from '../editor/contextMenuConfig';
import { TEXTURE_STYLES, getPatternBackgroundStyle, normalizeTextureId } from '../../utils/patternStyles';
import { sectionTitleSx, settingsRowSx, settingsSectionSx, colorPresetSwatchSx } from '../../styles/commonStyles';
import logger from '../../utils/logger';
import { useHomeStore, STARTUP_VIEWS } from '../../store/useHomeStore';
import { keepUserChoice } from '../../utils/holiday.ts';
import type { AlertColor } from '@mui/material'

function TabPanel({ children, value, index, ...other }) {
    return (
        <div
            role="tabpanel"
            hidden={value !== index}
            id={`settings-tabpanel-${index}`}
            aria-labelledby={`settings-tab-${index}`}
            {...other}
        >
            {value === index && (
                <Box sx={{ p: 3, maxWidth: 980, mx: 'auto' }}>
                    {children}
                </Box>
            )}
        </div>
    );
}

/* ── 编辑器设置面板（指针拖拽） ── */
function EditorSettingsPanel({ aiPanelMode, setAiPanelMode, toolbarOrder, setToolbarOrder, floatingPanelItems, setFloatingPanelItems, contextMenuItems, setContextMenuItems }) {
    const allItemIds = Object.keys(ALL_TOOLBAR_ITEMS)

    const [localToolbar, setLocalToolbar] = React.useState(toolbarOrder || DEFAULT_TOOLBAR_ORDER)
    const [localFloating, setLocalFloating] = React.useState(floatingPanelItems || DEFAULT_FLOATING_ORDER)
    const enabledContextItems = contextMenuItems || DEFAULT_CONTEXT_MENU_ITEMS

    /* ── 指针拖拽状态 ── */
    const [drag, setDrag] = React.useState(null)         // { id, source } | null
    const [pointer, setPointer] = React.useState(null)   // { x, y } | null
    const [hoverZone, setHoverZone] = React.useState(null)
    const [tbInsertIdx, setTbInsertIdx] = React.useState(-1)
    const [fpInsertIdx, setFpInsertIdx] = React.useState(-1)

    const toolbarZoneRef = React.useRef(null)
    const floatingZoneRef = React.useRef(null)
    const recycleZoneRef = React.useRef(null)

    // 用 ref 镜像可变状态，避免 pointermove/pointerup 闭包陈旧
    const dragRef = React.useRef(null)
    const tbInsertIdxRef = React.useRef(-1)
    const fpInsertIdxRef = React.useRef(-1)
    const localToolbarRef = React.useRef(localToolbar)
    const localFloatingRef = React.useRef(localFloating)
    React.useEffect(() => { localToolbarRef.current = localToolbar }, [localToolbar])
    React.useEffect(() => { localFloatingRef.current = localFloating }, [localFloating])

    React.useEffect(() => { setLocalToolbar(toolbarOrder || DEFAULT_TOOLBAR_ORDER) }, [toolbarOrder])
    React.useEffect(() => { setLocalFloating(floatingPanelItems || DEFAULT_FLOATING_ORDER) }, [floatingPanelItems])

    const toolbarIds = localToolbar.filter(id => id !== '|')
    const recycleIds = allItemIds.filter(id => !toolbarIds.includes(id) && !localFloating.includes(id))

    const persistEditorSettings = React.useCallback((updates) => {
        const payload = Object.fromEntries(Object.entries(updates).map(([key, value]) => [
            key,
            {
                value,
                type: value === null ? 'json' : Array.isArray(value) ? 'array' : typeof value,
            },
        ]))
        const request = window.electronAPI?.settings?.setMultiple?.(payload)
        request?.catch?.((error) => {
            console.error('Failed to persist editor settings:', error)
        })
    }, [])

    const save = React.useCallback((tb, fp) => {
        setToolbarOrder(tb)
        const isDefault = JSON.stringify(fp) === JSON.stringify(DEFAULT_FLOATING_ORDER)
        const nextFloating = isDefault ? null : fp
        setFloatingPanelItems(nextFloating)
        persistEditorSettings({
            toolbarOrder: tb,
            floatingPanelItems: nextFloating,
        })
    }, [persistEditorSettings, setToolbarOrder, setFloatingPanelItems])

    /* ── 区域检测 ── */
    const getZoneAtPoint = React.useCallback((x, y) => {
        for (const [zone, ref] of [['toolbar', toolbarZoneRef], ['floating', floatingZoneRef], ['recycle', recycleZoneRef]] as const) {
            const el = ref.current
            if (!el) continue
            const r = el.getBoundingClientRect()
            if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return zone
        }
        return null
    }, [])

    /* 计算工具栏插入位置 */
    const computeTbInsertIdx = React.useCallback((x, y) => {
        const el = toolbarZoneRef.current
        if (!el) return -1
        const chips = el.querySelectorAll('[data-tb-idx]')
        if (chips.length === 0) return 0
        for (let i = 0; i < chips.length; i++) {
            const r = chips[i].getBoundingClientRect()
            if (y >= r.top - 4 && y <= r.bottom + 4 && x < r.left + r.width / 2) {
                return parseInt(chips[i].dataset.tbIdx)
            }
        }
        return localToolbarRef.current.length
    }, [])

    /* 计算浮动面板插入位置 */
    const computeFpInsertIdx = React.useCallback((x, y) => {
        const el = floatingZoneRef.current
        if (!el) return -1
        const chips = el.querySelectorAll('[data-fp-idx]')
        if (chips.length === 0) return 0
        for (let i = 0; i < chips.length; i++) {
            const r = chips[i].getBoundingClientRect()
            if (y >= r.top - 4 && y <= r.bottom + 4 && x < r.left + r.width / 2) {
                return parseInt(chips[i].dataset.fpIdx)
            }
        }
        return localFloatingRef.current.length
    }, [])

    /* ── 指针事件（document 级别监听） ── */
    React.useEffect(() => {
        if (!drag) return
        dragRef.current = drag

        const onMove = (e) => {
            e.preventDefault()
            const { clientX: x, clientY: y } = e
            setPointer({ x, y })
            const zone = getZoneAtPoint(x, y)
            setHoverZone(zone)
            if (zone === 'toolbar') {
                const idx = computeTbInsertIdx(x, y)
                tbInsertIdxRef.current = idx
                setTbInsertIdx(idx)
                fpInsertIdxRef.current = -1
                setFpInsertIdx(-1)
            } else if (zone === 'floating') {
                const idx = computeFpInsertIdx(x, y)
                fpInsertIdxRef.current = idx
                setFpInsertIdx(idx)
                tbInsertIdxRef.current = -1
                setTbInsertIdx(-1)
            } else {
                tbInsertIdxRef.current = -1
                setTbInsertIdx(-1)
                fpInsertIdxRef.current = -1
                setFpInsertIdx(-1)
            }
        }

        const onUp = (e) => {
            const targetZone = getZoneAtPoint(e.clientX, e.clientY)
            const d = dragRef.current
            if (d && targetZone) {
                let tb = [...localToolbarRef.current]
                let fp = [...localFloatingRef.current]
                const { id, source } = d

                // 从原位置移除
                if (source === 'toolbar') tb = tb.filter(v => v !== id)
                if (source === 'floating') fp = fp.filter(v => v !== id)

                // 添加到目标
                if (targetZone === 'toolbar') {
                    let idx = tbInsertIdxRef.current
                    if (source === 'toolbar') {
                        const origIdx = localToolbarRef.current.indexOf(id)
                        if (origIdx >= 0 && idx > origIdx) idx = Math.max(0, idx - 1)
                    }
                    if (idx >= 0 && idx < tb.length) tb.splice(idx, 0, id)
                    else tb.push(id)
                } else if (targetZone === 'floating') {
                    let idx = fpInsertIdxRef.current
                    if (source === 'floating') {
                        const origIdx = localFloatingRef.current.indexOf(id)
                        if (origIdx >= 0 && idx > origIdx) idx = Math.max(0, idx - 1)
                    }
                    if (idx >= 0 && idx < fp.length) fp.splice(idx, 0, id)
                    else fp.push(id)
                }
                // recycle: 只要从原位置移除即可

                tb = cleanSeps(tb)
                localToolbarRef.current = tb
                localFloatingRef.current = fp
                setLocalToolbar(tb)
                setLocalFloating(fp)
                save(tb, fp)
            }
            setDrag(null)
            setPointer(null)
            setHoverZone(null)
            setTbInsertIdx(-1)
            setFpInsertIdx(-1)
            dragRef.current = null
            tbInsertIdxRef.current = -1
            fpInsertIdxRef.current = -1
        }

        window.addEventListener('pointermove', onMove, { passive: false })
        window.addEventListener('pointerup', onUp)
        return () => {
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
        }
    }, [drag, getZoneAtPoint, computeTbInsertIdx, computeFpInsertIdx, save])

    const startDrag = React.useCallback((e, id, source) => {
        e.preventDefault()
        setDrag({ id, source })
        setPointer({ x: e.clientX, y: e.clientY })
    }, [])

    const handleReset = () => {
        setLocalToolbar(DEFAULT_TOOLBAR_ORDER)
        setLocalFloating(DEFAULT_FLOATING_ORDER)
        setToolbarOrder(null)
        setFloatingPanelItems(null)
        setContextMenuItems(null)
        persistEditorSettings({
            toolbarOrder: null,
            floatingPanelItems: null,
            contextMenuItems: null,
        })
    }

    const toggleContextItem = (id) => {
        const next = enabledContextItems.includes(id)
            ? enabledContextItems.filter(item => item !== id)
            : ALL_CONTEXT_MENU_ITEMS.filter(item => item === id || enabledContextItems.includes(item))
        const isDefault = JSON.stringify(next) === JSON.stringify(DEFAULT_CONTEXT_MENU_ITEMS)
        const nextItems = isDefault ? null : next
        setContextMenuItems(nextItems)
        persistEditorSettings({ contextMenuItems: nextItems })
    }

    const changeAiPanelMode = (mode) => {
        setAiPanelMode(mode)
        persistEditorSettings({ aiPanelMode: mode })
    }

    const aiModeChips = [
        { value: 'selection', label: tr('右键选中文本') },
        { value: 'always', label: tr('始终显示') },
        { value: 'disabled', label: tr('禁用') },
    ]

    /* ── 渲染单个 chip ── */
    const renderChip = (id, source, tbIdx?: number, fpIdx?: number) => {
        const def = ALL_TOOLBAR_ITEMS[id]
        if (!def) return null
        const Icon = def.icon
        const isDragged = drag?.id === id
        return (
            <Tooltip title={def.label} placement="top" enterDelay={400} disableInteractive
                open={drag ? false : undefined}>
                <Box
                    data-tb-idx={tbIdx != null ? tbIdx : undefined}
                    data-fp-idx={fpIdx != null ? fpIdx : undefined}
                    onPointerDown={(e) => startDrag(e, id, source)}
                    sx={{
                        width: 32, height: 32, borderRadius: '8px',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        bgcolor: 'action.hover', color: 'text.secondary',
                        cursor: drag ? 'grabbing' : 'grab',
                        transition: isDragged ? 'none' : 'all 0.15s ease',
                        '&:hover': drag ? {} : { bgcolor: 'action.focus' },
                        '& .MuiSvgIcon-root': { fontSize: 16 },
                        opacity: isDragged ? 0.25 : 1,
                        userSelect: 'none', touchAction: 'none',
                    }}
                >
                    {Icon ? <Icon /> : <Typography sx={{ fontSize: 11, fontWeight: 700 }}>{def.label?.[0]}</Typography>}
                </Box>
            </Tooltip>
        )
    }

    /* ── 拖拽幽灵（Portal 到 body，避免 overflow 裁剪 / transform 偏移） ── */
    const renderGhost = () => {
        if (!drag || !pointer) return null
        const def = ALL_TOOLBAR_ITEMS[drag.id]
        if (!def) return null
        const Icon = def.icon
        return (
            <Portal>
                <Box sx={{
                    position: 'fixed', zIndex: 99999, pointerEvents: 'none',
                    left: pointer.x - 16, top: pointer.y - 16,
                }}>
                    <Box sx={{
                        width: 32, height: 32, borderRadius: '6px',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        bgcolor: 'primary.main', color: 'primary.contrastText',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.26)',
                        '& .MuiSvgIcon-root': { fontSize: 16 },
                    }}>
                        {Icon ? <Icon /> : <Box sx={{ fontSize: 11, fontWeight: 700 }}>{def.label?.[0]}</Box>}
                    </Box>
                </Box>
            </Portal>
        )
    }

    /* ── 插入位置指示条 ── */
    const InsertBar = () => <Box sx={{ width: 3, height: 24, bgcolor: 'primary.main', borderRadius: 2, flexShrink: 0, mx: '-1px' }} />

    const zoneSx = (zone) => ({
        p: 1.5, borderRadius: '6px', display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center', minHeight: 44,
        border: '2px dashed',
        borderColor: hoverZone === zone ? (zone === 'recycle' ? 'error.main' : 'primary.main') : 'divider',
        bgcolor: hoverZone === zone
            ? (zone === 'recycle'
                ? (t) => t.palette.mode === 'dark' ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.04)'
                : (t) => t.palette.mode === 'dark' ? 'rgba(120,120,128,0.08)' : 'rgba(120,120,128,0.05)')
            : (t) => t.custom?.surface?.inset,
        transition: 'border-color 0.2s, background-color 0.2s',
    })
    const labelSx = { mt: 2.5, mb: 0.75, fontSize: 12, letterSpacing: 0.5, textTransform: 'uppercase' }

    return (
        <Box>
            <Typography variant="h6" gutterBottom>{tr('浮动面板')}</Typography>

            <Box sx={{ display: 'flex', gap: 1, mb: 3 }}>
                {aiModeChips.map(o => (
                    <Chip key={o.value} label={o.label}
                        variant="filled" aria-pressed={aiPanelMode === o.value}
                        color={aiPanelMode === o.value ? 'primary' : 'default'}
                        onClick={() => changeAiPanelMode(o.value)} size="small" />
                ))}
            </Box>

            <Divider sx={{ my: 3 }} />

            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="h6">{tr('工具栏与浮动面板')}</Typography>
                <Button size="small" variant="text" onClick={handleReset}>{tr('恢复默认')}</Button>
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>{tr('拖拽按钮在三个区域间移动 · 工具栏内可拖拽排序')}</Typography>

            <Typography variant="subtitle2" color="text.secondary" sx={labelSx}>
                <MoreVert sx={{ fontSize: 16, verticalAlign: 'text-bottom', mr: 0.75 }} />{tr('右键菜单')}</Typography>
            <Box sx={zoneSx('context')}>
                {ALL_CONTEXT_MENU_ITEMS.map(id => {
                    const enabled = enabledContextItems.includes(id)
                    return (
                        <Chip
                            key={id}
                            size="small"
                            label={CONTEXT_MENU_ITEM_LABELS[id] || id}
                            color={enabled ? 'primary' : 'default'}
                            variant="filled" aria-pressed={enabled}
                            onClick={() => toggleContextItem(id)}
                            sx={{ fontWeight: 600 }}
                        />
                    )
                })}
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, mb: 2 }}>{tr('默认仅启用高频编辑项；高级块操作可手动开启，且只会在对应上下文中显示。')}</Typography>

            {/* ── 工具栏 ── */}
            <Typography variant="subtitle2" color="text.secondary" sx={labelSx} style={{ marginTop: 0 }}>
                <EditNote sx={{ fontSize: 16, verticalAlign: 'text-bottom', mr: 0.75 }} />{tr('工具栏')}</Typography>
            <Box ref={toolbarZoneRef} sx={zoneSx('toolbar')}>
                {localToolbar.map((id, idx) => {
                    if (id === '|') return (
                        <React.Fragment key={`sep-${idx}`}>
                            {drag && hoverZone === 'toolbar' && tbInsertIdx === idx && <InsertBar />}
                            <Box data-tb-idx={idx} sx={{ width: 1, height: 20, bgcolor: 'divider', mx: 0.5 }} />
                        </React.Fragment>
                    )
                    return (
                        <React.Fragment key={id}>
                            {drag && hoverZone === 'toolbar' && tbInsertIdx === idx && <InsertBar />}
                            {renderChip(id, 'toolbar', idx)}
                        </React.Fragment>
                    )
                })}
                {drag && hoverZone === 'toolbar' && tbInsertIdx >= localToolbar.length && <InsertBar />}
                {toolbarIds.length === 0 && <Typography variant="body2" color="text.disabled" sx={{ px: 1 }}>{tr('拖拽项目到此处')}</Typography>}
            </Box>

            {/* ── 浮动面板 ── */}
            <Typography variant="subtitle2" color="text.secondary" sx={labelSx}>
                <AutoAwesome sx={{ fontSize: 16, verticalAlign: 'text-bottom', mr: 0.75 }} />{tr('浮动面板（选中文字时出现）')}</Typography>
            <Box ref={floatingZoneRef} sx={zoneSx('floating')}>
                {localFloating.map((id, idx) => (
                    <React.Fragment key={id}>
                        {drag && hoverZone === 'floating' && fpInsertIdx === idx && <InsertBar />}
                        {renderChip(id, 'floating', undefined, idx)}
                    </React.Fragment>
                ))}
                {drag && hoverZone === 'floating' && fpInsertIdx >= localFloating.length && <InsertBar />}
                {localFloating.length === 0 && <Typography variant="body2" color="text.disabled" sx={{ px: 1 }}>{tr('拖拽项目到此处')}</Typography>}
            </Box>

            {/* ── 回收站 ── */}
            <Typography variant="subtitle2" color="text.secondary" sx={labelSx}>
                <Delete sx={{ fontSize: 16, verticalAlign: 'text-bottom', mr: 0.75 }} />{tr('回收站（隐藏的项目）')}</Typography>
            <Box ref={recycleZoneRef} sx={zoneSx('recycle')}>
                {recycleIds.map(id => <React.Fragment key={id}>{renderChip(id, 'recycle')}</React.Fragment>)}
                {recycleIds.length === 0 && <Typography variant="body2" color="text.disabled" sx={{ px: 1 }}>{tr('所有项目已启用')}</Typography>}
            </Box>

            {/* ── 拖拽幽灵 ── */}
            {renderGhost()}
        </Box>
    )
}

function cleanSeps(arr) {
    let result = arr.filter((id, i, a) => !(id === '|' && (i === 0 || a[i - 1] === '|')))
    if (result.length && result[result.length - 1] === '|') result.pop()
    return result
}

function formatUsageBytes(bytes) {
    const value = Number(bytes || 0);
    if (!Number.isFinite(value) || value <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const exponent = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    const display = value / (1024 ** exponent);
    const fractionDigits = display >= 100 || exponent === 0 ? 0 : display >= 10 ? 1 : 2;
    return `${display.toFixed(fractionDigits)} ${units[exponent]}`;
}

function formatUsagePercent(ratio) {
    if (!Number.isFinite(ratio) || ratio < 0) return '--';
    const percent = ratio * 100;
    if (percent > 0 && percent < 0.1) return '<0.1%';
    if (percent < 10) return `${percent.toFixed(1)}%`;
    return `${Math.round(percent)}%`;
}

function buildTopUsageSegments(categories = [], limit = 4) {
    return [...categories]
        .sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0))
        .filter((item) => (item.sizeBytes || 0) > 0)
        .slice(0, limit)
        .map((item) => ({
            label: item.label,
            value: formatUsageBytes(item.sizeBytes),
        }));
}

const Settings = () => {
    const startupView = useHomeStore((state) => state.startupView);
    const { showError } = useError();
    const muiTheme = useTheme();
    const isDark = muiTheme.palette.mode === 'dark';
    const { theme, setTheme, primaryColor, setPrimaryColor, setUserAvatar, setUserName, titleBarStyle, setTitleBarStyle, editorMode, setEditorMode, language, setLanguage, setDefaultMinibarMode, maskOpacity, setMaskOpacity, christmasMode, setChristmasMode, aiPanelMode, setAiPanelMode, toolbarOrder, setToolbarOrder, floatingPanelItems, setFloatingPanelItems, contextMenuItems, setContextMenuItems, backgroundPattern, setBackgroundPattern, patternOpacity, setPatternOpacity, wallpaperPath, setWallpaperPath, whiteboardStyle, setWhiteboardStyle } = useStore(useShallow((state) => ({
        theme: state.theme,
        setTheme: state.setTheme,
        primaryColor: state.primaryColor,
        setPrimaryColor: state.setPrimaryColor,
        setUserAvatar: state.setUserAvatar,
        setUserName: state.setUserName,
        titleBarStyle: state.titleBarStyle,
        setTitleBarStyle: state.setTitleBarStyle,
        editorMode: state.editorMode,
        setEditorMode: state.setEditorMode,
        language: state.language,
        setLanguage: state.setLanguage,
        setDefaultMinibarMode: state.setDefaultMinibarMode,
        maskOpacity: state.maskOpacity,
        setMaskOpacity: state.setMaskOpacity,
        christmasMode: state.christmasMode,
        setChristmasMode: state.setChristmasMode,
        aiPanelMode: state.aiPanelMode,
        setAiPanelMode: state.setAiPanelMode,
        toolbarOrder: state.toolbarOrder,
        setToolbarOrder: state.setToolbarOrder,
        floatingPanelItems: state.floatingPanelItems,
        setFloatingPanelItems: state.setFloatingPanelItems,
        contextMenuItems: state.contextMenuItems,
        setContextMenuItems: state.setContextMenuItems,
        backgroundPattern: state.backgroundPattern,
        setBackgroundPattern: state.setBackgroundPattern,
        patternOpacity: state.patternOpacity,
        setPatternOpacity: state.setPatternOpacity,
        wallpaperPath: state.wallpaperPath,
        setWallpaperPath: state.setWallpaperPath,
        whiteboardStyle: state.whiteboardStyle,
        setWhiteboardStyle: state.setWhiteboardStyle,
    })));
    const settingsTabValue = useStore((state) => state.settingsTabValue);
    const settingsContentRef = React.useRef(null);
    const searchTarget = useStore((state) => state.settingsTarget);
    useEffect(() => {
        if (!searchTarget) return;
        const frame = requestAnimationFrame(() => {
            const panel = settingsContentRef.current?.querySelector(`#settings-tabpanel-${searchTarget.tab}`);
            if (!panel) return;
            const labels = [...panel.querySelectorAll('[data-setting-label], label, h2, h3, h4, h5, h6, .MuiListItemText-primary')];
            const match = labels.find(node => (node.dataset.settingLabel || node.textContent).trim() === searchTarget.label);
            const target = match?.closest('[data-setting-label], .MuiListItem-root, .MuiFormControl-root') || match;
            if (target) {
                target.scrollIntoView({ block: 'center', behavior: 'instant' });
                if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) target.animate([
                    { backgroundColor: alpha(muiTheme.palette.primary.main, .16) },
                    { backgroundColor: 'transparent' }
                ], { duration: 1600 });
            } else settingsContentRef.current?.scrollTo({ top: 0 });
            useStore.setState({ settingsTarget: null });
        });
        return () => cancelAnimationFrame(frame);
    }, [searchTarget, settingsTabValue, muiTheme]);
    const appVersion = useStore((state) => state.appVersion);
    const updateInfo = useStore((state) => state.appUpdateInfo);
    const isStoreBuild = useStore((state) => state.appDistribution === 'microsoft-store');
    const checkForUpdates = useStore((state) => state.checkForUpdates);
    const prefs = usePrefsStore();
    const [closeToTray, setCloseToTray] = useState(true);
    const [releaseHiddenWindow, setReleaseHiddenWindow] = useState(true);
    useEffect(() => {
        window.electronAPI?.settings?.get?.('close_to_tray').then((result) => {
            const value = result?.data ?? result;
            if (value === false || value === 'false') setCloseToTray(false);
        }).catch(() => {});
        window.electronAPI?.settings?.get?.('release_hidden_window').then((result) => {
            const value = result?.data ?? result;
            if (value === false || value === 'false') setReleaseHiddenWindow(false);
        }).catch(() => {});
    }, []);
    const savePref = (key, value) => {
        prefs.setPref(key, value);
        showSnackbar(t('settings.settingsSaved'), 'success');
    };
    const [settings, setSettings] = useState({
        autoLaunch: false,
        userAvatar: '',
        userName: '',
        language: 'zh-CN',
        defaultMinibarMode: false,
        hiddenMode: false,
        noteHistoryEnabled: false,
        noteHistoryIntervalSeconds: 60,
        noteHistoryLimit: 50,
        attachmentMaxSizeMB: 50
    });
    const [shortcuts, setShortcuts] = useState(DEFAULT_SHORTCUTS);
    const [shortcutConflicts, setShortcutConflicts] = useState({});
    const [importDialog, setImportDialog] = useState(false);
    const [importProgress, setImportProgress] = useState(0);
    const [importStatus, setImportStatus] = useState('');
    const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: AlertColor }>({ open: false, message: '', severity: 'info' });
    const [appPlatform, setAppPlatform] = useState('unknown');
    const [selectingWallpaper, setSelectingWallpaper] = useState(false);
    const [localUsage, setLocalUsage] = useState(null);
    const [localUsageLoading, setLocalUsageLoading] = useState(false);
    const [localUsageError, setLocalUsageError] = useState('');
    const [retrievalIndexEnabled, setRetrievalIndexEnabled] = useState(true);
    const [retrievalIndexBusy, setRetrievalIndexBusy] = useState(true);

    useEffect(() => {
        // 加载设置
        loadSettings();
        loadShortcuts();
        const platformRequest = window.electronAPI?.system?.getPlatform?.();
        platformRequest?.then?.(p => setAppPlatform(p || 'unknown'))?.catch?.(() => {});
        if (!isWeb) loadLocalUsage();
        loadRetrievalIndexEnabled();
    }, []);

    const loadRetrievalIndexEnabled = async () => {
        try {
            const enabled = await window.electronAPI?.retrieval?.getEnabled?.();
            if (typeof enabled !== 'boolean') throw new Error('Invalid retrieval index setting response');
            setRetrievalIndexEnabled(enabled);
        } catch (error) {
            console.error('Failed to load retrieval index setting:', error);
            showSnackbar(error?.message || t('settings.saveSettingsFailed'), 'error');
        } finally {
            setRetrievalIndexBusy(false);
        }
    };

    const handleRetrievalIndexChange = async (enabled) => {
        const previousEnabled = retrievalIndexEnabled;
        setRetrievalIndexEnabled(enabled);
        setRetrievalIndexBusy(true);
        try {
            const result = await window.electronAPI?.retrieval?.setEnabled?.(enabled);
            if (!result?.success || typeof result.enabled !== 'boolean') {
                throw new Error(result?.error || t('settings.saveSettingsFailed'));
            }
            setRetrievalIndexEnabled(result.enabled);
            showSnackbar(t('settings.settingsSaved'), 'success');
        } catch (error) {
            console.error('Failed to update retrieval index setting:', error);
            setRetrievalIndexEnabled(previousEnabled);
            showSnackbar(error?.message || t('settings.saveSettingsFailed'), 'error');
        } finally {
            setRetrievalIndexBusy(false);
        }
    };

    const handleCheckForUpdates = async () => { await checkForUpdates({ silent: false }); };

    const loadLocalUsage = async () => {
        setLocalUsageLoading(true);
        try {
            const data = await window.electronAPI?.system?.getStorageUsage?.();
            setLocalUsage(data || null);
            setLocalUsageError('');
        } catch (error) {
            console.error('Failed to load local storage usage:', error);
            setLocalUsageError(error?.message || tr('本地使用量读取失败'));
        } finally {
            setLocalUsageLoading(false);
        }
    };

    const handleCopyDebugInfo = async () => {
        const debugInfo = [
            '# Flota Debug Info',
            `time: ${new Date().toISOString()}`,
            `version: ${appVersion || 'unknown'}`,
            `platform: ${appPlatform}`,
            `language: ${language || settings.language || 'unknown'}`,
            `theme: ${theme || 'unknown'}`,
            `editorMode: ${editorMode || 'unknown'}`,
            `titleBarStyle: ${titleBarStyle || 'unknown'}`,
            `defaultMinibarMode: ${settings?.defaultMinibarMode ? 'true' : 'false'}`,
            `hiddenMode: ${settings?.hiddenMode ? 'true' : 'false'}`,
            `userAgent: ${navigator.userAgent}`,
        ].join('\n');

        try {
            if (window.electronAPI?.system?.writeText) {
                await window.electronAPI.system.writeText(debugInfo);
            } else if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(debugInfo);
            } else {
                throw new Error('Clipboard API not available');
            }
            setSnackbar({ open: true, message: t('about.copyDebugInfoSuccess') || tr('调试信息已复制'), severity: 'success' });
        } catch (error) {
            setSnackbar({ open: true, message: t('about.copyDebugInfoFailed') || tr('复制失败'), severity: 'error' });
        }
    };

    const loadSettings = async () => {
        try {
            if (window.electronAPI?.settings) {
                const result = await window.electronAPI.settings.getAll();
                if (result && result.success && result.data) {
                    // 确保布尔值类型正确
                    const normalizedData = { ...result.data };
                    if (normalizedData.close_to_tray !== undefined) setCloseToTray(normalizedData.close_to_tray !== false && normalizedData.close_to_tray !== 'false');
                    if (normalizedData.autoLaunch !== undefined) {
                        normalizedData.autoLaunch = Boolean(normalizedData.autoLaunch);
                    }
                    if (normalizedData.hiddenMode !== undefined) {
                        normalizedData.hiddenMode = Boolean(normalizedData.hiddenMode);
                    }
                    if (normalizedData.christmasMode !== undefined) {
                        normalizedData.christmasMode = Boolean(normalizedData.christmasMode);
                    }
                    setSettings(prev => ({ ...prev, ...normalizedData }));
                }
            }
        } catch (error) {
            console.error('Failed to load settings:', error);
            showError(error, tr('加载设置失败'));
        }
    };

    useEffect(() => {
        window.addEventListener('flota:settings-updated', loadSettings);
        return () => window.removeEventListener('flota:settings-updated', loadSettings);
    }, []);

    const loadShortcuts = async () => {
        try {
            // 如果ShortcutManager已经初始化且有配置，直接使用
            if (shortcutManager.isInitialized && shortcutManager.shortcuts && Object.keys(shortcutManager.shortcuts).length > 0) {
                setShortcuts(shortcutManager.shortcuts);
                return;
            }

            // 否则才初始化
            await shortcutManager.initialize();
            // 确保shortcuts不为空对象
            if (shortcutManager.shortcuts && Object.keys(shortcutManager.shortcuts).length > 0) {
                setShortcuts(shortcutManager.shortcuts);
            } else {
                console.warn('ShortcutManager shortcuts is empty, using default shortcuts');
                setShortcuts(DEFAULT_SHORTCUTS);
            }
        } catch (error) {
            console.error('Failed to load shortcuts:', error);
            showError(error, tr('加载快捷键失败'));
            setShortcuts(DEFAULT_SHORTCUTS);
        }
    };

    // 设置处理器配置 - 遵循开闭原则（OCP）
    const settingHandlers = {
        language: {
            // 保存之后才切换：语言不同会重载窗口
            syncGlobalState: (value) => { setLanguage(value); initI18n(value); }
        },
        autoLaunch: {
            customSave: async (value) => {
                const result = await window.electronAPI.settings.setAutoLaunch(value);
                if (!result.success) {
                    throw new Error(t('settings.autoLaunchFailed') + result.error);
                }
            }
        },
        defaultMinibarMode: {
            syncGlobalState: setDefaultMinibarMode
        },
        maskOpacity: {
            syncGlobalState: setMaskOpacity
        },
        christmasMode: {
            syncGlobalState: (value) => { keepUserChoice(); setChristmasMode(value); }
        },
        whiteboardStyle: {
            syncGlobalState: setWhiteboardStyle
        },
        theme: {
            syncGlobalState: setTheme
        },
        customThemeColor: {
            syncGlobalState: setPrimaryColor,
            storeKey: 'primaryColor'
        },
        titleBarStyle: {
            syncGlobalState: setTitleBarStyle
        },
        editorMode: {
            syncGlobalState: setEditorMode
        },
        userName: {
            syncGlobalState: setUserName
        },
        userAvatar: {
            syncGlobalState: setUserAvatar
        }
    };

    // 统一的设置更改处理器
    const handleSettingChange = async (key, value) => {
        const handler = settingHandlers[key] || {};
        // 记住旧值用于回滚：本地 state → store (用 storeKey 映射不同命名)
        const storeKey = handler.storeKey || key;
        const storeValues = useStore.getState();
        const prevValue = settings[key] !== undefined ? settings[key] : storeValues[storeKey];
        try {
            // 1. 更新本地状态
            setSettings(prev => ({ ...prev, [key]: value }));

            // 2. 执行前置钩子
            if (handler.beforeSave) {
                await handler.beforeSave(value);
            }

            // 3. 保存设置（自定义保存或默认保存）
            if (handler.customSave) {
                await handler.customSave(value);
            } else if (window.electronAPI?.settings) {
                await window.electronAPI.settings.set(key, value);
            }

            // 4. 同步到全局状态
            if (handler.syncGlobalState) {
                handler.syncGlobalState(value);
            }

            // 5. 显示成功提示
            showSnackbar(t('settings.settingsSaved'), 'success');
        } catch (error) {
            console.error('Failed to save setting:', error);
            showError(error, tr('保存设置失败'));
            // 恢复原状态
            setSettings(prev => ({ ...prev, [key]: prevValue }));
            if (handler?.syncGlobalState) handler.syncGlobalState(prevValue);
            showSnackbar(error.message || t('settings.saveSettingsFailed'), 'error');
        }
    };

    const handleImportData = async () => {
        try {
            setImportDialog(true);
            setImportProgress(0);
            setImportStatus(tr('选择文件...'));

            if (window.electronAPI?.dataImport) {
                const filePath = await window.electronAPI.dataImport.selectFile();
                if (!filePath) {
                    setImportDialog(false);
                    return;
                }

                setImportStatus(tr('正在导入数据...'));
                setImportProgress(25);

                const result = await window.electronAPI.dataImport.importNotes({ filePath });

                setImportProgress(100);
                setImportStatus(tr('导入完成！成功导入 {0} 条笔记', result.count));

                setTimeout(() => {
                    setImportDialog(false);
                    showSnackbar(t('settings.importSuccess', { count: result.count }), 'success');
                }, 2000);
            }
        } catch (error) {
            console.error('Import failed:', error);
            showError(error, tr('导入失败'));
            setImportStatus(tr('导入失败：') + error.message);
            setImportProgress(0);
            showSnackbar(t('settings.importFailed'), 'error');
        }
    };



    const showSnackbar = (message: string, severity: AlertColor = 'info') => {
        setSnackbar({ open: true, message, severity });
    };

    const closeSnackbar = () => {
        setSnackbar(prev => ({ ...prev, open: false }));
    };

    // 头像管理 - 遵循单一职责原则
    const handleAvatarChange = async () => {
        try {
            if (!window.electronAPI?.system) return;
            if (isWeb) {
                const [file] = await pickFiles({ accept: 'image/*' });
                if (!file) return;
                await handleSettingChange('userAvatar', await readAsDataUrl(file));
                showSnackbar(t('settings.avatarUpdateSuccess'), 'success');
                return;
            }

            const result = await window.electronAPI.system.showOpenDialog({
                title: tr('选择头像图片'),
                filters: [
                    { name: tr('图片文件'), extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'] }
                ],
                properties: ['openFile']
            });

            if (result && !result.canceled && result.filePaths.length > 0) {
                const filePath = result.filePaths[0];
                const base64Image = await window.electronAPI.system.readImageAsBase64(filePath);
                await handleSettingChange('userAvatar', base64Image);
                showSnackbar(t('settings.avatarUpdateSuccess'), 'success');
            }
        } catch (error) {
            console.error('Failed to change avatar:', error);
            showSnackbar(t('settings.avatarUpdateFailed'), 'error');
        }
    };

    const handleAvatarDelete = async () => {
        try {
            await handleSettingChange('userAvatar', '');
            showSnackbar(t('settings.avatarDeleted'), 'success');
        } catch (error) {
            console.error('Failed to delete avatar:', error);
            showSnackbar(t('settings.avatarDeleteFailed'), 'error');
        }
    };

    // 主题壁纸 - 原子化切换，直接使用 store actions
    const applyBackground = async (id) => {
        const prev = backgroundPattern;
        setBackgroundPattern(id);
        try {
            await window.electronAPI.settings.set('backgroundPattern', id);
        } catch {
            setBackgroundPattern(prev);
            showSnackbar(tr('背景样式切换失败'), 'error');
        }
    };

    const handleSelectWallpaper = async () => {
        try {
            setSelectingWallpaper(true);
            const result = await window.electronAPI?.settings?.selectWallpaper?.();
            if (!result?.success || !result.data) {
                if (result?.error && result.error !== '用户取消选择') {
                    showSnackbar(result.error, 'error');
                }
                return;
            }
            const url = result.data;
            const prevBg = backgroundPattern;
            const prevPath = wallpaperPath;
            // 先更新 store（立即生效），再写后端
            setBackgroundPattern('custom');
            setWallpaperPath(url);
            try {
                await window.electronAPI.settings.setMultiple({
                    backgroundPattern: 'custom',
                    wallpaperPath: url,
                });
                showSnackbar(tr('壁纸已更新'), 'success');
            } catch {
                setBackgroundPattern(prevBg);
                setWallpaperPath(prevPath);
                showSnackbar(tr('壁纸保存失败'), 'error');
            }
        } catch (error) {
            showSnackbar(error?.message || tr('选择壁纸失败'), 'error');
        } finally {
            setSelectingWallpaper(false);
        }
    };

    const handleClearWallpaper = async () => {
        const prevBg = backgroundPattern;
        const prevPath = wallpaperPath;
        const nextPattern = backgroundPattern === 'custom' ? 'none' : backgroundPattern;
        setBackgroundPattern(nextPattern);
        setWallpaperPath('');
        try {
            await window.electronAPI.settings.setMultiple({
                backgroundPattern: nextPattern,
                wallpaperPath: '',
            });
            showSnackbar(tr('壁纸已移除'), 'success');
        } catch {
            setBackgroundPattern(prevBg);
            setWallpaperPath(prevPath);
            showSnackbar(tr('移除壁纸失败'), 'error');
        }
    };

    // 快捷键管理 - 提取公共逻辑，遵循DRY原则
    const saveShortcut = async (shortcutId, updatedShortcuts) => {
        try {
            // 1. 通过ShortcutManager更新前端配置
            shortcutManager.updateShortcuts(updatedShortcuts);

            // 2. 通知主进程更新快捷键配置（主进程会保存完整配置到数据库）
            const shortcut = updatedShortcuts[shortcutId];
            if (window.electronAPI?.shortcuts) {
                // 调用 shortcut:update IPC handler，传递完整配置
                const result = await window.electronAPI.shortcuts.update(
                    shortcutId,
                    shortcut.currentKey,
                    shortcut.action,
                    updatedShortcuts // 传递完整配置，让主进程保存
                );

                if (!result.success) {
                    console.error(`更新快捷键 ${shortcutId} 失败:`, result.error);
                    throw new Error(result.error || tr('更新快捷键失败'));
                }

                logger.log(`快捷键 ${shortcutId} 已成功更新并保存`);
            }
        } catch (error) {
            console.error(`保存快捷键 ${shortcutId} 失败:`, error);
            showError(error, tr('保存快捷键失败'));
            throw error;
        }
    };

    const handleShortcutChange = async (shortcutId, newKey) => {
        try {
            // 0. 防御：标记为只读的快捷键不允许修改
            if (shortcuts[shortcutId]?.readOnly) {
                return;
            }
            // 1. 检查冲突
            const conflicts = checkShortcutConflict(newKey, shortcuts, shortcutId);
            if (conflicts.length > 0) {
                setShortcutConflicts(prev => ({ ...prev, [shortcutId]: conflicts }));
                showSnackbar(t('settings.shortcutConflict', { name: conflicts[0].name }), 'warning');
                return;
            }

            // 2. 清除冲突状态
            setShortcutConflicts(prev => {
                const newConflicts = { ...prev };
                delete newConflicts[shortcutId];
                return newConflicts;
            });

            // 3. 更新快捷键
            const updatedShortcuts = {
                ...shortcuts,
                [shortcutId]: {
                    ...shortcuts[shortcutId],
                    currentKey: newKey
                }
            };

            // 4. 保存快捷键（先保存再更新UI，确保数据一致性）
            await saveShortcut(shortcutId, updatedShortcuts);

            // 5. 保存成功后才更新UI状态
            setShortcuts(updatedShortcuts);

            showSnackbar(t('settings.shortcutUpdated'), 'success');
        } catch (error) {
            console.error('Failed to update shortcut:', error);
            showSnackbar(t('settings.shortcutUpdateFailed'), 'error');
            // 保存失败，重新加载以恢复正确状态
            await loadShortcuts();
        }
    };

    const handleResetAllShortcuts = async () => {
        try {
            const defaultShortcuts = resetShortcutsToDefault();
            setShortcuts(defaultShortcuts as typeof shortcuts);
            setShortcutConflicts({});

            // 同步前端单例，避免重启前 App.jsx / NoteEditor 仍按旧 currentKey 触发
            shortcutManager.updateShortcuts(defaultShortcuts);

            if (window.electronAPI?.settings) {
                await window.electronAPI.settings.set('shortcuts', defaultShortcuts);
            }

            // 通知主进程重置所有全局快捷键
            if (window.electronAPI?.shortcuts) {
                await window.electronAPI.shortcuts.resetAll();
            }

            showSnackbar(t('settings.shortcutsReset'), 'success');
        } catch (error) {
            console.error('Failed to reset shortcuts:', error);
            showSnackbar(t('settings.shortcutsResetFailed'), 'error');
        }
    };

    /** 设置里的单选：统一用小号分段控件 */
    const ChipSelector = ({ options, value, onChange, getKey = o => o.value, getLabel = o => o.label, getIcon }: { options: any[]; value: any; onChange: (value: any) => void; getKey?: (o: any) => any; getLabel?: (o: any) => any; getIcon?: (o: any) => any }) => (
        <SegmentedControl
            size="small"
            value={value}
            onChange={onChange}
            options={options.map((o) => ({ value: getKey(o), label: getLabel(o), icon: getIcon?.(o) }))}
        />
    );
    const themeOptions = [
        { value: 'light', icon: <Brightness7 />, label: t('settings.themeLight') },
        { value: 'dark', icon: <Brightness4 />, label: t('settings.themeDark') },
        { value: 'system', icon: <Computer />, label: t('settings.themeSystem') },
    ];
    const editorModeOptions = [
        { value: 'markdown', icon: <CodeIcon />, label: t('settings.editorMarkdown') },
        { value: 'wysiwyg', icon: <VisibilityIcon />, label: t('settings.editorWysiwyg') },
    ];

    const themeColorPresets = [
        { name: tr('经典蓝'), color: '#1976d2' },
        { name: tr('远黛'), color: '#4F90A0' },
        { name: tr('松烟'), color: '#5A8E72' },
        { name: tr('琥珀'), color: '#C99151' },
        { name: tr('朱砂'), color: '#D6604F' },
        { name: tr('海棠'), color: '#D17B8E' },
        { name: tr('紫藤'), color: '#8B6FD4' },
        { name: tr('玄铁'), color: '#6B7280' },
    ];
    const maskOpacityOptions = [
        { value: 'none', label: tr('无遮罩') },
        { value: 'light', label: tr('轻度') },
        { value: 'medium', label: tr('中度') },
        { value: 'heavy', label: tr('重度') },
    ];
    const whiteboardStyleOptions = [
        { value: 'neat', label: tr('规整') },
        { value: 'sketchy', label: tr('手绘') },
    ];
    const isMacOS = isMacPlatform();
    const titleBarOptions = [
        { value: 'mac', label: t('settings.titleBarMac') },
        { value: 'windows', label: t('settings.titleBarWindows') },
    ];

    const getColorPresetSx = (presetColor) =>
        colorPresetSwatchSx({
            color: presetColor,
            selected: primaryColor === presetColor,
            isDark,
            alpha,
        });

    const settingsSurfaceSx = settingsSectionSx(muiTheme);
    const backgroundMode = backgroundPattern === 'custom'
        ? 'wallpaper'
        : backgroundPattern === 'none'
            ? 'none'
            : 'pattern';
    const backgroundModeOptions = [
        { value: 'none', label: tr('无背景') },
        { value: 'pattern', label: tr('材质纹理') },
        ...(isWeb ? [] : [{ value: 'wallpaper', label: tr('自定义壁纸') }]),
    ];
    const patternEntries = Object.entries(TEXTURE_STYLES);
    const fallbackPatternId = patternEntries[0]?.[0] || 'leather';
    const activePatternId = backgroundMode === 'pattern' && TEXTURE_STYLES[normalizeTextureId(backgroundPattern)]
        ? normalizeTextureId(backgroundPattern)
        : fallbackPatternId;
    const backgroundEffectLabel = backgroundMode === 'wallpaper' ? tr('壁纸显现') : tr('纹理强度');
    const effectSliderMin = backgroundMode === 'wallpaper' ? 0.15 : 0.2;
    const effectSliderMax = backgroundMode === 'wallpaper' ? 1 : 2;
    const effectSliderStep = 0.05;
    const displayEffectValue = backgroundMode === 'wallpaper'
        ? Math.round(Math.max(0, Math.min(1, patternOpacity)) * 100)
        : Math.round(patternOpacity * 100);
    const backgroundPanelRadius = 1.25;
    const backgroundPanelSx = {
        borderRadius: backgroundPanelRadius,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: isDark ? 'rgba(22,22,24,0.18)' : 'rgba(250,250,250,0.72)',
    };

    const handleBackgroundModeChange = async (mode) => {
        if (mode === 'none') {
            await applyBackground('none');
            return;
        }
        if (mode === 'pattern') {
            await applyBackground(activePatternId);
            return;
        }
        if (wallpaperPath) {
            await applyBackground('custom');
            return;
        }
        await handleSelectWallpaper();
    };

    return (
        <Box
            sx={{
                height: '100%',
                display: 'flex',
                flexDirection: 'row',
            }}
        >
            {/* 内容区域 */}
            <Box ref={settingsContentRef} sx={{ flex: 1, minWidth: 0, overflow: 'auto' }}>
                {/* 通用设置 */}
                <TabPanel value={settingsTabValue} index={0}>
                    <Paper elevation={0} sx={settingsSurfaceSx}>

                    <List disablePadding>
                        <SettingGroupLabel first>{tr('启动')}</SettingGroupLabel>
                        <SettingRow primary={tr('首次使用引导')} action={<Button size="small" onClick={() => window.dispatchEvent(new Event('flota:show-onboarding'))}>{tr('重新查看')}</Button>} />
                        {!isWeb && (isStoreBuild ? (
                            <SettingRow
                                primary={t('settings.autoLaunch')}
                                secondary={tr('在 Windows 设置的「启动应用」里开关')}
                                action={(
                                    <Button variant="outlined" size="small"
                                        onClick={() => window.electronAPI?.system?.openSystemPage?.('startup-apps')}>{tr('打开设置')}</Button>
                                )}
                            />
                        ) : (
                            <SettingRow
                                primary={t('settings.autoLaunch')}
                                secondary={t('settings.autoLaunchDesc')}
                                action={(
                                    <Switch
                                        checked={settings.autoLaunch}
                                        onChange={(e) => handleSettingChange('autoLaunch', e.target.checked)}
                                    />
                                )}
                            />
                        ))}
                        <SettingRow
                            primary={tr('启动时打开')}
                            secondary={tr('打开 Flota 后先进入的页面')}
                            action={(
                                <TextField
                                    select
                                    size="small"
                                    value={startupView}
                                    onChange={(e) => useHomeStore.getState().setStartupView(e.target.value)}
                                    sx={{ minWidth: 180 }}
                                    slotProps={{ htmlInput: { 'aria-label': tr('启动时打开的页面') } }}
                                >
                                    {STARTUP_VIEWS.map((view) => (
                                        <MenuItem key={view.value} value={view.value}>{view.label}</MenuItem>
                                    ))}
                                </TextField>
                            )}
                        />


                        <SettingRow
                            primary={tr('启动时的侧栏')}
                            secondary={tr('笔记、待办、日历等页面左侧的列表')}
                            action={<ChipSelector
                                options={[{ value: 'last', label: tr('记住上次') }, { value: true, label: tr('展开') }, { value: false, label: tr('收起') }]}
                                value={prefs.sidebarDefault} onChange={(value) => savePref('sidebarDefault', value)} />}
                        />

                        {!isStoreBuild && !isWeb && (
                        <SettingRow
                            primary={tr('自动检查更新')}
                            secondary={tr('每次启动时看看有没有新版本，有的话提醒你，不会自动下载')}
                            action={(
                                <Switch
                                    checked={prefs.autoCheckUpdates !== false}
                                    onChange={(e) => savePref('autoCheckUpdates', e.target.checked)}
                                    inputProps={{ 'aria-label': tr('启动时自动检查更新') }}
                                />
                            )}
                        />
                        )}

                        {!isWeb && <>
                        <SettingGroupLabel>{tr('窗口')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('关闭主窗口时')}
                            secondary={tr('隐藏到托盘时，快捷键和提醒仍然可用')}
                            action={<ChipSelector
                                options={[{ value: 'tray', label: tr('隐藏到托盘') }, { value: 'quit', label: tr('退出 Flota') }]}
                                value={closeToTray ? 'tray' : 'quit'}
                                onChange={(value) => { setCloseToTray(value === 'tray'); handleSettingChange('close_to_tray', value === 'tray'); }} />}
                        />
                        {closeToTray && (
                        <SettingRow
                            primary={tr('隐藏到托盘后释放内存')}
                            secondary={tr('隐藏 5 分钟后关掉界面，少占几百 MB；再打开会多等一两秒')}
                            action={(
                                <Switch
                                    checked={releaseHiddenWindow}
                                    onChange={(event) => { setReleaseHiddenWindow(event.target.checked); handleSettingChange('release_hidden_window', event.target.checked); }}
                                    inputProps={{ 'aria-label': tr('隐藏到托盘后释放内存') }}
                                />
                            )}
                        />
                        )}
                        <SettingRow
                            primary={t('settings.defaultMinibarMode')}
                            secondary={t('settings.defaultMinibarModeDesc')}
                            action={(
                                <Switch
                                    checked={settings.defaultMinibarMode}
                                    onChange={(e) => handleSettingChange('defaultMinibarMode', e.target.checked)}
                                />
                            )}
                        />
                        <SettingRow
                            primary={t('settings.hiddenMode')}
                            secondary={t('settings.hiddenModeDesc')}
                            action={(
                                <Switch
                                    checked={settings.hiddenMode}
                                    onChange={(e) => handleSettingChange('hiddenMode', e.target.checked)}
                                />
                            )}
                        />
                        </>}

                        <SettingGroupLabel>{tr('语言')}</SettingGroupLabel>
                        <SettingRow
                            primary={t('settings.language')}
                            secondary={t('settings.languageDesc')}
                            action={<ChipSelector options={SUPPORTED_LANGUAGES} value={settings.language}
                                onChange={v => handleSettingChange('language', v)}
                                getKey={o => o.code} getLabel={o => o.nativeName} />}
                        />
                    </List>
                    </Paper>
                </TabPanel>

                {/* 外观设置 */}
                <TabPanel value={settingsTabValue} index={1}>
                    <Paper elevation={0} sx={settingsSurfaceSx}>

                    {/* 主题 */}
                    <List disablePadding>
                        <SettingRow
                            primary={t('settings.theme')}
                            secondary={t('settings.themeDesc')}
                            action={<ChipSelector options={themeOptions} value={theme}
                                onChange={v => handleSettingChange('theme', v)} getIcon={o => o.icon} />}
                        />

                        {/* 个人信息 */}
                        <ListItem className="flota-setting-row" sx={settingsRowSx}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
                                <Box>
                                    {settings.userAvatar ? (
                                        <Box
                                            component="img"
                                            src={settings.userAvatar}
                                            alt={t('settings.userAvatar')}
                                            sx={{
                                                width: 52,
                                                height: 52,
                                                borderRadius: '50%',
                                                objectFit: 'cover',
                                                border: '2px solid',
                                                borderColor: 'primary.main'
                                            }}
                                        />
                                    ) : (
                                        <AccountCircle sx={{ fontSize: 52, color: 'text.secondary' }} />
                                    )}
                                </Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <TextField
                                        fullWidth
                                        size="small"
                                        variant="standard"
                                        placeholder={t('settings.userNamePlaceholder')}
                                        value={settings.userName}
                                        onChange={(e) => setSettings(prev => ({ ...prev, userName: e.target.value }))}
                                        onBlur={(e) => {
                                            handleSettingChange('userName', e.target.value);
                                            setUserName(e.target.value);
                                        }}
                                        slotProps={{ input: { disableUnderline: true } }}
                                        sx={{ '& .MuiInput-input': { fontSize: '1rem', fontWeight: 500 } }}
                                    />
                                    <Typography variant="caption" color="text.secondary">
                                        {t('settings.userNameHelper')}
                                    </Typography>
                                </Box>
                                <Box sx={{ display: 'flex', gap: 1, flexShrink: 0 }}>
                                    <Button variant="outlined" size="small" startIcon={<PhotoCamera />} onClick={handleAvatarChange}>
                                        {settings.userAvatar ? t('settings.change') : t('settings.select')}
                                    </Button>
                                    {settings.userAvatar && (
                                        <Button variant="outlined" size="small" startIcon={<Delete />} onClick={handleAvatarDelete} color="error">
                                            {t('settings.delete')}
                                        </Button>
                                    )}
                                </Box>
                            </Box>
                        </ListItem>

                    {/* 主题色 */}
                    <SettingBlock primary={t('settings.themeColor')} secondary={t('settings.themeColorDesc')}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
                            {themeColorPresets.map((preset) => (
                                <Tooltip key={preset.color} title={preset.name}>
                                    <Box
                                        onClick={() => handleSettingChange('customThemeColor', preset.color)}
                                        sx={getColorPresetSx(preset.color)}
                                    />
                                </Tooltip>
                            ))}
                            <Tooltip title={tr('自定义颜色')}>
                                <Box
                                    component="label"
                                    sx={{
                                        position: 'relative',
                                        width: 30,
                                        height: 30,
                                        borderRadius: '50%',
                                        cursor: 'pointer',
                                        background: 'conic-gradient(from 0deg, #ef4444, #f59e0b, #84cc16, #06b6d4, #6366f1, #ec4899, #ef4444)',
                                        boxShadow: `inset 0 0 0 2px ${isDark ? '#1f1f22' : '#ffffff'}, inset 0 0 0 3px ${alpha('#000', isDark ? 0.35 : 0.12)}, 0 1px 2px ${alpha('#000', isDark ? 0.32 : 0.08)}`,
                                        transition: 'transform 160ms ease, box-shadow 200ms ease',
                                        '&:hover': {
                                            transform: 'translateY(-1px)',
                                            boxShadow: `inset 0 0 0 2px ${isDark ? '#1f1f22' : '#ffffff'}, inset 0 0 0 3px ${alpha('#000', isDark ? 0.35 : 0.12)}, 0 4px 12px ${alpha('#000', isDark ? 0.5 : 0.18)}`,
                                        },
                                        '& input[type="color"]': {
                                            position: 'absolute',
                                            inset: 0,
                                            opacity: 0,
                                            width: '100%',
                                            height: '100%',
                                            cursor: 'pointer',
                                            border: 0,
                                            padding: 0,
                                        },
                                    }}
                                    aria-label={tr('自定义主题颜色')}
                                >
                                    <input
                                        type="color"
                                        value={primaryColor}
                                        onChange={(e) => setPrimaryColor(e.target.value)}
                                        onBlur={(e) => handleSettingChange('customThemeColor', e.target.value)}
                                    />
                                </Box>
                            </Tooltip>
                        </Box>
                    </SettingBlock>

                    {/* 主题壁纸 */}
                    <SettingBlock primary={tr('背景')} secondary={tr('给界面铺一层材质纹理，或者用自己的图片')}>
                        <Box sx={{ mb: backgroundMode === 'none' ? 0 : 2 }}>
                            <ChipSelector
                                options={backgroundModeOptions}
                                value={backgroundMode}
                                onChange={handleBackgroundModeChange}
                            />
                        </Box>

                        {backgroundMode === 'pattern' && (
                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1.25, mb: 2 }}>
                                {patternEntries.map(([id, style]) => {
                                    const selected = normalizeTextureId(backgroundPattern) === id;
                                    return (
                                        <ButtonBase
                                            key={id}
                                            aria-label={tr('使用{0}纹理', style.name)}
                                            aria-pressed={selected}
                                            onClick={() => applyBackground(id)}
                                            sx={{
                                                display: 'flex', flexDirection: 'column', alignItems: 'stretch', textAlign: 'left',
                                                borderRadius: '14px',
                                                border: '1px solid',
                                                borderColor: selected ? 'primary.main' : 'divider',
                                                bgcolor: muiTheme.custom?.surface?.inset,
                                                cursor: 'pointer',
                                                overflow: 'hidden',
                                                transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
                                                boxShadow: selected ? `0 0 0 1px ${primaryColor} inset` : 'none',
                                                '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 3 },
                                                '&:hover': { borderColor: 'primary.main' },
                                            }}
                                        >
                                            <Box
                                                sx={{
                                                    height: 96,
                                                    bgcolor: isDark ? 'rgba(31,31,34,0.5)' : 'rgba(250,250,250,0.95)',
                                                }}
                                                style={getPatternBackgroundStyle(id, primaryColor, 1, isDark ? 'dark' : 'light')}
                                            />
                                            <Box sx={{ px: 1.25, py: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                                                <Box><Typography variant="caption" sx={{ display: 'block', fontWeight: 650 }}>{style.name}</Typography><Typography variant="caption" sx={{ fontSize: 10, color: 'text.secondary' }}>{style.detail}</Typography></Box>
                                                {selected && <CheckCircle sx={{ fontSize: 15, color: 'primary.main' }} />}
                                            </Box>
                                        </ButtonBase>
                                    );
                                })}
                            </Box>
                        )}

                        {backgroundMode === 'wallpaper' && (
                            <Box
                                sx={{
                                    ...backgroundPanelSx,
                                    border: '1px solid',
                                    borderColor: backgroundPattern === 'custom' ? 'primary.main' : 'divider',
                                    mb: 2,
                                    px: 1.5,
                                    pt: 1.5,
                                    pb: 1.25,
                                    bgcolor: muiTheme.custom?.surface?.inset,
                                }}
                            >
                                <Box
                                    sx={{
                                        height: 164,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: 1,
                                        bgcolor: isDark ? 'rgba(31,31,34,0.6)' : 'rgba(242,242,243,0.95)',
                                        overflow: 'hidden',
                                        mb: 1.25,
                                    }}
                                >
                                    {wallpaperPath ? (
                                        <Box
                                            component="img"
                                            src={wallpaperPath}
                                            alt={tr('当前壁纸')}
                                            sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                        />
                                    ) : (
                                        <Box sx={{ textAlign: 'center', color: 'text.secondary' }}>
                                            <ImageIcon sx={{ fontSize: 28, mb: 1 }} />
                                            <Typography variant="body2" sx={{ fontWeight: 600 }}>{tr('还没有选择壁纸')}</Typography>
                                            <Typography variant="caption" color="text.secondary">{tr('建议选择较暗或留白较多的图片，内容更易读')}</Typography>
                                        </Box>
                                    )}
                                </Box>
                                <Box>
                                    <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
                                        {wallpaperPath ? tr('当前已使用自定义壁纸') : tr('选择一张壁纸')}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.25 }}>{tr('壁纸只作为底层氛围背景，内容可读性主要受下方“背景遮罩”和“壁纸显现”影响。')}</Typography>
                                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                                        <Button
                                            variant="contained"
                                            size="small"
                                            startIcon={<PhotoCamera />}
                                            onClick={handleSelectWallpaper}
                                            disabled={selectingWallpaper}
                                        >
                                            {wallpaperPath ? tr('重新选择') : tr('选择图片')}
                                        </Button>
                                        {wallpaperPath && (
                                            <Button
                                                variant="outlined"
                                                size="small"
                                                startIcon={<Delete />}
                                                onClick={handleClearWallpaper}
                                            >{tr('移除壁纸')}</Button>
                                        )}
                                    </Box>
                                </Box>
                            </Box>
                        )}

                        {backgroundMode !== 'none' && (
                            <Box
                                sx={{
                                    ...backgroundPanelSx,
                                    px: 1.5,
                                    py: 1.25,
                                }}
                            >
                                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 1 }}>
                                    <Box>
                                        <Typography variant="caption" sx={{ fontWeight: 700, display: 'block' }}>
                                            {backgroundEffectLabel}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary">
                                            {backgroundMode === 'wallpaper' ? tr('降低显现能减少干扰，适合文字阅读。') : tr('提高强度会让材质肌理更明显。')}
                                        </Typography>
                                    </Box>
                                    <Typography variant="caption" color="text.secondary" sx={{ minWidth: 36, textAlign: 'right' }}>
                                        {displayEffectValue}%
                                    </Typography>
                                </Box>
                                <Slider
                                    size="small"
                                    value={Math.max(effectSliderMin, Math.min(effectSliderMax, patternOpacity))}
                                    min={effectSliderMin}
                                    max={effectSliderMax}
                                    step={effectSliderStep}
                                    onChange={(_, v) => setPatternOpacity(v)}
                                    onChangeCommitted={(_, v) => {
                                        setPatternOpacity(v);
                                        window.electronAPI?.settings?.set('patternOpacity', v);
                                    }}
                                    sx={{ px: 0.5 }}
                                />
                            </Box>
                        )}
                    </SettingBlock>

                        {/* 界面选项 */}
                        <SettingRow
                            primary={tr('背景遮罩')}
                            secondary={tr('内容区盖住背景的程度，越重越不受背景干扰')}
                            action={<ChipSelector options={maskOpacityOptions} value={maskOpacity}
                                onChange={v => handleSettingChange('maskOpacity', v)} />}
                        />
                        <SettingRow
                            primary={tr('画布风格')}
                            secondary={tr('规整：使用规范字体与直线；手绘：使用 Excalidraw 默认手绘风格（同时影响 Mermaid 生成的图表）')}
                            action={<ChipSelector options={whiteboardStyleOptions} value={whiteboardStyle || 'neat'}
                                onChange={v => handleSettingChange('whiteboardStyle', v)} />}
                        />
                        {!isMacOS && !isWeb && (
                            <SettingRow
                                primary={t('settings.titleBarStyle')}
                                secondary={t('settings.titleBarStyleDesc')}
                                action={(
                                    <ChipSelector options={titleBarOptions} value={titleBarStyle}
                                        onChange={v => handleSettingChange('titleBarStyle', v)} />
                                )}
                            />
                        )}
                        <SettingRow
                            primary={tr('圣诞模式')}
                            secondary={tr('来点惊喜如何？')}
                            action={(
                                <Switch
                                    checked={christmasMode || false}
                                    onChange={(e) => handleSettingChange('christmasMode', e.target.checked)}
                                />
                            )}
                        />
                    </List>
                    </Paper>
                </TabPanel>

                {/* 快捷键设置 */}
                <TabPanel value={settingsTabValue} index={2}>
                    <Paper elevation={0} sx={settingsSurfaceSx}>
                    <Box sx={{ mb: 2, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2 }}>
                        <Button
                            variant="text"
                            size="small"
                            startIcon={<Restore />}
                            onClick={handleResetAllShortcuts}
                        >
                            {t('settings.resetAll')}
                        </Button>
                    </Box>

                    {(() => {
                        const currentShortcuts = shortcuts && Object.keys(shortcuts).length > 0 ? shortcuts : DEFAULT_SHORTCUTS;
                        const grouped = getShortcutsByCategory(currentShortcuts);

                        return Object.entries(SHORTCUT_CATEGORIES).map(([categoryKey, category]) => {
                            const categoryShortcuts = grouped[categoryKey] || [];
                            if (categoryShortcuts.length === 0) return null;

                            return (
                                <Paper
                                    key={categoryKey}
                                    variant="outlined"
                                    sx={(theme) => ({
                                        p: 0, mb: 2.5,
                                        borderRadius: '16px',
                                        bgcolor: 'transparent',
                                        backgroundImage: 'none',
                                        borderColor: alpha(theme.palette.text.primary, 0.08),
                                        overflow: 'hidden',
                                    })}
                                >
                                    {/* 分类标题栏 */}
                                    <Box sx={(theme) => ({
                                        px: 2, py: 1.25,
                                        bgcolor: theme.palette.mode === 'dark'
                                            ? 'rgba(255,255,255,0.03)'
                                            : 'rgba(0,0,0,0.02)',
                                        borderBottom: '1px solid',
                                        borderColor: theme.palette.mode === 'dark' ? 'rgba(157,157,165,0.12)' : 'rgba(22,22,24,0.08)',
                                        display: 'flex', alignItems: 'center', gap: 1,
                                    })}>
                                        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                                            {category.name}
                                        </Typography>
                                        <Typography variant="caption" color="text.disabled" sx={{ ml: 'auto', fontVariantNumeric: 'tabular-nums' }}>{categoryShortcuts.length}</Typography>
                                    </Box>

                                    {/* 快捷键列表 */}
                                    <List disablePadding>
                                        {categoryShortcuts.map((config, index) => (
                                            <ListItem
                                                key={config.id}
                                                divider={index < categoryShortcuts.length - 1}
                                                sx={{ px: 2, py: 1.1, gap: 1, flexWrap: { xs: 'wrap', sm: 'nowrap' }, '&:hover': { bgcolor: 'action.hover' } }}
                                            >
                                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                                                        {config.name}
                                                        {config.readOnly && (
                                                            <Typography
                                                                component="span"
                                                                variant="caption"
                                                                color="text.secondary"
                                                                sx={{ ml: 1, fontWeight: 400, fontSize: 10 }}
                                                            >{tr('内置')}</Typography>
                                                        )}
                                                    </Typography>
                                                    {shortcutConflicts[config.id] && (
                                                        <Alert severity="warning" sx={{ mt: 0.5, py: 0 }} icon={<WarningIcon sx={{ fontSize: 16 }} />}>
                                                            {t('settings.shortcutConflict', { name: shortcutConflicts[config.id][0].name })}
                                                        </Alert>
                                                    )}
                                                </Box>
                                                <Box sx={{ minWidth: 0, width: { xs: '100%', sm: 'auto' }, flexShrink: 0, ml: { xs: 0, sm: 2 } }}>
                                                    <ShortcutInput
                                                        value={config.currentKey}
                                                        defaultValue={config.defaultKey}
                                                        onChange={(newKey) => handleShortcutChange(config.id, newKey)}
                                                        disabled={!!config.readOnly}
                                                        nativeEditing={config.readOnly && ['basics', 'format'].includes(config.category)}
                                                        label={config.name}
                                                    />

                                                </Box>
                                            </ListItem>
                                        ))}
                                    </List>
                                </Paper>
                            );
                        });
                    })()}
                    </Paper>
                </TabPanel>

                {/* AI 功能设置 */}
                <TabPanel value={settingsTabValue} index={3}>
                    <AISettings showSnackbar={showSnackbar} />
                </TabPanel>

                {/* 语音转文字设置 */}
                <TabPanel value={settingsTabValue} index={4}>
                    <STTSettings showSnackbar={showSnackbar} />
                </TabPanel>

                {/* 知识记忆管理 */}
                <TabPanel value={settingsTabValue} index={5}>
                    <Paper elevation={0} sx={{ ...settingsSurfaceSx, mb: 2 }}>
                        <List disablePadding>
                            <SettingRow
                                primary={t('settings.retrievalIndexTitle')}
                                secondary={t('settings.retrievalIndexDesc')}
                                action={(
                                    <Switch
                                        checked={retrievalIndexEnabled}
                                        disabled={retrievalIndexBusy}
                                        onChange={(event) => handleRetrievalIndexChange(event.target.checked)}
                                        inputProps={{ 'aria-label': t('settings.retrievalIndexTitle') }}
                                    />
                                )}
                            />
                        </List>
                    </Paper>
                    <Mem0Settings />
                </TabPanel>

                {/* 云同步设置 */}
                <TabPanel value={settingsTabValue} index={6}>
                    <CloudSyncSettings />
                </TabPanel>

                {/* 网络代理设置 */}
                <TabPanel value={settingsTabValue} index={7}>
                    <ProxySettings showSnackbar={showSnackbar} />
                </TabPanel>

                {/* 数据管理 */}
                <TabPanel value={settingsTabValue} index={8}>
                    <Paper elevation={0} sx={settingsSurfaceSx}>
                    {!isWeb && <Box sx={{ mb: 3 }}>
                        <UsageWaveCard
                            title={tr('本地使用量')}
                            subtitle={tr('统计 Flota 在当前设备上的本地占用，便于判断是否需要清理图片、音频和插件数据。')}
                            valueLabel={formatUsageBytes(localUsage?.totalBytes)}
                            metaLabel={
                                localUsage?.diskTotalBytes
                                    ? tr('占所在磁盘 {0} · 可用 {1}', formatUsagePercent(localUsage.usageRatio), formatUsageBytes(localUsage.diskAvailableBytes))
                                    : tr('数据目录：{0}', localUsage?.userDataPath || tr('读取中'))
                            }
                            percent={Number.isFinite(localUsage?.usageRatio) ? localUsage.usageRatio * 100 : null}
                            percentLabel={formatUsagePercent(localUsage?.usageRatio)}
                            segments={buildTopUsageSegments(localUsage?.categories)}
                            hint={tr('统计范围包含数据库、图片与壁纸、音频、插件、同步缓存和日志状态文件。')}
                            loading={localUsageLoading}
                            error={localUsageError}
                            onRefresh={loadLocalUsage}
                            refreshLabel={tr('刷新统计')}
                        />
                    </Box>}

                    <TrashRetentionSetting />

                    {!isWeb && <>
                    <Box sx={{ mb: 3 }}>
                        <Typography variant="h6" sx={{ ...sectionTitleSx, mb: 1.5 }}>{tr('本地备份与恢复')}</Typography>

                        <Box sx={{ display: 'flex', gap: 2 }}>
                            <Button
                                variant="contained"
                                size="small"
                                onClick={async () => {
                                    const res = await window.electronAPI?.backup?.create();
                                    if (res?.success) {
                                        showSnackbar(tr('备份成功：{0} MB', (res.data.size / 1024 / 1024).toFixed(1)));
                                    } else if (res?.error && res.error !== '用户取消') {
                                        showSnackbar(tr('备份失败：{0}', res.error));
                                    }
                                }}
                            >{tr('创建备份')}</Button>
                            <Button
                                variant="outlined"
                                size="small"
                                color="warning"
                                onClick={async () => {
                                    const res = await window.electronAPI?.backup?.restore();
                                    if (res?.success) {
                                        showSnackbar(tr('恢复成功：{0}。原数据已另存，应用即将重启', res.data.restoredItems.join(tr('、'))));
                                    } else if (res?.error && res.error !== '用户取消') {
                                        showSnackbar(tr('恢复失败：{0}', res.error));
                                    }
                                }}
                            >{tr('从备份恢复')}</Button>
                        </Box>
                    </Box>

                    <Box sx={{ mb: 3 }}>
                        <Typography variant="h6" sx={{ ...sectionTitleSx, mb: 1.5 }}>{tr('Obsidian 导入导出')}</Typography>

                        <ObsidianImportExport />
                    </Box>

                    <List disablePadding>
                        <SettingRow
                            primary={t('settings.importLegacyData')}
                            secondary={t('settings.importLegacyDataDesc')}
                            action={(
                                <Button variant="contained" size="small" startIcon={<ImportIcon />} onClick={handleImportData}>
                                    {t('settings.importData')}
                                </Button>
                            )}
                        />
                        <SettingRow
                            primary={t('settings.databaseLocation')}
                            secondary="notes.db"
                            action={(
                                <Button variant="outlined" size="small" startIcon={<Launch />}
                                    onClick={() => window.electronAPI?.system?.openDataFolder?.()}>
                                    {t('settings.openFolder')}
                                </Button>
                            )}
                        />
                    </List>
                    </>}
                    </Paper>
                </TabPanel>

                {/* MCP 服务 */}
                <TabPanel value={settingsTabValue} index={9}>
                    <MCPSettings />
                </TabPanel>

                {/* 桌面卡片 */}
                <TabPanel value={settingsTabValue} index={16}>
                    <DesktopCardSettings />
                </TabPanel>

                {/* 连接手机 */}
                <TabPanel value={settingsTabValue} index={15}>
                    <ConnectPhoneSettings />
                </TabPanel>

                {/* 网页剪藏 */}
                <TabPanel value={settingsTabValue} index={12}>
                    <ClipperSettings />
                </TabPanel>

                {/* 编辑器设置 */}
                <TabPanel value={settingsTabValue} index={10}>
                    <Paper elevation={0} sx={settingsSurfaceSx}>

                    <List disablePadding sx={{ mb: 1 }}>
                        <SettingGroupLabel first>{tr('编辑')}</SettingGroupLabel>
                        <SettingRow
                            primary={t('settings.editorMode')}
                            secondary={t('settings.editorModeDesc')}
                            action={<ChipSelector options={editorModeOptions} value={editorMode}
                                onChange={(value) => handleSettingChange('editorMode', value)} getIcon={o => o.icon} />}
                        />
                        <SettingGroupLabel>{tr('历史版本')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('自动保存历史快照')}
                            secondary={tr('修改前保留旧内容；关闭后已有历史仍可查看和恢复')}
                            action={<Switch checked={settings.noteHistoryEnabled} onChange={e => handleSettingChange('noteHistoryEnabled', e.target.checked)} />}
                        />
                        <SettingRow
                            primary={tr('快照最小间隔')}
                            secondary={tr('间隔内的连续编辑共用一份快照，并非定时保存')}
                            action={<ChipSelector options={[{ value: 30, label: tr('30 秒') }, { value: 60, label: tr('1 分钟') }, { value: 300, label: tr('5 分钟') }, { value: 600, label: tr('10 分钟') }]}
                                value={settings.noteHistoryIntervalSeconds} onChange={value => handleSettingChange('noteHistoryIntervalSeconds', value)} />}
                        />
                        <SettingRow
                            primary={tr('每篇保留版本')}
                            secondary={tr('下次生成快照时按此数量保留，优先删除最早的版本；恢复前仍会保存当前内容')}
                            action={<ChipSelector options={[20, 50, 100, 200].map(value => ({ value, label: tr('{0} 份', value) }))}
                                value={settings.noteHistoryLimit} onChange={value => handleSettingChange('noteHistoryLimit', value)} />}
                        />
                        <SettingGroupLabel>{tr('正文统计')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('显示字数')}
                            secondary={tr('在笔记右下角显示字数')}
                            action={<Switch checked={prefs.editorShowWordCount} onChange={(e) => savePref('editorShowWordCount', e.target.checked)} />}
                        />
                        <SettingRow
                            primary={tr('显示阅读时长')}
                            secondary={tr('在笔记右下角显示预计阅读分钟数，按每分钟约 400 字估算')}
                            action={<Switch checked={prefs.editorShowReadingTime} onChange={(e) => savePref('editorShowReadingTime', e.target.checked)} />}
                        />
                        <SettingGroupLabel>{tr('排版')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('正文字号')}
                            secondary={tr('笔记正文的文字大小，标题按比例跟着变化')}
                            action={<ChipSelector
                                options={[{ value: 'small', label: tr('小') }, { value: 'standard', label: tr('标准') }, { value: 'large', label: tr('大') }]}
                                value={prefs.editorFontSize} onChange={(value) => savePref('editorFontSize', value)} />}
                        />
                        <SettingRow
                            primary={tr('内容宽度')}
                            secondary={tr('宽屏上限制正文宽度并居中，长文读起来更舒服')}
                            action={<ChipSelector
                                options={[{ value: 'full', label: tr('铺满') }, { value: 'readable', label: tr('适合阅读') }]}
                                value={prefs.editorWidth} onChange={(value) => savePref('editorWidth', value)} />}
                        />
                    </List>
                    <Alert severity="info" sx={{ mb: 3 }}>
                        <Typography variant="caption">
                            {t('settings.editorWarning')}
                        </Typography>
                    </Alert>
                    <Divider sx={{ mb: 3 }} />
                    <EditorSettingsPanel
                        aiPanelMode={aiPanelMode}
                        setAiPanelMode={setAiPanelMode}
                        toolbarOrder={toolbarOrder}
                        setToolbarOrder={setToolbarOrder}
                        floatingPanelItems={floatingPanelItems}
                        setFloatingPanelItems={setFloatingPanelItems}
                        contextMenuItems={contextMenuItems}
                        setContextMenuItems={setContextMenuItems}
                    />
                    </Paper>
                </TabPanel>

                {/* 笔记与文件 */}
                <TabPanel value={settingsTabValue} index={13}>
                    <Paper elevation={0} sx={settingsSurfaceSx}>

                    <List disablePadding>
                        <SettingGroupLabel first>{tr('笔记列表')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('显示正文预览')}
                            secondary={tr('在标题下面显示一行正文；关掉后列表更紧凑')}
                            action={<Switch checked={prefs.noteListPreview} onChange={(e) => savePref('noteListPreview', e.target.checked)} />}
                        />
                        <SettingRow
                            primary={tr('时间显示')}
                            secondary={tr('「3 分钟前」或具体的日期和时间')}
                            action={<ChipSelector
                                options={[{ value: 'relative', label: tr('相对时间') }, { value: 'absolute', label: tr('具体日期') }]}
                                value={prefs.noteListTime} onChange={(value) => savePref('noteListTime', value)} />}
                        />
                        <SettingRow
                            primary={tr('保留筛选条件')}
                            secondary={tr('下次打开时接着用上次的标签、类型等筛选；关闭则从全部笔记开始')}
                            action={<Switch checked={Boolean(prefs.noteKeepFilters)} onChange={(e) => savePref('noteKeepFilters', e.target.checked)} />}
                        />

                        {!isWeb && <>
                        <SettingGroupLabel>{tr('用 Flota 打开的文件')}</SettingGroupLabel>
                        <FileTypesSetting />
                        <SettingRow
                            primary={tr('打开外部文件时')}
                            secondary={tr('只读文件总是以预览打开')}
                            action={<ChipSelector
                                options={[{ value: 'preview', label: tr('先预览') }, { value: 'edit', label: tr('直接编辑') }]}
                                value={prefs.externalFileMode} onChange={(value) => savePref('externalFileMode', value)} />}
                        />
                        </>}

                        <SettingGroupLabel>{tr('附件')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('附件最大大小 (MB)')}
                            secondary={tr('超过此大小的文件无法添加为附件，0 表示不限制')}
                            action={(
                                <TextField
                                    size="small"
                                    type="number"
                                    inputProps={{ min: 0, step: 1, style: { textAlign: 'right', width: 80 } }}
                                    value={Number.isFinite(Number(settings.attachmentMaxSizeMB)) ? Number(settings.attachmentMaxSizeMB) : 50}
                                    onChange={(e) => setSettings(prev => ({ ...prev, attachmentMaxSizeMB: e.target.value as unknown as number }))}
                                    onBlur={(e) => {
                                        const raw = Number(e.target.value)
                                        const value = Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 50
                                        handleSettingChange('attachmentMaxSizeMB', value)
                                    }}
                                />
                            )}
                        />
                    </List>
                    </Paper>
                </TabPanel>

                {/* 待办 */}
                <TabPanel value={settingsTabValue} index={14}>
                    <Paper elevation={0} sx={settingsSurfaceSx}>

                    <List disablePadding>
                        <SettingGroupLabel first>{tr('待办页')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('默认视图')}
                            secondary={tr('四象限按重要 / 紧急分组；专注视图适合一项一项做')}
                            action={<ChipSelector
                                options={[{ value: 'quadrant', label: tr('四象限') }, { value: 'focus', label: tr('专注') }, { value: 'last', label: tr('记住上次') }]}
                                value={prefs.todoDefaultView} onChange={(value) => savePref('todoDefaultView', value)} />}
                        />
                        <SettingRow
                            primary={tr('默认排序')}
                            secondary={tr('侧栏待办列表的排列方式')}
                            action={<ChipSelector
                                options={[{ value: 'priority', label: tr('优先级') }, { value: 'dueDate', label: tr('截止日期') }, { value: 'createdAt', label: tr('创建日期') }]}
                                value={prefs.todoSortBy} onChange={(value) => savePref('todoSortBy', value)} />}
                        />
                        <SettingRow
                            primary={tr('显示已完成的待办')}
                            secondary={tr('启动后待办页里要不要列出已经完成的事项')}
                            action={<ChipSelector
                                options={[{ value: false, label: tr('隐藏') }, { value: true, label: tr('显示') }, { value: 'last', label: tr('记住上次') }]}
                                value={prefs.todoShowCompleted} onChange={(value) => savePref('todoShowCompleted', value)} />}
                        />
                        {isWeb && <BrowserNotificationSetting />}
                        <SettingGroupLabel>{tr('日历页')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('日历默认显示')}
                            secondary={tr('启动后日历里先看哪一类内容')}
                            action={<ChipSelector
                                options={[{ value: 'todos', label: tr('待办') }, { value: 'notes', label: tr('笔记') }, { value: 'focus', label: tr('专注') }, { value: 'last', label: tr('记住上次') }]}
                                value={prefs.calendarDefaultView} onChange={(value) => savePref('calendarDefaultView', value)} />}
                        />
                        <SettingGroupLabel>{tr('新建待办')}</SettingGroupLabel>
                        <SettingRow
                            primary={tr('默认截止日期')}
                            secondary={tr('新建待办时自动填上的截止日期，之后可以改')}
                            action={<ChipSelector
                                options={[{ value: 'none', label: tr('不设置') }, { value: 'today', label: tr('今天') }]}
                                value={prefs.todoDefaultDue} onChange={(value) => savePref('todoDefaultDue', value)} />}
                        />
                    </List>
                    </Paper>
                </TabPanel>

                {/* 关于 */}
                <TabPanel value={settingsTabValue} index={11}>
                    <Paper elevation={0} sx={{ ...settingsSurfaceSx, textAlign: 'center' }}>
                        <Box sx={{ display: 'flex', justifyContent: 'center', mb: 3 }}>
                            <img
                                src={isDark ? './about_darkmode.png' : './about_lightmode.png'}
                                alt="Flota"
                                style={{ maxWidth: '100%', width: 360, borderRadius: 12 }}
                            />
                        </Box>
                        {isWeb
                            ? <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>{`Flota v${appVersion}`}</Typography>
                            : <AppUpdateCard
                            version={appVersion}
                            info={updateInfo}
                            autoCheck={prefs.autoCheckUpdates !== false}
                            onAutoCheckChange={(on) => savePref('autoCheckUpdates', on)}
                            onCheck={handleCheckForUpdates}
                            managedByStore={isStoreBuild}
                        />}

                        <Box sx={{ display: 'flex', justifyContent: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                            <Button
                                variant="contained"
                                size="small"
                                startIcon={<ContentCopyIcon />}
                                onClick={handleCopyDebugInfo}
                                sx={{
                                    borderRadius: 2,
                                    textTransform: 'none',
                                    px: 1.8
                                }}
                            >
                                {t('about.copyDebugInfo') || tr('复制调试信息')}
                            </Button>
                            <Button
                                variant="outlined"
                                size="small"
                                startIcon={<Launch />}
                                onClick={() => {
                                    if (window.electronAPI?.system) {
                                        window.electronAPI.system.openExternal('https://github.com/Xperiamol/Flota');
                                    }
                                }}
                            >
                                {t('about.githubRepo')}
                            </Button>
                        </Box>

                        <Typography variant="body2" color="text.secondary" sx={{ mt: 4 }}>
                            {t('about.copyright')}
                        </Typography>

                        <Divider sx={{ my: 4 }} />

                        <Typography variant="h6" gutterBottom>
                            {t('about.openSourceLicenses')}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            {t('about.openSourceDesc')}
                        </Typography>

                        <OpenSourceLicenses />
                    </Paper>
                </TabPanel>
            </Box>

            {/* 导入对话框 */}
            <Dialog open={importDialog} maxWidth="sm" fullWidth>
                <DialogTitle>{t('dialog.importData')}</DialogTitle>
                <DialogContent>
                    <Box sx={{ mb: 2 }}>
                        <Typography variant="body2" color="text.secondary">
                            {importStatus}
                        </Typography>
                    </Box>
                    <LinearProgress variant="determinate" value={importProgress} />
                </DialogContent>
                <DialogActions>
                    <Button size="small" onClick={() => setImportDialog(false)} disabled={importProgress > 0 && importProgress < 100}>
                        {importProgress === 100 ? t('dialog.done') : t('dialog.cancel')}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 提示消息 */}
            <Snackbar
                open={snackbar.open}
                autoHideDuration={3000}
                onClose={closeSnackbar}
            >
                <Alert severity={snackbar.severity} onClose={closeSnackbar}>
                    {snackbar.message}
                </Alert>
            </Snackbar>
        </Box>
    );
};

export default Settings;
