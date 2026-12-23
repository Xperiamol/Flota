const ucd = require('./unicode-13.json')

const BOUNDARY = 'z'
const MAX_QUERY_SCALARS = 256
const MAX_QUERY_TERMS = 64
const QUESTION_TERMS = new Set(['怎么', '什么', '如何', '哪里', '哪些', '哪儿', '是否', '请问', '怎样'])
const CONNECTOR = /^[._-]$/
const HORIZONTAL_SPACE = /^[\t \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]$/

function combining(a) {
  return ucd.combining[a] || 0
}

function compose(a, b) {
  if (a >= 0x1100 && a <= 0x1112 && b >= 0x1161 && b <= 0x1175) {
    return 0xac00 + ((a - 0x1100) * 21 + b - 0x1161) * 28
  }
  if (a >= 0xac00 && a <= 0xd7a3 && (a - 0xac00) % 28 === 0 && b > 0x11a7 && b <= 0x11c2) {
    return a + b - 0x11a7
  }
  return ucd.composition[a + ',' + b]
}

function normalize(text) {
  const decomposed = []
  let marks = []
  function flushMarks() {
    for (const cp of marks.sort((a, b) => combining(a) - combining(b))) decomposed.push(cp)
    marks = []
  }
  for (const char of text.toWellFormed().replace(/\r\n?/g, '\n')) {
    const cp = char.codePointAt(0)
    if (cp >= 0xac00 && cp <= 0xd7a3) {
      flushMarks()
      const s = cp - 0xac00
      decomposed.push(0x1100 + Math.floor(s / 588), 0x1161 + Math.floor(s % 588 / 28))
      if (s % 28) decomposed.push(0x11a7 + s % 28)
      continue
    }
    for (const unit of ucd.decomposition[cp] ?? char) {
      const scalar = unit.codePointAt(0)
      if (combining(scalar)) marks.push(scalar)
      else {
        if (marks.length) flushMarks()
        decomposed.push(scalar)
      }
    }
  }
  if (marks.length) flushMarks()
  const composed = []
  let starter = -1
  let previousClass = 0
  for (const cp of decomposed) {
    const cls = combining(cp)
    const replacement = starter >= 0 && (previousClass === 0 || previousClass < cls)
      ? compose(composed[starter], cp)
      : undefined
    if (replacement !== undefined) composed[starter] = replacement
    else {
      if (cls === 0) starter = composed.length
      composed.push(cp)
      previousClass = cls
    }
  }
  return composed.map(cp => ucd.folding[cp] ?? String.fromCodePoint(cp)).join('')
}

function classify(char) {
  const cp = char.codePointAt(0)
  let left = 0
  let right = ucd.ranges.length
  while (left < right) {
    const middle = (left + right) >>> 1
    const [start, end, kind] = ucd.ranges[middle]
    if (cp < start) right = middle
    else if (cp > end) left = middle + 1
    else return kind
  }
  return 'other'
}

function lex(normalized) {
  const chars = Array.from(normalized)
  const kinds = chars.map(classify)
  const tokens = []
  let boundary = false
  function append(token) {
    if (boundary && tokens.length) tokens.push(null)
    boundary = false
    tokens.push(token)
  }
  for (let i = 0; i < chars.length;) {
    const start = i++
    if (kinds[start] === 'cjk') {
      while (kinds[i] === 'cjk') i++
      if (i === start + 1) append(chars[start])
      else for (let j = start; j < i - 1; j++) append(chars[j] + chars[j + 1])
    } else if (kinds[start] === 'word') {
      while (kinds[i] === 'word' || kinds[i] === 'mark' ||
        (CONNECTOR.test(chars[i] ?? '') && kinds[i + 1] === 'word')) i++
      append(chars.slice(start, i).join(''))
    } else if (!HORIZONTAL_SPACE.test(chars[start])) boundary = true
  }
  return tokens
}

function encode(token) {
  return 't' + Buffer.from(token, 'utf8').toString('hex')
}

function indexField(text) {
  return lex(normalize(text)).map(token => token === null ? BOUNDARY : encode(token)).join(' ')
}

// Only generated ASCII tokens enter MATCH. Exact phrases never contain the boundary token.
function buildQuery(text) {
  const literal = Array.from(normalize(Array.from(text).slice(0, MAX_QUERY_SCALARS).join('')))
    .slice(0, MAX_QUERY_SCALARS).join('').trim()
  const clauses = new Set()
  const terms = new Set()
  const exact = []
  const fallback = []
  const phrases = []
  const looseTerms = new Set()
  function add(tokens) {
    const next = new Set([...terms, ...tokens])
    if (next.size > MAX_QUERY_TERMS) return false
    for (const token of tokens) terms.add(token)
    clauses.add('"' + tokens.map(encode).join(' ') + '"')
    return true
  }
  const loose = []
  for (const part of literal.matchAll(/"([^"]+)"|“([^”]+)”|「([^」]+)」|[^"“”「」]+/g)) {
    const phrase = part[1] ?? part[2] ?? part[3]
    const tokens = lex(phrase ?? part[0])
    if (phrase !== undefined) {
      exact.push(phrase)
      phrases.push(phrase)
      if (tokens.length && !tokens.includes(null)) add(tokens)
      else fallback.push(phrase)
    } else loose.push(...tokens.filter(token => token !== null))
  }
  for (const token of loose) {
    if (/[0-9]/.test(token) && /[a-z._-]/.test(token)) exact.push(token)
  }
  const short = Array.from(literal).length <= 2
  const filtered = short ? loose : loose.filter(token => !QUESTION_TERMS.has(token))
  for (const token of filtered.length ? filtered : loose) {
    if (add([token])) looseTerms.add(encode(token))
  }
  if (short && literal) exact.push(literal)
  if (literal && (!clauses.size || Array.from(literal).length === 1 || /^[a-z0-9._-]{1,2}$/.test(literal))) {
    fallback.push(literal)
  }
  return {
    literal, match: [...clauses].join(' OR '), terms: [...terms], phrases, looseTerms: [...looseTerms],
    exact: [...new Set(exact)], fallback: [...new Set(fallback)]
  }
}

module.exports = { normalize, indexField, buildQuery }
