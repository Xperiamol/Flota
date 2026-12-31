import { useEffect, useMemo, useRef } from 'react'
import 'katex/dist/katex.min.css'
import { renderMarkdown } from '../../../src/markdown/index.ts'
import { sanitizeMarkdownHtml } from '../../../src/markdown/sanitizeHtml.ts'
import { toggleTask } from './tasks.js'

const FILE = /^(?:app:\/\/\/?)?((?:images|audio|attachments)\/.+)$/i
const fileUrl = (url) => {
  const match = FILE.exec(url || '')
  if (!match) return null
  let path = match[1]
  try { path = decodeURIComponent(path) } catch { /* 文件名里本来就有百分号 */ }
  return `/files/${path.split('/').map(encodeURIComponent).join('/')}`
}

function prepare(markdown) {
  const template = document.createElement('template')
  template.innerHTML = sanitizeMarkdownHtml(renderMarkdown(markdown))
  for (const image of template.content.querySelectorAll('img')) {
    const url = fileUrl(image.getAttribute('src'))
    if (url) image.setAttribute('src', url)
    image.setAttribute('loading', 'lazy')
  }
  for (const link of template.content.querySelectorAll('a[href]')) {
    const url = fileUrl(link.getAttribute('href'))
    if (url?.startsWith('/files/audio/')) {
      const audio = document.createElement('audio')
      audio.controls = true
      audio.preload = 'none'
      audio.src = url
      link.replaceWith(audio)
    } else if (url) link.setAttribute('href', url)
    else if (/^https?:/i.test(link.getAttribute('href'))) link.setAttribute('target', '_blank')
  }
  for (const table of template.content.querySelectorAll('table')) {
    const scroll = document.createElement('div')
    scroll.className = 'table-scroll'
    table.replaceWith(scroll)
    scroll.append(table)
  }
  return template.innerHTML
}

export default function Content({ markdown, onChange, onOpenNote, onOpenTitle, onTag }) {
  const root = useRef(null)
  const html = useMemo(() => prepare(markdown), [markdown])
  const boxes = () => [...root.current.querySelectorAll('.task-list-checkbox input')]
  useEffect(() => { if (!onChange) boxes().forEach((box) => { box.disabled = true }) })

  const click = (event) => {
    const box = event.target.closest('.task-list-checkbox input')
    if (box) {
      event.preventDefault()
      const all = boxes()
      const next = onChange && toggleTask(markdown, all.indexOf(box), all.length)
      if (next) onChange(next)
      return
    }
    const wiki = event.target.closest('[data-wiki-target]')
    if (wiki) { event.preventDefault(); onOpenTitle(wiki.dataset.wikiTarget); return }
    const tag = event.target.closest('[data-tag]')
    if (tag) { event.preventDefault(); onTag(tag.dataset.tag); return }
    const link = event.target.closest('a[href]')
    const note = /^app:\/\/note\/([^?#]+)/.exec(link?.getAttribute('href') || '')
    if (note) { event.preventDefault(); onOpenNote(decodeURIComponent(note[1])) } else if (/^(?:app|file):/.test(link?.getAttribute('href') || '')) event.preventDefault()
  }
  return <div ref={root} className="content" onClick={click} dangerouslySetInnerHTML={{ __html: html }} />
}
