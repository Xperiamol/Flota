import { tr } from '../../utils/tr.ts'
import { useTheme } from '@mui/material/styles'
import { createRoot } from 'react-dom/client'
import { memo, useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Box, Typography } from '@mui/material'
import { getImageResolver } from '../../utils/ImageProtocolResolver'
import { notifyError } from '../../utils/notify'
import { createMarkdownRenderer, prepareMarkdownForDisplay } from '../../markdown/index.ts'
import { sanitizeMarkdownHtml } from '../../markdown/sanitizeHtml.ts'
import AudioPlayerWidget from './RecordingPlayer'
import { useError } from '../common/ErrorProvider'
import ImagePreviewModal, { canvasToPngBlob } from '../common/ImagePreviewModal'
import { useStore } from '../../store/useStore'
import { useLinkGraph } from '../../store/useLinkGraph'
import '../../markdown/markdown.css'
import 'highlight.js/styles/github.css'
import useFloatingTableScrollbar from '../../hooks/useFloatingTableScrollbar'
import { getLocalPathFromFileUrl } from '../../utils/fileUrl'
import { openNoteLink } from '../../utils/linkUtils'
import { editorScrollbarSx } from '../../styles/commonStyles'
import { previewTaskListSx } from '../../styles/taskListSx'
import useTodoReferences, { findTodoByReference, refreshTodoReferences, todoReferenceStore } from '../../hooks/useTodoReferences'
import { getTodoCompletionState } from '../../utils/todoDisplayUtils'
import { setLinkedTodo } from '../../utils/linkedToggle'
import {
  cacheHighlight,
  deferPreviewMath,
  fillPreviewMath,
  isReplacedContent,
  lazyPreviewImages,
  patchPreviewBlocks,
  previewRenderDelay,
  transferPreviewBlock,
} from '../../utils/previewRender.ts'

const AUDIO_EXTS = new Set(['.m4a', '.mp3', '.ogg', '.wav', '.aac', '.opus', '.flac', '.webm'])
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif', '.ico'])

