import { tr } from './tr.mjs'
const AUDIO_MARKDOWN_PATTERN = /!\[[^\]]*\]\((audio\/[^)]+|app:\/\/audio\/[^)]+|[^)]+\.(?:m4a|mp3|wav|ogg|aac|opus|flac|webm)(?:\?[^)]*)?)\)/gi

export const isPlaceholderOnlyPreview = (text = '') => [tr('【语音】'), tr('【图片】')].includes(String(text || '').trim())

/**
 * 去掉块级 Markdown 语法，只留可读文字（列表预览、时间轴卡片、拖拽预览共用）。
 * 代码块必须最先整体替换：否则里面的 `-`、`#`、`|` 会被后面的行规则打散。
 */
export const stripMarkdownBlocks = (content = '') => String(content || '')
  .replace(/\r\n?/g, '\n')
  .replace(/```[\s\S]*?(?:```|$)/g, tr('\n【代码】\n'))
  .replace(/~~~[\s\S]*?(?:~~~|$)/g, tr('\n【代码】\n'))
  .replace(/\$\$[\s\S]*?\$\$/g, tr('\n【公式】\n'))
  // 表格：删掉 |---|---| 分隔行，内容行的竖线换成空格
  .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/gm, '')
  .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row) => row.split('|').map((cell) => cell.trim()).filter(Boolean).join('  '))
  // 分割线
  .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
  // 引用与提示块先去掉（提示块里常是列表：> - 要点），再去列表 / 标题（允许缩进，嵌套列表同样处理）
  .replace(/^[ \t]*>+[ \t]?/gm, '')
  // 提示块标记 [!tip] / [!note]- 与 :::tip 容器的起止行
  .replace(/^[ \t]*\[![\w-]+\][+-]?[ \t]*/gm, '')
  .replace(/^[ \t]*:::[ \t]*[\w-]*[ \t]*/gm, '')
  .replace(/^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/gm, '')
  .replace(/^[ \t]*[-*+][ \t]+/gm, '')
  .replace(/^[ \t]*\d+[.)][ \t]+/gm, '')
  .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')

/**
 * 去掉行内强调标记。只去成对的标记：snake_case、C# 之类的普通字符不能被误删。
 */
export const stripMarkdownInline = (text = '') => String(text || '')
  .replace(/\{color:[^}]+\}(.+?)\{\/color\}/g, '$1')
  .replace(/==(?:\{[^}]+\})?(.+?)==/g, '$1')
  .replace(/\+\+(.+?)\+\+/g, '$1')
  .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
  .replace(/`([^`\n]+)`/g, '$1')
  .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
  .replace(/(^|[^\w*])[*_](?=\S)([^*_\n]*?\S)[*_](?![\w*])/g, '$1$2')
  .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
  .replace(/\$(?=\S)([^$\n]+?\S)\$/g, '$1')

export const stripMarkdownToPreviewText = (content = '') => String(content).startsWith('FLOTA-LOCK-1:') ? tr('已加密') : stripMarkdownInline(
  stripMarkdownBlocks(content)
    .replace(AUDIO_MARKDOWN_PATTERN, tr('【语音】'))
    .replace(/!\[[^\]]*\]\([^)]+\)/g, tr('【图片】'))
    .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
    .replace(/<\/?[a-zA-Z][^<\n]*?(?=<|$)/g, ' ')
    .replace(/&nbsp;/g, ' ')
    // 编辑器把正文里的 `<div>` 存成 `&lt;div>`，预览要还原成原来的字符（一次替换，避免 &amp;lt; 被解码两次）
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[name])
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
)
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{2,}/g, '\n')
  .trim()
  .replace(/\s*\n\s*/g, ' ')

/** 引用处显示的笔记名：随手记多半没有标题，用正文开头代替 */
export const noteLabel = (note, length = 24) => {
  const title = String(note?.title || '').trim()
  if (title && title !== '无标题' && title !== 'Untitled') return title
  return stripMarkdownToPreviewText(note?.content || '').trim().slice(0, length) || tr('未命名')
}
