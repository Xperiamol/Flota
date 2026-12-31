import { tr } from '../../utils/tr.ts'
/**
 * 插件系统共享工具函数
 */
export const getDisplayCategories = (plugin: any) => {
  if (!plugin) return []
  const categories = plugin.categories || []
  if (Array.isArray(categories)) return categories
  return typeof categories === 'string' ? [categories] : []
}

export const formatPermissions = (permissions: any) => {
  if (!permissions) return []
  if (Array.isArray(permissions)) return permissions
  return Object.entries(permissions)
    .filter(([, value]) => Boolean(value))
    .map(([key]) => key)
}

export const filterPlugins = (plugins: any[], { search, category }: { search?: string; category?: string }) => {
  if (!Array.isArray(plugins) || plugins.length === 0) return []
  return plugins.filter((plugin) => {
    const matchesCategory =
      !category || category === 'all' || getDisplayCategories(plugin).some((item) => item === category)
    if (!matchesCategory) return false
    if (!search) return true
    const keywords = `${plugin.name || ''} ${plugin.description || ''} ${plugin.author?.name || ''}`.toLowerCase()
    return keywords.includes(search.toLowerCase())
  })
}

export const permissionDescriptions = {
  'notes:read': tr('读取你的笔记列表与基础元数据（标题、标签、时间等）'),
  'notes:read:full': tr('读取笔记的完整内容，包括正文、收藏状态等所有信息'),
  'notes:write': tr('创建或更新笔记内容'),
  'todos:read': tr('读取待办事项列表与基础信息（标题、完成状态、优先级等）'),
  'todos:read:full': tr('读取待办事项的完整信息，包括描述、截止时间、提醒等'),
  'todos:write': tr('创建或更新待办事项'),
  'tags:read': tr('读取标签列表和标签统计信息'),
  'tags:write': tr('创建、更新或删除标签'),
  'ui:open-note': tr('请求宿主应用打开指定笔记'),
  'ui:theme': tr('读取或修改应用主题，注入自定义样式'),
  'notifications:show': tr('通过宿主通知中心展示提示'),
  'settings:read': tr('读取基础设置用于适配展示'),
  'storage:read': tr('访问插件私有存储中的数据'),
  'storage:write': tr('写入或删除插件私有存储数据'),
  'network:request': tr('发起网络请求，访问互联网资源'),
  'filesystem:read': tr('通过对话框选择并读取文件内容'),
  'filesystem:write': tr('通过对话框选择位置并写入文件'),
  'clipboard:read': tr('读取系统剪贴板中的文本或图片'),
  'clipboard:write': tr('写入文本或图片到系统剪贴板'),
  'search:advanced': tr('使用高级搜索功能（全文搜索、过滤等）'),
  'attachments:read': tr('读取笔记的附件列表和附件信息'),
  'attachments:write': tr('上传或删除笔记附件'),
  'events:subscribe': tr('订阅应用事件（笔记创建、待办完成等）'),
  'scheduler:create': tr('创建和管理定时任务'),
  'analytics:read': tr('读取笔记和待办的统计分析数据'),
  'markdown:extend': tr('扩展 Markdown 语法，注册自定义渲染器'),
  'ai:inference': tr('调用 AI 服务进行推理（需用户配置 AI）'),
  'ai:complete': tr('在组件内调用 AI（需用户配置 AI，每天有调用额度）')
}

// 旧版内置插件的名字带「(Built-in)」后缀（已安装的副本里还会保留），显示时去掉，改用「内置」标签
const BUILTIN_SUFFIX = /\s*\(Built-in\)\s*$/i

/** 插件显示名 */
export const pluginDisplayName = (plugin: any) => {
  // 市场里的名字优先：已安装的副本可能还是旧 manifest
  const name = plugin?.name || plugin?.manifest?.name || plugin?.id || tr('未知插件')
  return String(name).replace(BUILTIN_SUFFIX, '')
}

/** 是否 Flota 自带的插件 */
export const isBuiltinPlugin = (plugin: any) => Boolean(
  plugin?.builtin || plugin?.manifest?.builtin || BUILTIN_SUFFIX.test(plugin?.manifest?.name || plugin?.name || '')
)
