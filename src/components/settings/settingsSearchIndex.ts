import { tr } from '../../utils/tr.ts'
import { isWeb } from '../../utils/isWeb.ts'
import { SETTINGS_GROUPS } from './settingsCategories.ts'

// 关键词只用于本机查找设置，不包含用户填写的配置值。
const TOPICS = {
  0: [[tr('首次使用引导'), tr('新手 教程 onboarding')], [tr('开机自启动'), tr('启动 auto launch')], [tr('启动时打开'), tr('首页')], [tr('启动时的侧栏'), tr('记住上次 展开 收起 折叠')], [tr('关闭主窗口时'), tr('托盘 退出')], [tr('隐藏模式'), tr('隐身 隐私')], [tr('语言'), tr('中文 English')]],
  1: [[tr('主题'), tr('深色 浅色 自动 dark light')], [tr('主题颜色'), tr('配色')], [tr('背景'), tr('壁纸 纹理 皮革 钢铁 透明度')], [tr('背景遮罩'), tr('透明')], [tr('画布风格'), tr('手绘')], [tr('标题栏样式'), tr('窗口')], [tr('圣诞模式'), tr('雪花 特效')]],
  2: [[tr('快捷键'), tr('热键 keyboard shortcut 新建笔记 快速输入')]],
  3: [[tr('AI 服务配置'), tr('模型 model API 密钥 服务商 base url')], [tr('图片理解'), tr('多模态 vision')], [tr('联网搜索'), tr('搜索引擎')]],
  4: [[tr('本机离线'), tr('Whisper 本地模型 下载 offline 录音')], [tr('火山引擎'), tr('语音识别 云端 speech')], [tr('识别语言'), tr('自动识别')]],
  5: [[tr('对话后自动记忆'), tr('长期记忆 自动提取 memory')], [tr('记忆引擎'), tr('记忆管理 删除记忆')]],
  6: [['WebDAV', tr('坚果云 同步 NAS')], [tr('多网盘备份'), tr('云备份 历史 附件')], [tr('Google 日历'), 'calendar'], ['CalDAV', tr('日历同步')]],
  7: [[tr('网络代理'), tr('HTTP SOCKS proxy 端口')]],
  8: [[tr('本地使用量'), tr('存储 空间 磁盘')], [tr('导入'), tr('Obsidian 旧版 数据迁移')], [tr('导出'), tr('备份 恢复 数据')], [tr('数据库位置'), tr('数据目录 文件夹')], [tr('回收站'), tr('保留 永久删除')]],
  9: [[tr('MCP 服务'), tr('AI 客户端 端口 连接')]],
  10: [[tr('编辑模式'), tr('Markdown 所见即所得')], [tr('自动保存历史快照'), tr('历史版本 恢复 快照 snapshot')], [tr('快照最小间隔'), tr('历史频率')], [tr('每篇保留版本'), tr('历史数量 上限')], [tr('显示字数'), tr('字数统计')], [tr('显示阅读时长'), tr('阅读时间 分钟')], [tr('正文字号'), tr('字体 大小')], [tr('内容宽度'), tr('排版')], [tr('浮动面板'), tr('AI 面板 选中文字 浮窗')], [tr('工具栏'), tr('按钮 浮动 右键菜单')]],
  11: [[tr('关于'), tr('版本 更新 许可证 开源')]],
  12: [[tr('网页剪藏'), tr('浏览器 扩展 clipper 剪藏端口')]],
  13: [[tr('显示正文预览'), tr('笔记列表 摘要')], [tr('时间显示'), tr('修改时间')], [tr('保留筛选条件'), tr('记住上次 标签 筛选')], [tr('打开外部文件时'), tr('文件 关联')], [tr('附件最大大小 (MB)'), tr('附件 限制 图片 音频')]],
  16: [[tr('桌面上的卡片'), tr('桌面 组件 小组件 卡片 固定 移除 widget')], [tr('启动时放回桌面'), tr('恢复 启动')], [tr('不透明度'), tr('透明 半透明')], [tr('大小'), tr('缩放 尺寸')], [tr('背景模糊'), tr('毛玻璃 亚克力 高斯模糊 blur')], [tr('点击穿透'), tr('穿透 鼠标')]],
  15: [[tr('连接手机'), tr('手机版 安卓 Android 扫码 二维码 迁移 同步账号 AI 设置 语音转文字 下载')]],
  14: [[tr('默认视图'), tr('待办 列表 看板')], [tr('默认排序'), tr('待办 优先级')], [tr('显示已完成的待办'), tr('完成 隐藏')], [tr('默认截止日期'), tr('新建待办 日期')], [tr('日历默认显示'), tr('记住上次 日历')]],
}

/** 网页版没有的设置项，搜索里也不出现 */
const DESKTOP_ONLY = new Set([tr('开机自启动'), tr('关闭主窗口时'), tr('隐藏模式'), tr('标题栏样式'), tr('本地使用量'), tr('导入'), tr('导出'), tr('数据库位置'), tr('打开外部文件时')])
const shown = (label: string) => !isWeb || !DESKTOP_ONLY.has(label)

export const SETTINGS_SEARCH_ITEMS = SETTINGS_GROUPS.flatMap(group => group.items.flatMap(category => [
  { id: `${category.id}-category`, tab: category.id, label: category.name, category: category.name, group: group.label, keywords: '' },
  ...(TOPICS[category.id] || []).filter(([label]) => shown(label)).map(([label, keywords], index) => ({ id: `${category.id}-${index}`, tab: category.id, label, category: category.name, group: group.label, keywords })),
]))

export const searchSettings = (query: string) => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return SETTINGS_SEARCH_ITEMS.map(item => {
    const label = item.label.toLowerCase()
    const text = `${label} ${item.category} ${item.keywords}`.toLowerCase()
    return { ...item, score: words.every(word => text.includes(word)) ? words.reduce((sum, word) => sum + (label === word ? 10 : label.includes(word) ? 4 : 1), 0) : 0 }
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 16)
}
