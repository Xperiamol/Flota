import { tr } from '../../utils/tr.mjs'
// 上下文菜单项配置常量（从 WYSIWYGEditor 抽出，避免 Settings 反向 import 整个编辑器）
export const DEFAULT_CONTEXT_MENU_ITEMS = [
  'bookmark',
  'undo', 'redo', 'cut', 'copy', 'paste', 'pastePlain', 'selectAll',
  'bold', 'italic', 'link', 'blockSelect', 'table',
]

export const ALL_CONTEXT_MENU_ITEMS = [
  'bookmark',
  'undo', 'redo', 'cut', 'copy', 'paste', 'pastePlain', 'selectAll',
  'bold', 'italic', 'code', 'link',
  'heading1', 'heading2', 'bulletList', 'orderedList', 'taskList', 'blockquote',
  'paragraph', 'blockSelect', 'copyBlock', 'duplicateBlock', 'deleteBlock', 'callout', 'table',
]

export const CONTEXT_MENU_ITEM_LABELS = {
  bookmark: tr('添加书签'),
  undo: tr('撤销'),
  redo: tr('重做'),
  cut: tr('剪切'),
  copy: tr('复制'),
  paste: tr('粘贴'),
  pastePlain: tr('无格式粘贴'),
  selectAll: tr('全选'),
  bold: tr('加粗'),
  italic: tr('斜体'),
  code: tr('行内代码'),
  link: tr('链接'),
  heading1: tr('标题 1'),
  heading2: tr('标题 2'),
  bulletList: tr('项目符号列表'),
  orderedList: tr('编号列表'),
  taskList: tr('任务列表'),
  blockquote: tr('引用'),
  paragraph: tr('正文'),
  blockSelect: tr('块多选'),
  copyBlock: tr('复制当前块'),
  duplicateBlock: tr('复制一份当前块'),
  deleteBlock: tr('删除当前块'),
  callout: 'Callout',
  table: tr('表格操作'),
}
