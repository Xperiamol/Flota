import { tr } from '../../utils/tr.ts'
import { isWeb } from '../../utils/isWeb.ts'
/**
 * 设置分类：侧栏分组展示；id 是历史上的 tab 序号（其他页面用它跳转，不要改动已有 id）。
 * 标题栏显示「设置 · 分类名」，新增分类在这里登记名字即可。
 */
export const ABOUT_TAB = 11

const GROUPS = [
  { label: tr('通用'), items: [
    { id: 0, name: tr('通用'), icon: 'general' },
    { id: 1, name: tr('外观'), icon: 'appearance' },
    { id: 16, name: tr('桌面卡片'), icon: 'desktopCards' },
    { id: 2, name: tr('快捷键'), icon: 'shortcuts' },
  ] },
  { label: tr('记录'), items: [
    { id: 10, name: tr('编辑器'), icon: 'editor' },
    { id: 13, name: tr('笔记与文件'), icon: 'files' },
    { id: 14, name: tr('待办'), icon: 'todo' },
    { id: 12, name: tr('网页剪藏'), icon: 'clipper' },
  ] },
  { label: tr('智能'), items: [
    { id: 3, name: 'AI', icon: 'ai' },
    { id: 4, name: tr('语音转文字'), icon: 'stt' },
    { id: 5, name: tr('记忆引擎'), icon: 'memory' },
  ] },
  { label: tr('数据'), items: [
    { id: 15, name: tr('连接手机'), icon: 'phone' },
    { id: 6, name: tr('云同步'), icon: 'cloud' },
    { id: 8, name: tr('数据管理'), icon: 'data' },
  ] },
  { label: tr('高级'), items: [
    { id: 7, name: tr('网络代理'), icon: 'proxy' },
    { id: 9, name: tr('MCP 服务'), icon: 'mcp' },
  ] },
  { label: null, items: [
    { id: ABOUT_TAB, name: tr('关于'), icon: 'about' },
  ] },
]

/** 只对装在电脑上的版本有意义：桌面卡片、快捷键、剪藏扩展、本机模型、同步账号、本机端口 */
const DESKTOP_ONLY = new Set([16, 2, 12, 4, 5, 15, 6, 7, 9])

export const SETTINGS_GROUPS = isWeb
  ? GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => !DESKTOP_ONLY.has(item.id)) })).filter((group) => group.items.length)
  : GROUPS

export const SETTINGS_CATEGORY_NAMES = Object.fromEntries(
  SETTINGS_GROUPS.flatMap((group) => group.items).map((item) => [item.id, item.name])
)
