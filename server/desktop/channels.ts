// 网页能调用哪些后台接口。默认全部拒绝：电脑版的接口假定调用者就坐在这台电脑前，
// 能读写任意路径、装插件、打开程序的那些绝不能放到网上。
const ALLOWED_PREFIXES = ['note:', 'todo:', 'tag:', 'tags:', 'conversation:', 'setting:', 'ai:', 'retrieval:', 'mem0:', 'caldav:']
const ALLOWED = new Set([
  'whiteboard:save-images', 'whiteboard:load-images', 'whiteboard:save-preview', 'whiteboard:delete-preview',
  'image:save-from-buffer', 'image:get-path', 'image:get-base64',
  'audio:save-from-buffer', 'audio:resolve-source', 'audio:transcript', 'audio:save-transcript',
  'attachments:save-from-buffer', 'attachments:read-as-data-url',
  'system:get-version', 'system:get-platform', 'system:get-distribution', 'system:get-theme',
  'plugin-store:list-installed', 'plugin-store:list-available',
  'widget:list', 'widget:all-instances', 'widget:instances', 'widget:store-list',
  'google-calendar:get-config', 'google-calendar:get-status', 'proxy:get-config',
  'sync:get-status', 'sync:manual-sync', 'sync:resolve-conflict', 'network:is-online', 'network:get-offline-queue-length', 'window:take-restore-state', 'window:renderer-ready',
])
// 前缀放行里仍要拦下的：弹出本机对话框、写本机文件或改动本机的
const DENIED = new Set([
  'note:export', 'note:export-document', 'note:import', 'note:share-image', 'note:share-private-targets',
  'setting:select-wallpaper', 'setting:set-auto-launch', 'setting:export', 'setting:import',
  'todo:export', 'todo:import', 'mem0:download-model', 'mem0:set-model', 'mem0:import-model',
])

export const isAllowed = (channel: string) =>
  !DENIED.has(channel) && (ALLOWED.has(channel) || ALLOWED_PREFIXES.some((prefix) => channel.startsWith(prefix)))

const insideImages = (value: unknown) =>
  typeof value === 'string' && /^(?:app:\/\/)?images\//.test(value) && !value.split(/[\\/]/).includes('..')

/** 参数里带文件位置的接口：桌面版信任自己的界面，这里不能信任传来的值 */
const ARGUMENTS: Record<string, (args: any[]) => boolean> = {
  'image:get-path': ([file]) => insideImages(file),
  'image:get-base64': ([file]) => insideImages(file),
  'whiteboard:save-preview': ([{ syncId }]) => /^[\w-]+$/.test(syncId),
}
export const hasSafeArguments = (channel: string, args: any[]) => {
  try { return ARGUMENTS[channel]?.(args) ?? true } catch { return false }
}
