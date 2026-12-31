import { tr } from './tr.ts'
import { createMarkdownRenderer, prepareMarkdownForDisplay } from '../markdown/index.ts'
import { sanitizeMarkdownHtml } from '../markdown/sanitizeHtml.ts'
import markdownCss from '../markdown/markdown.css?raw'
import highlightCss from 'highlight.js/styles/github.css?raw'
import { imageAPI } from '../api/imageAPI'

// 把笔记 markdown 渲染为「自包含」HTML 文档：内联图片为 base64 + 内嵌样式。
// 供 PDF / PNG / HTML 导出共用，确保离屏窗口或外部浏览器都能正确显示。

const escapeHtml = (s) => String(s || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

const AUDIO_EXTS = new Set(['.m4a', '.mp3', '.ogg', '.wav', '.aac', '.opus', '.flac', '.webm'])
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif', '.ico'])

const getExtension = (value) => {
  const match = String(value || '').toLowerCase().match(/\.([a-z0-9]+)(?:[?#]|$)/)
  return match ? `.${match[1]}` : ''
}

const isManagedLocalFile = (value) => /^(?:app:\/\/)?(?:attachments|audio)\//i.test(String(value || ''))

// PDF/HTML 无法可靠携带 Flota 私有目录里的附件。先保留和编辑器一致的文件卡片外观，
// 明确标为本地附件；不要写入不可移植、还会泄露用户目录结构的 file:// 绝对路径。
const renderLocalFileCards = (rootEl: Element, { linkAttachments = false }: { linkAttachments?: boolean } = {}) => {
  const attachments: Array<{ id: number; ref: string; name: string }> = []
  const candidates = Array.from(rootEl.querySelectorAll('img, a'))
  for (const node of candidates) {
    const ref = node.getAttribute('data-original-src')
      || node.getAttribute(node.tagName === 'A' ? 'href' : 'src')
      || ''
    if (!isManagedLocalFile(ref)) continue

    const ext = getExtension(ref)
    if (IMAGE_EXTS.has(ext)) continue
    const sourceName = ref.split('/').pop() || ''
    const fallbackName = /^[a-f0-9]{40}(?:\.|$)/i.test(sourceName)
      ? tr('附件{0}', ext)
      : (sourceName || tr('附件{0}', ext))
    const filename = (node.getAttribute('alt') || node.textContent || '').trim() || fallbackName
    const typeLabel = AUDIO_EXTS.has(ext) ? 'AUDIO' : (ext.slice(1).toUpperCase() || tr('文件')).slice(0, 5)
    const attachmentId = attachments.length
    attachments.push({ id: attachmentId, ref: ref.replace(/^app:\/\//i, ''), name: filename })

    const card = document.createElement(linkAttachments ? 'a' : 'span')
    card.className = 'export-attachment-card'
    card.setAttribute('data-flota-attachment-ref', ref.replace(/^app:\/\//i, ''))
    if (linkAttachments) card.setAttribute('href', `flota-attachment://${attachmentId}`)

    const icon = document.createElement('span')
    icon.className = 'export-attachment-icon'
    icon.textContent = typeLabel

    const content = document.createElement('span')
    content.className = 'export-attachment-content'
    const name = document.createElement('span')
    name.className = 'export-attachment-name'
    name.textContent = filename
    const hint = document.createElement('span')
    hint.className = 'export-attachment-hint'
    hint.textContent = linkAttachments ? tr('资料包附件') : tr('本地附件 · 未嵌入此文档')
    content.append(name, hint)
    card.append(icon, content)
    node.replaceWith(card)
  }
  return attachments
}

// 把 markdown 里的相对 / app:// 图片解析为 base64 data URL
const inlineImages = async (rootEl: Element) => {
  const imgs = Array.from(rootEl.querySelectorAll('img'))
  await Promise.all(imgs.map(async (img) => {
    const src = img.getAttribute('src') || img.getAttribute('data-original-src') || ''
    if (!src || src.startsWith('data:') || src.startsWith('http://') || src.startsWith('https://')) {
      if (src) img.setAttribute('src', src)
      return
    }
    try {
      let relative = src
      if (relative.startsWith('app://')) relative = relative.replace('app://', '').split('?')[0]
      if (relative.startsWith('file://')) {
        // file:// 走原样，离屏窗口本地可读
        img.setAttribute('src', relative)
        return
      }
      const base64 = await imageAPI.getBase64(relative)
      if (base64) img.setAttribute('src', base64)
    } catch {
      // 解析失败则移除 src，避免坏图标
      img.removeAttribute('src')
    }
  }))
}

// 生成渲染用 HTML 片段（开启原始 HTML 透传以还原内联 <span style> 等富文本，
// 再用与预览一致的白名单清洗器 sanitize，避免格式以纯文本泄露）
const renderMarkdownToFragment = (markdown) => {
  const md = createMarkdownRenderer({
    html: true,
    pluginOptions: {
      highlight: { className: 'markdown-highlight' },
      colorText: { className: 'markdown-color-text' },
      callout: { className: 'markdown-callout' },
      tag: { className: 'markdown-tag' },
      customContainer: { className: 'markdown-container' },
    },
  })
  return sanitizeMarkdownHtml(md.render(prepareMarkdownForDisplay(markdown || '')))
}

/**
 * 构建自包含 HTML 文档字符串
 * @param {{ title?: string, content?: string, tags?: string, theme?: 'light'|'dark' }} note
 */
export const buildExportHtml = async (
  { title = '', content = '', tags = '', theme = 'light' } = {},
  { linkAttachments = false, attachmentManifest = null, card = null } = {},
) => {
  // 编辑器在表格、代码后面留的空行不进成品
  const bodyHtml = renderMarkdownToFragment(String(content || '').replace(/(?:\s|&nbsp;|<br\s*\/?>)+$/i, ''))

  // 在临时容器里内联图片
  const holder = document.createElement('div')
  holder.innerHTML = bodyHtml
  const attachments = renderLocalFileCards(holder, { linkAttachments })
  if (Array.isArray(attachmentManifest)) attachmentManifest.push(...attachments)
  await inlineImages(holder)
  const inlinedBody = holder.innerHTML

  const tagList = String(tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
  const tagsHtml = tagList.length
    ? `<div class="export-tags">${tagList.map((t) => `<span class="export-tag">#${escapeHtml(t)}</span>`).join('')}</div>`
    : ''

  const isDark = theme === 'dark'
  const pageBg = isDark ? '#161618' : '#ffffff'
  const pageColor = isDark ? '#e6e6e8' : '#1f2937'
  const titleColor = isDark ? '#fafafa' : '#111827'
  const tagColor = isDark ? '#93c5fd' : '#2563eb'

  // 分享图片：按 540px 排版、2 倍输出成 1080 宽，四周 32px（成图 64px）的圆角卡片；样式与手机版一致
  const cardCss = card ? `
html, body { background: ${isDark ? '#0e0e10' : '#f1f1f4'}; }
body { display: flow-root; }
.export-root { max-width: none; margin: 32px; padding: 24px 22px; border-radius: 18px; background: ${pageBg}; overflow: hidden; }
.export-body > :first-child { margin-top: 0; }
.export-body > :last-child { margin-bottom: 0; }
.export-date { font-size: 12px; color: ${isDark ? '#9d9da5' : '#6e6e76'}; margin: 0 0 16px; }
` : ''
  const headingHtml = card && !card.heading ? '' : [
    card && !title ? '' : `<h1 class="export-title">${escapeHtml(title || tr('未命名笔记'))}</h1>`,
    card?.date ? `<div class="export-date">${escapeHtml(card.date)}</div>` : '',
    tagsHtml,
  ].join('')

  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="${isDark ? 'dark' : 'light'}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title || tr('未命名笔记'))}</title>
<style>
${highlightCss}
${markdownCss}
html, body { margin: 0; padding: 0; background: ${pageBg}; }
body {
  color: ${pageColor};
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 15px;
  line-height: 1.7;
}
.export-root { max-width: 760px; margin: 0 auto; padding: 40px 32px 56px; box-sizing: border-box; }
.export-title { font-size: 26px; font-weight: 700; color: ${titleColor}; margin: 0 0 8px; word-break: break-word; }
.export-tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 20px; }
.export-tag { font-size: 12px; color: ${tagColor}; }
.export-body img { max-width: 100%; height: auto; }
.export-attachment-card {
  display: inline-flex; align-items: center; gap: 10px; max-width: 100%; box-sizing: border-box;
  margin: 6px 0; padding: 9px 12px; border: 1px solid ${isDark ? '#3a3a40' : '#e6e6e8'};
  border-radius: 10px; background: ${isDark ? '#172033' : '#fafafa'}; break-inside: avoid;
  color: inherit; text-decoration: none;
}
.export-attachment-icon {
  flex: 0 0 auto; min-width: 34px; height: 32px; padding: 0 5px; box-sizing: border-box;
  border-radius: 6px; background: #2563eb; color: #fff; display: inline-flex;
  align-items: center; justify-content: center; font-size: 9px; font-weight: 700; letter-spacing: .35px;
}
.export-attachment-content { min-width: 0; display: inline-flex; flex-direction: column; line-height: 1.3; }
.export-attachment-name { overflow-wrap: anywhere; font-size: 13px; color: ${pageColor}; }
.export-attachment-hint { margin-top: 2px; font-size: 10px; color: ${isDark ? '#9d9da5' : '#6e6e76'}; }
.markdown-preview, .export-body { color: ${pageColor}; }
.export-body h1, .export-body h2, .export-body h3, .export-body h4 { color: ${titleColor}; line-height: 1.4; margin: 1.2em 0 .5em; }
.export-body h1 { font-size: 22px; }
.export-body h2 { font-size: 19px; }
.export-body h3 { font-size: 17px; }
.export-body h4 { font-size: 15px; }
.export-body p { margin: .6em 0; }
.export-body ul, .export-body ol { margin: .6em 0; padding-left: 1.6em; }
.export-body .contains-task-list { padding-left: 0; }
.export-body .task-list-item { list-style: none; }
.export-body input[type="checkbox"] {
  appearance: none; width: 16px; height: 16px; margin: 0 8px 0 0; box-sizing: border-box; vertical-align: -2px;
  border: 1.5px solid ${isDark ? '#7b7b84' : '#a3a3ad'}; border-radius: 5px;
}
.export-body input[type="checkbox"]:checked {
  border-color: ${tagColor};
  background: ${tagColor} url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='${isDark ? '%23161618' : 'white'}' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 8.4l3 3 6-6.6'/%3E%3C/svg%3E") center / 13px no-repeat;
}
.export-body blockquote { margin: .9em 0; padding: 2px 0 2px 14px; border-left: 3px solid ${tagColor}; color: ${isDark ? '#b4b4bc' : '#5b5b64'}; }
.export-body table { border-collapse: collapse; width: 100%; margin: .9em 0; font-size: 14px; }
.export-body th, .export-body td { border: 1px solid ${isDark ? '#3a3a40' : '#e2e2e6'}; padding: 7px 11px; text-align: left; overflow-wrap: anywhere; }
.export-body th { background: ${isDark ? '#232327' : '#f5f5f7'}; font-weight: 600; }
.export-body code { font-family: "SF Mono", Menlo, Consolas, monospace; font-size: .9em; padding: 2px 5px; border-radius: 5px; background: ${isDark ? '#26262b' : '#f1f1f4'}; }
.export-body pre { margin: .9em 0; padding: 12px 14px; border-radius: 10px; background: ${isDark ? '#1f1f23' : '#f6f6f8'}; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
.export-body .hljs { background: none; }
.export-body blockquote > :first-child { margin-top: 0; }
.export-body blockquote > :last-child { margin-bottom: 0; }
.export-body pre code { padding: 0; background: none; font-size: 13px; }
.export-body hr { border: 0; border-top: 1px solid ${isDark ? '#3a3a40' : '#e2e2e6'}; margin: 1.4em 0; }
.export-body > :last-child { margin-bottom: 0; }
${cardCss}</style>
</head>
<body>
<div class="export-root">
  ${headingHtml}
  <div class="export-body markdown-preview">${inlinedBody}</div>
</div>
</body>
</html>`
}

/**
 * 导出笔记到本地文件
 * @param {'md'|'html'|'pdf'|'png'|'bundle'} format
 * @param {{ title?: string, content?: string, tags?: string, theme?: 'light'|'dark' }} note
 */
export const exportNoteAs = async (
  format: 'md' | 'html' | 'pdf' | 'png' | 'bundle',
  note: { title?: string; content?: string; tags?: string; theme?: 'light' | 'dark' } = {}
) => {
  if (!window.electronAPI?.notes?.exportDocument) {
    throw new Error(tr('导出功能不可用'))
  }
  const payload: { format: typeof format; title: string; markdown?: string; html?: string; attachments?: unknown[] } = { format, title: note.title || tr('未命名笔记') }
  if (format === 'md') {
    payload.markdown = note.content || ''
  } else {
    const attachmentManifest = []
    payload.html = await buildExportHtml(note, {
      linkAttachments: format === 'bundle',
      attachmentManifest,
    })
    if (format === 'bundle') {
      payload.markdown = note.content || ''
      payload.attachments = attachmentManifest
    }
  }
  return window.electronAPI.notes.exportDocument(payload)
}

export default exportNoteAs