// 样式表放在组件外：打字时不重新构造
const PREVIEW_SX = {
  height: '100%',
  overflow: 'auto',
  overflowX: 'hidden',
  p: 2,
  minHeight: 0,
  maxWidth: '100%',
  width: '100%',
  boxSizing: 'border-box',
  wordBreak: 'break-word',
  userSelect: 'text',
  WebkitUserSelect: 'text',
  MozUserSelect: 'text',
  msUserSelect: 'text',
  fontFamily: '"OPPOSans R", "OPPOSans", system-ui, -apple-system, sans-serif',
  ...editorScrollbarSx,
  '& h1, & h2, & h3, & h4, & h5, & h6': {
    marginTop: 2,
    marginBottom: 1,
    fontWeight: 600
  },
  '& h1': {
    fontSize: '2rem',
    borderBottom: '2px solid',
    borderColor: 'divider',
    paddingBottom: 1
  },
  '& h2': {
    fontSize: '1.5rem',
    borderBottom: '1px solid',
    borderColor: 'divider',
    paddingBottom: 0.5
  },
  '& h3': {
    fontSize: '1.25rem'
  },
  '& p': {
    marginBottom: 1,
    lineHeight: 1.6
  },
  '& a': {
    color: (theme) => (theme.palette.mode === 'dark' ? theme.palette.primary.light : theme.palette.primary.main),
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
    textDecorationThickness: 'from-font',
    wordBreak: 'break-all',
  },
  '& a:visited': {
    color: (theme) => (theme.palette.mode === 'dark' ? theme.palette.primary.light : theme.palette.primary.main),
  },
  '& a:hover': {
    textDecorationThickness: '2px',
  },
  '& a[href^="file://"], & a[href^="app://attachments/"], & a[href^="attachments/"]': {
    display: 'inline-flex',
    alignItems: 'center',
    maxWidth: '100%',
    px: 1,
    py: 0.4,
    borderRadius: 1,
    bgcolor: 'action.hover',
    color: 'text.primary',
    textDecoration: 'none',
    verticalAlign: 'middle',
    '&::before': {
      content: '"📎"',
      mr: 0.5,
      fontSize: '0.9em'
    },
    '&:hover': {
      bgcolor: 'action.selected',
      textDecoration: 'none'
    }
  },
  '& ul, & ol': {
    paddingLeft: 2,
    marginBottom: 1
  },
  '& li': {
    marginBottom: 0.5
  },
  // 任务列表（勾选框外观与全应用一致）
  '&': previewTaskListSx,
  '& blockquote': {
    borderLeft: '4px solid',
    borderColor: 'primary.main',
    paddingLeft: 2,
    marginLeft: 0,
    marginRight: 0,
    marginBottom: 1,
    backgroundColor: 'action.hover'
  },
  '& code': {
    backgroundColor: 'action.hover',
    padding: '2px 4px',
    borderRadius: 1,
    fontSize: '0.875rem',
    fontFamily: 'monospace'
  },
  '& pre': {
    backgroundColor: 'action.hover',
    padding: 2,
    borderRadius: 1,
    overflow: 'auto',
    marginBottom: 1,
    maxWidth: '100%',
    width: '100%',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    boxSizing: 'border-box',
    '& code': {
      backgroundColor: 'transparent',
      padding: 0,
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-all',
      overflowWrap: 'break-word',
      display: 'block',
      maxWidth: '100%'
    }
  },
  '& table': {
    width: '100%',
    borderCollapse: 'collapse',
    marginBottom: 1,
    tableLayout: 'auto',
    overflowX: 'auto',
    display: 'block',
    whiteSpace: 'nowrap'
  },
  '& th, & td': {
    border: '1px solid',
    borderColor: 'divider',
    padding: 1,
    textAlign: 'left'
  },
  '& th': {
    backgroundColor: 'action.hover',
    fontWeight: 600
  },
  '& img': {
    maxWidth: '100%',
    maxHeight: '400px',
    width: 'auto',
    height: 'auto',
    borderRadius: 1,
    cursor: 'zoom-in',
    objectFit: 'contain',
    display: 'block',
    margin: '8px auto',
    transition: 'opacity 180ms cubic-bezier(0.32, 0.72, 0, 1)',
    '&:hover': {
      opacity: 0.9
    }
  },
  '& hr': {
    border: 'none',
    borderTop: '1px solid',
    borderColor: 'divider',
    margin: '2rem 0'
  },
}

interface MarkdownPreviewProps {
  content?: string
  sx?: Record<string, any>
  onWikiLinkClick?: (...args: any[]) => any
  onTagClick?: (...args: any[]) => any
  baseFileUrl?: string
  showAudioTranscription?: boolean
  onContainerChange?: (node: any) => void
}

