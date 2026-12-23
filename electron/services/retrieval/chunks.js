const { createHash } = require('node:crypto')
const { normalize } = require('./lexical')

const RULE_VERSION = 1
const TARGET = 350
const MAX = 600
const OVERLAP = 60
const FENCE = /^ {0,3}(~{3,}|`{3,})(.*)$/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/
const LIST = /^[ \t]*(?:[-+*]|\d+[.)])[ \t]+/
const QUOTE = /^ {0,3}>[ \t]?/
const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/
const EMPTY = /^[ \t]*$/
const SENTENCE_END = /[。！？.!?；;]/u
const AUDIO = /^(?:app:\/\/)?audio\/([A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(?:mp3|m4a|wav|aac|ogg|opus|flac|webm))$/i
const AUDIO_REFERENCE = /!\[[^\]\n]*\]\(([^)\n]+)\)/g

function fingerprint(...parts) {
  const hash = createHash('sha256')
  for (const part of parts) {
    const bytes = Buffer.from(String(part), 'utf8')
    const length = Buffer.alloc(4)
    length.writeUInt32BE(bytes.length)
    hash.update(length).update(bytes)
  }
  return hash.digest('hex')
}

function coordinates(text) {
  const chars = Array.from(text.toWellFormed())
  const bytes = [0]
  const utf16 = [0]
  const lines = [1]
  for (let i = 0; i < chars.length; i++) {
    bytes.push(bytes[i] + Buffer.byteLength(chars[i]))
    utf16.push(utf16[i] + chars[i].length)
    const newline = chars[i] === '\n' || (chars[i] === '\r' && chars[i + 1] !== '\n')
    lines.push(lines[i] + Number(newline))
  }
  return { chars, bytes, utf16, lines }
}

function toUtf16Range(text, { startByte, endByte }) {
  const { bytes, utf16 } = coordinates(text)
  const start = bytes.indexOf(startByte)
  const end = bytes.indexOf(endByte)
  return start < 0 || end < start ? null : { start: utf16[start], end: utf16[end] }
}

function cleanInline(text) {
  return text
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
    .replace(/(?:<(?:(?:https?|app):\/\/)[^>\n]+>|(?:https?|app):\/\/[^\s<>()]+)/g, ' ')
    .replace(/(`+)([^`\n]+)\1/g, '$2')
    .replace(/(\*\*|__|~~)(\S(?:[^\n]*?\S)?)\1/g, '$2')
    .replace(/(^|[ \t])([*_])([^*_\n]+)\2(?=$|[ \t.,!?。！？])/gm, '$1$3')
}

function structuralLines(content, positions) {
  const { utf16, lines } = positions
  const rows = []
  let start = 0
  for (let end = 1; end < lines.length; end++) {
    if (lines[end] === lines[end - 1]) continue
    rows.push({ start, end, text: content.slice(utf16[start], utf16[end]).replace(/[\r\n]+$/, '') })
    start = end
  }
  if (start < lines.length - 1) rows.push({ start, end: lines.length - 1, text: content.slice(utf16[start]) })
  return rows
}

function parseStructures(rows) {
  const sections = [{ headingPath: [], units: [] }]
  const path = []
  const counts = new Map()
  let paragraph = null
  let fence = null
  let inTable = false
  function append(unit) {
    sections.at(-1).units.push(unit)
    paragraph = null
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const marker = FENCE.exec(row.text)
    if (fence) {
      fence.unit.end = row.end
      if (marker && marker[1][0] === fence.marker[0] && marker[1].length >= fence.marker.length &&
        EMPTY.test(marker[2])) {
        fence.unit.closing = row.start
        fence = null
      }
      continue
    }
    if (marker) {
      const unit = { kind: 'code', start: row.start, end: row.end, opening: row.end }
      append(unit)
      fence = { marker: marker[1], unit }
      inTable = false
      continue
    }
    const atx = HEADING.exec(row.text)
    const setext = !atx && !EMPTY.test(row.text) && !LIST.test(row.text) && !QUOTE.test(row.text) &&
      !row.text.includes('|') && !inTable && SETEXT.exec(rows[i + 1]?.text ?? '')
    const heading = atx || setext
    if (heading) {
      const level = atx ? atx[1].length : setext[1][0] === '=' ? 1 : 2
      const text = cleanInline(atx ? atx[2].replace(/[ \t]+#+[ \t]*$/, '') : row.text).trim()
      const headingRange = { start: row.start, end: setext ? rows[++i].end : row.end }
      while (path.length && path.at(-1).level >= level) path.pop()
      const key = JSON.stringify([path, level, normalize(text)])
      const ordinal = (counts.get(key) ?? 0) + 1
      counts.set(key, ordinal)
      path.push({ text, level, ordinal })
      sections.push({ headingPath: [...path], units: [], headingRange })
      paragraph = null
      inTable = false
    } else if (EMPTY.test(row.text)) {
      paragraph = null
      inTable = false
    } else {
      inTable = row.text.includes('|') &&
        (inTable || TABLE_DELIMITER.test(rows[i + 1]?.text ?? ''))
      if (inTable) append({ ...row, kind: 'table' })
      else if (LIST.test(row.text)) append({ ...row, kind: 'list' })
      else if (QUOTE.test(row.text)) append({ ...row, kind: 'quote' })
      else if (paragraph) paragraph.end = row.end
      else {
        append({ ...row, kind: 'paragraph' })
        paragraph = sections.at(-1).units.at(-1)
      }
    }
  }
  return sections
}

function splitUnit(unit, { chars, lines }) {
  const pieces = []
  let start = unit.start
  while (unit.end - start > MAX) {
    const limit = start + MAX
    const preferredStart = start + Math.floor(TARGET / 2)
    let end = limit
    while (end > preferredStart && lines[end] === lines[end - 1]) end--
    if (end === preferredStart) {
      end = limit
      while (end > preferredStart && !SENTENCE_END.test(chars[end - 1])) end--
      if (end === preferredStart) end = limit
    }
    if (chars[end - 1] === '\r' && chars[end] === '\n') end--
    pieces.push({ ...unit, start, end })
    start = end - OVERLAP
    if (unit.kind === 'code' || unit.kind === 'table') {
      while (start < end && lines[start] === lines[start - 1]) start++
    }
    if (chars[start - 1] === '\r' && chars[start] === '\n') start++
  }
  return [...pieces, { ...unit, start }]
}

function eligible(note) {
  return note.indexEnabled !== false && note.isDeleted !== true && note.isDeleted !== 1 &&
    !note.content.startsWith('FLOTA-LOCK-1:')
}

function chunkNote(note) {
  const { syncId = '', localNoteId = '', title, content, noteType = 'markdown' } = note
  if (!eligible(note)) return { ruleVersion: RULE_VERSION, sourceFingerprint: null, chunks: [] }
  const transcripts = Array.isArray(note.transcripts) ? note.transcripts : []
  const transcriptFingerprint = transcripts.length
    ? transcripts.slice().sort((a, b) => compareText(a?.audio, b?.audio))
      .flatMap(item => [item?.audio, item?.revision])
    : []
  const sourceFingerprint = fingerprint('flota-retrieval/source', RULE_VERSION, syncId || localNoteId,
    syncId ? 'sync' : 'local', noteType, title, content, ...transcriptFingerprint)
  const positions = coordinates(content)
  const { bytes, utf16, lines } = positions
  const chunks = []
  const titleText = cleanInline(title)
  function appendSpecial(kind, chunkId, bodyText, extra = {}) {
    chunks.push({
      chunkId, kind, headingPath: [], startByte: 0, endByte: 0, startLine: 1, endLine: 1,
      titleText, bodyText, ...extra
    })
  }
  function append(kind, headingPath, parts) {
    const start = parts[0]?.start ?? 0
    const end = parts.at(-1)?.end ?? 0
    const startByte = bytes[start]
    const endByte = bytes[end]
    const body = parts.map(part => {
      const raw = (from, to) => content.slice(utf16[from], utf16[to])
      if (part.kind === 'code') {
        const from = Math.max(part.start, part.opening)
        const to = Math.min(part.end, part.closing ?? part.end)
        return from < to ? raw(from, to) : ''
      }
      if (part.kind === 'heading') return ''
      const line = raw(part.start, part.end)
      if (part.kind === 'table' && TABLE_DELIMITER.test(line.replace(/[\r\n]+$/, ''))) return ''
      return cleanInline(line.replace(LIST, '').replace(QUOTE, ''))
    }).join('\n').trim()
    chunks.push({
      chunkId: fingerprint('flota-retrieval/chunk', RULE_VERSION, sourceFingerprint, kind, startByte, endByte),
      kind, headingPath, startByte, endByte,
      startLine: lines[start], endLine: lines[end - 1] ?? lines[start],
      titleText: [titleText, ...headingPath.map(heading => heading.text)].join('\n'),
      bodyText: body
    })
  }
  append('title', [], [])
  if (noteType === 'markdown') {
    for (const { headingPath, units, headingRange } of parseStructures(structuralLines(content, positions))) {
      if (!units.length && headingRange) {
        append('body', headingPath, [{ ...headingRange, end: Math.min(headingRange.end, headingRange.start + MAX),
          kind: 'heading' }])
      }
      let group = []
      function flush() {
        if (group.length) append('body', headingPath, group)
        group = []
      }
      for (const unit of units) {
        if (unit.end - unit.start > MAX) {
          flush()
          for (const part of splitUnit(unit, positions)) append('body', headingPath, [part])
        } else {
          if (group.length && unit.end - group[0].start > TARGET) flush()
          group.push(unit)
        }
      }
      flush()
    }
  } else if (noteType === 'whiteboard') {
    let elements
    try {
      const board = JSON.parse(content)
      if (board && !Array.isArray(board) && Array.isArray(board.elements)) elements = board.elements
    } catch {}
    if (elements) {
      let ordinal = 0
      for (const element of elements) {
        if (!element || element.isDeleted || element.type !== 'text' ||
            typeof element.text !== 'string' || !element.text.trim()) continue
        const chars = Array.from(element.text.toWellFormed())
        for (let start = 0; start < chars.length; start += MAX) {
          const bodyText = chars.slice(start, start + MAX).join('')
          ordinal++
          appendSpecial('whiteboard',
            fingerprint('flota-retrieval/chunk', RULE_VERSION, sourceFingerprint, 'whiteboard',
              element.id, ordinal), bodyText, { elementId: element.id })
        }
      }
    }
  }
  if (transcripts.length) {
    const referenced = new Map()
    for (const match of content.matchAll(AUDIO_REFERENCE)) {
      const name = AUDIO.exec(match[1])?.[1]
      if (!name) continue
      const audio = 'audio/' + name
      if (referenced.has(audio)) continue
      const doc = transcripts.find(item => item?.audio === audio)
      if (!doc) continue
      const start = scalarOffset(utf16, match.index)
      const end = scalarOffset(utf16, match.index + match[0].length)
      referenced.set(audio, {
        doc, startByte: bytes[start], endByte: bytes[end],
        startLine: lines[start], endLine: lines[Math.max(start, end - 1)]
      })
    }
    let ordinal = 0
    for (const [audio, reference] of referenced) {
      const { doc } = reference
      const common = {
        audio, transcriptRevision: doc.revision,
        startByte: reference.startByte, endByte: reference.endByte,
        startLine: reference.startLine, endLine: reference.endLine
      }
      const emit = (bodyText, startMs, endMs) => {
        ordinal++
        const timeKey = startMs === undefined ? '' : startMs
        appendSpecial('transcript',
          fingerprint('flota-retrieval/chunk', RULE_VERSION, sourceFingerprint, 'transcript',
            audio, doc.revision, timeKey, ordinal), bodyText, {
            ...common,
            ...(startMs === undefined ? {} : { startMs, endMs })
          })
      }
      if (!Array.isArray(doc.segments) || doc.segments.length === 0) {
        const chars = Array.from(typeof doc.text === 'string' ? doc.text.toWellFormed() : '')
        for (let start = 0; start < chars.length; start += MAX) {
          emit(chars.slice(start, start + MAX).join(''))
        }
        continue
      }
      let group = []
      let groupLength = 0
      function flush() {
        if (!group.length) return
        emit(group.map(segment => segment.text).join('\n'), group[0].startMs,
          Math.max(...group.map(segment => segment.endMs)))
        group = []
        groupLength = 0
      }
      for (const segment of doc.segments) {
        if (!segment || typeof segment.text !== 'string') continue
        const chars = Array.from(segment.text.toWellFormed())
        const pieces = []
        for (let start = 0; start < chars.length; start += MAX) {
          const text = chars.slice(start, start + MAX).join('')
          pieces.push({
            text, length: Math.min(MAX, chars.length - start),
            startMs: segment.startMs, endMs: segment.endMs
          })
        }
        for (const piece of pieces) {
          const nextLength = groupLength + Number(group.length > 0) + piece.length
          if (group.length && (nextLength > TARGET || piece.length > TARGET)) flush()
          if (piece.length > TARGET) {
            group = [piece]
            groupLength = piece.length
            flush()
          } else {
            group.push(piece)
            groupLength += Number(group.length > 1) + piece.length
          }
        }
      }
      flush()
    }
  }
  return { ruleVersion: RULE_VERSION, sourceFingerprint, chunks }
}

function compareText(a, b) {
  return Buffer.compare(Buffer.from(String(a ?? ''), 'utf8'), Buffer.from(String(b ?? ''), 'utf8'))
}

function scalarOffset(utf16, offset) {
  let low = 0
  let high = utf16.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (utf16[middle] < offset) low = middle + 1
    else high = middle
  }
  return low
}

module.exports = { RULE_VERSION, chunkNote, eligible, toUtf16Range }
