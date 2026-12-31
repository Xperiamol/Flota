// 网页能调用哪些后台接口：逐条列出，没列的一律拒绝。电脑版的接口假定调用者就坐在这台电脑前，
// 能读写任意路径、装插件、打开程序的那些绝不能放到网上；电脑版以后新增的接口也不会自动开放。
const CHANNELS: Record<string, string> = {
  note: `create get-by-id get-all get-changed get-pinned get-deleted get-recently-modified get-revision update auto-save
    versions version restore-version delete restore permanent-delete empty-trash toggle-pin search related
    batch-update batch-delete batch-restore batch-permanent-delete batch-set-tags stage-draft clear-draft
    get-stats get-activity-heatmap get-activity-range get-trash-policy set-trash-retention`,
  todo: `create getAll getByQuadrant update delete restore toggleComplete setCompleted addFocusTime getStats getDueToday getByDate
    getOverdue search getByPriority getByDueDate getByCreatedAt batchUpdate batchDelete batchComplete getPriorityStats
    getTagSuggestions searchTags getTodoTagStats getRecurring processRecurring getSubtasks getSubtasksForParents`,
  tag: 'get-all search get-suggestions get-stats delete cleanup recalculate-usage batch-delete',
  tags: 'getPopular',
  conversation: 'get-all save delete delete-many',
  setting: 'get get-multiple get-all get-by-type get-theme get-window get-editor set set-multiple delete delete-multiple search get-stats get-auto-launch',
  ai: `daily-greeting get-config save-config test-connection test-web-search get-providers chat compose-canvas cancel-chat
    auto-annotate execute-pending-action undo-action automations-list automations-remove cancel-pending-action consume-pending-action
    session-send session-cancel session-retry session-active-streams session-action-begin session-action-finish
    session-action-dismiss session-action-restore session-memory-reverted`,
  // 长期记忆在网页版不可用：只回答“没有”，不开放写入和下载
  mem0: 'is-available status stats get search',
  retrieval: 'get-enabled set-enabled',
  whiteboard: 'save-images load-images save-preview',
  image: 'save-from-buffer get-path get-base64',
  audio: 'save-from-buffer resolve-source transcript save-transcript',
  attachments: 'save-from-buffer read-as-data-url',
  system: 'get-version get-platform get-distribution',
  'plugin-store': 'list-installed list-available',
  widget: 'list all-instances instances store-list',
  sync: 'get-status manual-sync resolve-conflict',
  network: 'is-online get-offline-queue-length',
  window: 'take-restore-state todo-reminder-action',
  // 标题栏的同步状态会读这几项
  'google-calendar': 'get-config get-status',
  caldav: 'get-config get-status',
  proxy: 'get-config',
}
const ALLOWED = new Set(Object.entries(CHANNELS).flatMap(([group, names]) => names.split(/\s+/).map((name) => `${group}:${name}`)))

export const isAllowed = (channel: string) => ALLOWED.has(channel)

const insideImages = (value: unknown) =>
  typeof value === 'string' && /^(?:app:\/\/)?images\//.test(value) && !value.split(/[\\/]/).includes('..')
const fileName = (value: unknown) => typeof value === 'string' && !/[\\/]/.test(value)

/** 参数里带文件位置的接口：桌面版信任自己的界面，这里不能信任传来的值 */
const ARGUMENTS: Record<string, (args: any[]) => boolean> = {
  'image:get-path': ([file]) => insideImages(file),
  'image:get-base64': ([file]) => insideImages(file),
  'image:save-from-buffer': ([, name]) => fileName(name),
  'audio:save-from-buffer': ([, name]) => fileName(name),
  'whiteboard:load-images': ([files]) => Object.values(files).every((file: any) => file?.dataURL || fileName(file?.fileName)),
  'whiteboard:save-preview': ([{ syncId }]) => /^[\w-]+$/.test(syncId),
}
export const hasSafeArguments = (channel: string, args: any[]) => {
  try { return ARGUMENTS[channel]?.(args) ?? true } catch { return false }
}