const MarkdownPreview = ({
  content,
  sx,
  onWikiLinkClick,
  onTagClick,
  baseFileUrl,
  showAudioTranscription = true,
  onContainerChange
}: MarkdownPreviewProps) => {
  const { showSuccess, showError } = useError()
  const [renderedHTML, setRenderedHTML] = useState('')
  const previewTheme = useTheme()
  // 预览容器用 state 记录：内容从空变非空时容器才出现，依赖它的监听要跟着挂上
  const [previewNode, setPreviewNode] = useState(null)
  const tableRootRef = useMemo(() => ({ current: previewNode }), [previewNode])
  useFloatingTableScrollbar(tableRootRef, { selector: 'table' })
  useEffect(() => { onContainerChange?.(previewNode) }, [previewNode, onContainerChange])
  // 回调放进 ref：调用方每次传新函数也不会重建渲染器、重新解析全文
  const handlersRef = useRef<{ onWikiLinkClick?: (...args: any[]) => any; onTagClick?: (...args: any[]) => any }>({})
  handlersRef.current = { onWikiLinkClick, onTagClick }
  const hasWikiHandler = Boolean(onWikiLinkClick)
  const hasTagHandler = Boolean(onTagClick)
  const [previewImage, setPreviewImage] = useState(null)
  // 用一份按 lowercase title 索引的 set 来判断 wiki target 是否存在
  const titleById = useLinkGraph((state) => state.titleById)
  const noteTitleSet = useMemo(() => {
    const set = new Set()
    titleById.forEach((title) => {
      if (title) set.add(String(title).toLowerCase())
    })
    return set
  }, [titleById])

  // 创建 Markdown 渲染器实例（使用 useMemo 避免重复创建）
  const md = useMemo(() => {
    const renderer = createMarkdownRenderer({
      html: true,
      baseFileUrl,
      // 插件只用回调的有无来决定是否打标记，点击由下面的事件委托处理
      onWikiLinkClick: hasWikiHandler ? () => {} : undefined,
      onTagClick: hasTagHandler ? () => {} : undefined,
      pluginOptions: {
        highlight: {
          className: 'markdown-highlight'
        },
        colorText: {
          className: 'markdown-color-text'
        },
        callout: {
          className: 'markdown-callout'
        },
        wikiLink: {
          className: 'markdown-wiki-link',
          baseUrl: '#note/',
          // 目标不存在时返回带 __not_found__ 的 url，让 wikiLinkPlugin 给出 not-found CSS class
          resolveLink: (target) => {
            const exists = target && noteTitleSet.has(target.toLowerCase())
            const encoded = encodeURIComponent(target || '')
            return exists ? `#note/${encoded}` : `#note/${encoded}?__not_found__=1`
          }
        },
        tag: {
          className: 'markdown-tag'
        },
        customContainer: {
          className: 'markdown-container'
        }
      }
    })
    renderer.options.highlight = cacheHighlight(renderer.options.highlight)
    return deferPreviewMath(renderer)
  }, [hasWikiHandler, hasTagHandler, noteTitleSet, baseFileUrl])

  // 渲染 Markdown 内容
  // 性能：见 previewRenderDelay。慢文档防抖，但连续输入时预览最多落后半秒左右。
  const renderStateRef = useRef({ rendered: false, source: '', pendingSince: 0, cost: 0 })
  useEffect(() => {
    const state = renderStateRef.current
    if (!content) {
      state.rendered = false
      state.pendingSince = 0
      setRenderedHTML('')
      return undefined
    }

    const doRender = () => {
      const started = performance.now()
      state.rendered = true
      state.source = content
      state.pendingSince = 0
      try {
        const html = sanitizeMarkdownHtml(md.render(prepareMarkdownForDisplay(content)))
        // 将需要异步解析的相对路径 src 暂存到 data-original-src，避免浏览器先发起一次失败请求
        const safeHtml = html.replace(/<img\b([^>]*?)\ssrc=(["'])([^"']*)\2/gi, (match, attrs, quote, src) => {
          if (!src) return match
          if (
            src.startsWith('data:') ||
            src.startsWith('http://') ||
            src.startsWith('https://') ||
            src.startsWith('file://') ||
            src.startsWith('app://')
          ) {
            return match
          }
          return `<img${attrs} data-original-src=${quote}${src}${quote}`
        })
        setRenderedHTML(safeHtml)
      } catch (error) {
        console.error('Markdown 渲染失败:', error)
        setRenderedHTML(tr('<div class="markdown-render-error">渲染失败</div>'))
      }
      state.cost = performance.now() - started
    }

    // 第一次直接渲染，不出现空白帧
    if (!state.rendered) {
      doRender()
      return undefined
    }
    const now = performance.now()
    state.pendingSince ||= now
    const timer = setTimeout(doRender, previewRenderDelay({
      length: content.length,
      lastCost: state.cost,
      waited: now - state.pendingSince,
      replaced: isReplacedContent(state.source, content)
    }))
    return () => clearTimeout(timer)
  }, [content, md])

  // 只把变化的段落换进 DOM
  useLayoutEffect(() => {
    if (!previewNode) return
    const started = performance.now()
    const { inserted, removed } = patchPreviewBlocks(previewNode, renderedHTML, lazyPreviewImages)
    inserted.forEach(fillPreviewMath)
    if (!inserted.length && !removed) return
    // 保留下来的普通勾选框回到源码里的状态（关联任务由下面的实时状态管理）
    previewNode.querySelectorAll('.task-list-item:not([data-todo-ref]) > .task-list-checkbox input').forEach((input) => {
      input.checked = input.hasAttribute('checked')
    })
    renderStateRef.current.cost += performance.now() - started
  }, [previewNode, renderedHTML])

  // 处理 wiki 嵌入 ![[Foo]] / ![[Foo#章节]]：把占位卡片填充为目标笔记内容
  useEffect(() => {
    const previewElement = previewNode
    if (!previewElement || !renderedHTML) return undefined
    const embeds = previewElement.querySelectorAll('.markdown-wiki-link-embed[data-embed-target]')
    if (embeds.length === 0) return undefined

    const escapeHtml = (s) => String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')

    // 在 markdown 中按 ATX 标题截取指定 section 段（到下一个同级或更高级标题前止）
    const sliceSection = (md, section) => {
      if (!md || !section) return md
      const lines = md.split('\n')
      const want = section.trim().toLowerCase()
      let startIdx = -1
      let startLevel = 0
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^(#{1,6})\s+(.+?)\s*$/)
        if (!m) continue
        const title = m[2].toLowerCase()
        if (title === want || title.includes(want)) {
          startIdx = i
          startLevel = m[1].length
          break
        }
      }
      if (startIdx === -1) return ''
      let endIdx = lines.length
      for (let i = startIdx + 1; i < lines.length; i++) {
        const m = lines[i].match(/^(#{1,6})\s+/)
        if (m && m[1].length <= startLevel) { endIdx = i; break }
      }
      return lines.slice(startIdx, endIdx).join('\n')
    }

    // 只在渲染嵌入时按需读取笔记列表，避免订阅整个 notes 导致每次编辑都重渲染预览
    const allNotes = useStore.getState().notes || []

    embeds.forEach((host) => {
      try {
        const target = host.getAttribute('data-embed-target') || ''
        const section = host.getAttribute('data-embed-section') || ''
        if (!target) return
        const note = allNotes.find((n) => n.title && n.title.toLowerCase() === target.toLowerCase())
        // 段落节点会保留下来复用：目标笔记没变就不重画，变了（同步、独立窗口里改过）就换成新内容
        const version = note ? `${note.id}:${note.updated_at}` : 'missing'
        if (host.getAttribute('data-embed-rendered') === version) return
        host.setAttribute('data-embed-rendered', version)
        if (!note) {
          host.innerHTML = tr('<div class="markdown-wiki-link-embed-placeholder markdown-wiki-link-not-found">\n            <span class="markdown-wiki-link-embed-icon">📄</span>\n            <span class="markdown-wiki-link-embed-title">{0}{1}（未找到）</span>\n          </div>', escapeHtml(target), section ? ` &gt; ${escapeHtml(section)}` : '')
          return
        }
        if (note.note_type === 'whiteboard') {
          host.innerHTML = tr('<div class="markdown-wiki-link-embed-placeholder">\n            <span class="markdown-wiki-link-embed-icon">🗒</span>\n            <span class="markdown-wiki-link-embed-title">{0}（白板，暂不支持嵌入）</span>\n          </div>', escapeHtml(target))
          return
        }
        let mdSrc = String(note.content || '')
        if (section) {
          const sliced = sliceSection(mdSrc, section)
          if (!sliced) {
            host.innerHTML = tr('<div class="markdown-wiki-link-embed-placeholder markdown-wiki-link-not-found">\n              <span class="markdown-wiki-link-embed-icon">📄</span>\n              <span class="markdown-wiki-link-embed-title">{0} &gt; {1}（章节未找到）</span>\n            </div>', escapeHtml(target), escapeHtml(section))
            return
          }
          mdSrc = sliced
        }
        // 防递归：把嵌入语法 ![[...]] 降级成纯文本提示，不再二次嵌套渲染
        const safeMd = mdSrc.replace(/!\[\[([^\]\n]+?)\]\]/g, '[[$1]]')
        const rendered = sanitizeMarkdownHtml(md.render(prepareMarkdownForDisplay(safeMd)))
        // 标题 chip + 渲染内容
        host.innerHTML = `
          <div class="markdown-wiki-link-embed-header">
            <span class="markdown-wiki-link-embed-icon">📄</span>
            <a class="markdown-wiki-link markdown-wiki-link-embed-title"
               data-wiki-target="${escapeHtml(target)}"
               ${section ? `data-wiki-section="${escapeHtml(section)}"` : ''}
               href="#note/${encodeURIComponent(target)}${section ? `#${encodeURIComponent(section)}` : ''}">${escapeHtml(target)}${section ? ` &gt; ${escapeHtml(section)}` : ''}</a>
          </div>
          <div class="markdown-wiki-link-embed-body">${rendered}</div>
        `
        lazyPreviewImages(host)
        fillPreviewMath(host)
      } catch (err) {
        console.warn('[MarkdownPreview] wiki embed 渲染失败:', err)
      }
    })

    return undefined
  }, [previewNode, renderedHTML, md])

  // 处理点击事件（Wiki 链接、标签和外部链接）
  useEffect(() => {
    const handleClick = (e) => {
      const target = e.target

      const { onWikiLinkClick, onTagClick } = handlersRef.current

      // 处理 Wiki 链接点击
      if (target.classList.contains('markdown-wiki-link')) {
        e.preventDefault()
        const wikiTarget = target.getAttribute('data-wiki-target')
        const wikiSection = target.getAttribute('data-wiki-section')

        if (onWikiLinkClick && wikiTarget) {
          onWikiLinkClick(wikiTarget, wikiSection)
        }
        return
      }

      // 处理标签点击
      if (target.classList.contains('markdown-tag')) {
        e.preventDefault()
        const tag = target.getAttribute('data-tag')

        if (onTagClick && tag) {
          onTagClick(tag)
        }
        return
      }

      const link = target.closest?.('a[href]')
      if (link) {
        const rawHref = link.getAttribute('href') || ''
        const absHref = link.href || ''
        if (/^app:\/\/(?:note|whiteboard|todo|todo-list)\//i.test(rawHref)) {
          e.preventDefault()
          openNoteLink(rawHref).then(found => { if (!found) notifyError(tr('引用内容已删除或尚未同步')) }).catch(error => notifyError(error.message))
          return
        }
        // 优先按原始 href 识别应用内附件（attachments/ / audio/ / images/）
        const cleaned = rawHref.replace(/^app:\/\//, '')
        if (/^(?:attachments|audio|images)\//i.test(cleaned)) {
          e.preventDefault()
          window.electronAPI?.attachments?.open?.(cleaned).then((r) => {
            if (r && r.success === false) {
              notifyError(tr('打开失败：{0}', r.error || tr('未知原因')))
            }
          }).catch(() => {})
          return
        }
        if (absHref.startsWith('file://')) {
          e.preventDefault()
          window.electronAPI?.system?.openPath?.(getLocalPathFromFileUrl(absHref)).then(result => {
            if (result?.success === false) notifyError(tr('打开失败：{0}', result.error || tr('未知原因')))
          }).catch(error => notifyError(tr('打开失败：{0}', error.message || error)))
          return
        }
        if (absHref.startsWith('app://')) {
          // 兜底（理论上已被上面的 cleaned 分支处理）
          e.preventDefault()
          window.electronAPI?.attachments?.open?.(absHref).catch(() => {})
          return
        }
        // 处理外部链接 - 用外部浏览器打开
        if (absHref.startsWith('http://') || absHref.startsWith('https://')) {
          e.preventDefault()
          window.electronAPI?.system?.openExternal?.(absHref)
        }
        return
      }
    }

    const previewElement = previewNode
    if (previewElement) {
      previewElement.addEventListener('click', handleClick)
      return () => {
        previewElement.removeEventListener('click', handleClick)
      }
    }
  }, [previewNode])

  // 录音播放器：节点还在预览里就一直保留（打字时播放不中断）
  const playersRef = useRef(new Map())
  const playerPropsRef = useRef<{ previewTheme?: any; showAudioTranscription?: boolean }>({})
  playerPropsRef.current = { previewTheme, showAudioTranscription }
  useEffect(() => {
    const players = playersRef.current
    return () => {
      for (const [wrapper, { player, img }] of players) {
        transferPreviewBlock(wrapper, img)
        wrapper.replaceWith(img)
        queueMicrotask(() => player.unmount())
      }
      players.clear()
    }
  }, [previewNode])
  useEffect(() => {
    for (const { player, props } of playersRef.current.values()) {
      player.render(<AudioPlayerWidget {...props} previewTheme={previewTheme} showAudioTranscription={showAudioTranscription} />)
    }
  }, [previewTheme, showAudioTranscription])

  // 处理图片加载
  useEffect(() => {
    const previewElement = previewNode
    if (!previewElement) return

    const players = playersRef.current
    for (const [wrapper, { player }] of players) {
      if (previewElement.contains(wrapper)) continue
      players.delete(wrapper)
      queueMicrotask(() => player.unmount())
    }
    if (!renderedHTML) return

    const resolver = getImageResolver()
    const replaceImage = (img, node) => {
      if (!img.parentNode) return
      transferPreviewBlock(img, node)
      img.parentNode.replaceChild(node, img)
    }

    previewElement.querySelectorAll('img:not([data-preview-done])').forEach(async (img) => {
      // 优先使用暂存的原始 src（相对路径已被前置处理移到 data-original-src 以避免浏览器预先请求失败）
      const originalSrc = img.getAttribute('data-original-src') || img.getAttribute('src')
      if (!originalSrc) return

      const srcLower = originalSrc.toLowerCase()
      const extMatch = srcLower.match(/\.([a-z0-9]+)(?:\?|$)/)
      const ext = extMatch ? '.' + extMatch[1] : ''

      // ── 附件文件（attachments/xxx.pdf 等非图片非音频）：替换为附件卡片 ──
      const isInAttachments = /^(?:attachments|app:\/\/attachments)\//.test(originalSrc)
      if (isInAttachments && !AUDIO_EXTS.has(ext) && !IMAGE_EXTS.has(ext)) {
        const filename = (img.getAttribute('alt') || '').trim()
          || (originalSrc.split('/').pop() || tr('附件')).replace(/^[a-f0-9]{40}\.?/, '')
        const extLabel = (ext.replace('.', '').toUpperCase() || tr('文件')).slice(0, 4)
        const card = document.createElement('span')
        card.style.cssText = 'display:inline-flex;align-items:center;gap:8px;margin:6px 0;padding:8px 12px;border-radius:10px;background:var(--md-audio-bg,rgba(0,0,0,.04));cursor:pointer;max-width:100%;overflow:hidden;'
        card.title = tr('打开 {0}', filename)
        const icon = document.createElement('span')
        icon.style.cssText = 'flex-shrink:0;width:32px;height:32px;border-radius:6px;background:var(--flota-primary,#1976d2);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;letter-spacing:.5px;'
        icon.textContent = extLabel
        const name = document.createElement('span')
        name.style.cssText = 'font-size:13px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
        name.textContent = filename
        card.appendChild(icon)
        card.appendChild(name)
        card.onclick = async (e) => {
          e.preventDefault(); e.stopPropagation()
          try {
            const result = await window.electronAPI?.attachments?.open?.(originalSrc)
            if (result && result.success === false) {
              notifyError(tr('打开附件失败：{0}', result.error || tr('未知原因')))
            }
          } catch (err) {
            notifyError(tr('打开附件失败：{0}', err?.message || err))
          }
        }
        replaceImage(img, card)
        return
      }

      // ── 音频文件：替换为 <audio> 播放器 ──
      // markdown-it 已将 "audio/xxx" 转为 "app://audio/xxx"，需同时检查两种前缀
      if (AUDIO_EXTS.has(ext) || originalSrc.startsWith('audio/') || originalSrc.startsWith('app://audio/')) {
        // 构造 app:// URL：audio/file.m4a → app://audio/file.m4a
        let appSrc = originalSrc
        if (!originalSrc.startsWith('app://') && !originalSrc.startsWith('http')) {
          appSrc = `app://${originalSrc.replace(/^\/+/, '')}`
        }
        const wrapper = document.createElement('div')
        const player = createRoot(wrapper)
        const props = { src: appSrc, originalSrc }
        players.set(wrapper, { player, img, props })
        player.render(<AudioPlayerWidget {...props} {...playerPropsRef.current} />)
        replaceImage(img, wrapper)
        return
      }

      // 跳过已经是 data:、file:// 或 http(s) 的图片
      if (originalSrc.startsWith('data:') || originalSrc.startsWith('file://') || originalSrc.startsWith('http://') || originalSrc.startsWith('https://')) return

      // 先打标记：解析是异步的，期间的下一次更新不要重复处理同一张图
      img.setAttribute('data-preview-done', '')
      try {
        const resolvedSrc = await resolver.resolve(originalSrc)
        if (!resolvedSrc) throw new Error(tr('图片解析失败'))
        img.src = resolvedSrc
      } catch (error) {
        console.error('[MarkdownPreview] 加载图片失败:', originalSrc, error)
        // 失败的图片下次更新时再试一次（可能刚同步下来）
        img.removeAttribute('data-preview-done')
        img.style.border = '1px solid #f44336'
        img.style.padding = '4px'
        img.alt = tr('❌ 图片加载失败')
        // 隐藏破损的图片，只显示错误消息
        img.style.display = 'inline-block'
        img.style.width = 'auto'
        img.style.height = 'auto'
      }
    })
  }, [previewNode, renderedHTML])

  // 处理图片右键复制
  useEffect(() => {
    const handleImageContextMenu = async (e) => {
      const target = e.target
      if (target.tagName === 'IMG' && target.src) {
        e.preventDefault()
        e.stopPropagation()

        try {
          // 如果是 data: URL，直接使用
          if (target.src.startsWith('data:')) {
            await navigator.clipboard.write([
              new ClipboardItem({
                'image/png': fetch(target.src).then(r => r.blob())
              })
            ])
            showSuccess(tr('图片已复制到剪贴板'))
            return
          }

          // 如果是 blob: 或其他协议，需要先转换
          const response = await fetch(target.src)
          const blob = await response.blob()
          await navigator.clipboard.write([
            new ClipboardItem({
              [blob.type]: blob
            })
          ])
          showSuccess(tr('图片已复制到剪贴板'))
        } catch (error) {
          console.error('复制图片失败:', error)
          // 尝试使用旧的方法（创建临时 canvas）
          try {
            const img = new Image()
            img.crossOrigin = 'anonymous'
            img.src = target.src
            await new Promise((resolve, reject) => {
              img.onload = resolve
              img.onerror = reject
            })
            
            const canvas = document.createElement('canvas')
            canvas.width = img.naturalWidth
            canvas.height = img.naturalHeight
            const ctx = canvas.getContext('2d')
            ctx.drawImage(img, 0, 0)
            const blob = await canvasToPngBlob(canvas)
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
            showSuccess(tr('图片已复制到剪贴板'))
          } catch (fallbackError) {
            console.error('备用复制方法也失败:', fallbackError)
            showError(fallbackError, tr('复制图片失败'))
          }
        }
      }
    }

    const previewElement = previewNode
    if (previewElement) {
      previewElement.addEventListener('contextmenu', handleImageContextMenu)
      return () => {
        previewElement.removeEventListener('contextmenu', handleImageContextMenu)
      }
    }
  }, [previewNode, showSuccess, showError])

  // 关联任务：勾选状态按待办的实时状态显示，点勾写回待办
  const hasLinkedTasks = useMemo(() => /\]\(<?app:\/\/todo\//.test(content || ''), [content])
  const { todos: referencedTodos } = useTodoReferences({ enabled: hasLinkedTasks })
  useEffect(() => {
    const root = previewNode
    if (!root || !hasLinkedTasks) return
    root.querySelectorAll('.task-list-item[data-todo-ref]').forEach((item) => {
      const todo = findTodoByReference(referencedTodos, item.getAttribute('data-todo-ref'))
      const input = item.querySelector(':scope > .task-list-checkbox input')
      if (!todo || !input) return
      const { completed, disabled } = getTodoCompletionState(todo)
      input.checked = completed
      input.disabled = disabled
      item.setAttribute('data-checked', String(completed))
    })
  }, [previewNode, renderedHTML, referencedTodos, hasLinkedTasks])
  useEffect(() => {
    const root = previewNode
    if (!root || !hasLinkedTasks) return undefined
    const onChange = async (event) => {
      const input = event.target as HTMLInputElement
      const item = input.closest?.('.task-list-item[data-todo-ref]')
      if (!item || !input.matches('.task-list-checkbox input')) return
      const todo = findTodoByReference(referencedTodos, item.getAttribute('data-todo-ref'))
      if (!todo) { input.checked = !input.checked; return }
      try {
        const updated = await setLinkedTodo(todo.id, input.checked)
        if (!updated) return
        const { completed, disabled } = getTodoCompletionState(updated)
        input.checked = completed
        input.disabled = disabled
        item.setAttribute('data-checked', String(completed))
        await refreshTodoReferences()
      } catch (error) {
        await refreshTodoReferences()
        const current = findTodoByReference(todoReferenceStore.getState().todos, item.getAttribute('data-todo-ref'))
        input.checked = getTodoCompletionState(current || todo).completed
        notifyError(error?.message || tr('操作失败'))
      }
    }
    root.addEventListener('change', onChange)
    return () => root.removeEventListener('change', onChange)
  }, [previewNode, referencedTodos, hasLinkedTasks])

  // 处理图片双击预览
  useEffect(() => {
    const handleImageDoubleClick = (e) => {
      const target = e.target
      if (target.tagName === 'IMG' && target.src) {
        e.preventDefault()
        e.stopPropagation()
        setPreviewImage(target.src)
      }
    }

    const previewElement = previewNode
    if (previewElement) {
      previewElement.addEventListener('dblclick', handleImageDoubleClick)
      return () => {
        previewElement.removeEventListener('dblclick', handleImageDoubleClick)
      }
    }
  }, [previewNode])

  // 容器的子节点由上面的增量更新维护，React 只在样式变化时重画外壳
  const container = useMemo(() => (
    <Box
      ref={setPreviewNode}
      className="markdown-preview-content"
      data-flota-scroll-source="true"
      sx={{ ...PREVIEW_SX, ...sx }}
    />
  ), [sx])

  if (!content || content.trim() === '') {
    return (
      <Box
        sx={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'text.secondary',
          ...sx
        }}
      >
        <Typography variant="body2">{tr('开始输入内容以查看Markdown预览')}</Typography>
      </Box>
    )
  }

  return (
    <>
      {container}
      <ImagePreviewModal src={previewImage} onClose={() => setPreviewImage(null)} />
    </>
  )
}

export default memo(MarkdownPreview)
