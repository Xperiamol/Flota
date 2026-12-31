import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import nativeCore from '../../electron/services/nativeCore.js'
import fusion from '../../electron/services/retrieval/fusion.js'

const { RULE_VERSION, chunkNote, chunkRange, buildQuery, indexField, normalizeText: normalize } = nativeCore
const { fuseRanks } = fusion

const fixture = JSON.parse(readFileSync(new URL('../../native/flota-core/tests/fixtures/retrieval.json', import.meta.url), 'utf8'))

test('versioned language-neutral retrieval golden examples', () => {
  assert.equal(fixture.ruleVersion, RULE_VERSION)
  for (const [key, run] of [
    ['normalization', normalize], ['fields', indexField], ['queries', buildQuery],
    ['notes', chunkNote], ['fusion', fuseRanks]
  ]) {
    fixture[key].forEach(({ input, expected }, index) => {
      assert.deepEqual(run(input), expected, key + '[' + index + ']')
    })
  }
  for (const { text, input, expected } of fixture.coordinates) {
    assert.deepEqual(chunkRange(text, input.startByte, input.endByte), expected)
  }
})

test('hard chunk limit and overlap count Unicode scalars and retain source coordinates', () => {
  const content = '🪁'.repeat(650) + '尾'
  const { chunks } = chunkNote({ localNoteId: '1', title: '长行', content })
  assert.deepEqual(chunks.slice(1).map(({ startByte, endByte, startLine, endLine }) =>
    [startByte, endByte, startLine, endLine]), [[0, 2400, 1, 1], [2160, 2603, 1, 1]])
  assert.deepEqual(chunks.slice(1).map(({ startByte, endByte }) => chunkRange(content, startByte, endByte)),
    [{ start: 0, end: 1200 }, { start: 1080, end: 1301 }])
})

test('transcript and whiteboard chunks split on Unicode scalar boundaries', () => {
  const content = '前😀![录音](app://audio/long.mp3)'
  const { chunks } = chunkNote({
    localNoteId: 'long-transcript', title: '录音', content,
    transcripts: [{
      audio: 'audio/long.mp3', revision: 'r1', text: '不使用',
      segments: [
        { startMs: 1000, endMs: 1500, text: '🧭'.repeat(601) },
        { startMs: 2500, endMs: 3000, text: '尾' }
      ]
    }]
  })
  const [first, last] = chunks.filter(chunk => chunk.kind === 'transcript')
  const citationStart = Buffer.byteLength('前😀')
  const citationEnd = citationStart + Buffer.byteLength('![录音](app://audio/long.mp3)')
  assert.deepEqual([first.startByte, first.endByte, first.startLine, first.endLine],
    [citationStart, citationEnd, 1, 1])
  assert.deepEqual([Array.from(first.bodyText).length, Array.from(last.bodyText).length], [600, 3])
  assert.deepEqual([first.startMs, first.endMs, last.startMs, last.endMs], [1000, 1500, 1000, 3000])
  assert.notEqual(first.chunkId, last.chunkId)

  const board = chunkNote({
    localNoteId: 'long-board', title: '白板', noteType: 'whiteboard',
    content: JSON.stringify({ elements: [{ id: 'large-text', type: 'text', text: '🧭'.repeat(601) }] })
  }).chunks.filter(chunk => chunk.kind === 'whiteboard')
  assert.deepEqual(board.map(chunk => Array.from(chunk.bodyText).length), [600, 1])
  assert.deepEqual(board.map(chunk => chunk.elementId), ['large-text', 'large-text'])
})

test('long fenced code prefers complete lines while headings and table rows retain original locations', () => {
  const content = 'Inventory\n=========\n~~~text\n' + ('#' + 'x'.repeat(99) + '\n').repeat(9) +
    '~~~\n\n| A | B |\n|---|---|\n| ' + 'a'.repeat(615) + ' | b |\n'
  const { chunks } = chunkNote({ localNoteId: '2', title: 'Rows', content })
  const [first, second, header, rowStart, rowEnd] = chunks.slice(1)
  assert.deepEqual([first.startLine, first.endLine, second.startLine, second.endLine], [3, 8, 9, 13])
  assert.equal(first.headingPath[0].text, 'Inventory')
  assert.equal(first.bodyText.split('\n').length, 5)
  assert.equal(second.bodyText.split('\n').length, 4)
  assert.deepEqual([header.startLine, rowStart.startLine, rowEnd.endLine], [15, 17, 17])
  assert.ok(header.bodyText.includes('| A | B |'))
  assert.ok(rowStart.bodyText.startsWith('| aaa'))
  assert.ok(rowEnd.bodyText.endsWith('| b |'))
})

test('query work is capped and terms cannot become raw FTS syntax', () => {
  const query = Array.from({ length: 100 }, (_, i) => String.fromCodePoint(0x4e00 + i) + ' ').join('')
  const plan = buildQuery(query)
  assert.equal(plan.terms.length, 64)
  assert.equal(Array.from(buildQuery('𠮷'.repeat(400)).literal).length, 256)
  assert.match(buildQuery('x* OR title: y').match, /^"t[0-9a-f]+"(?: OR "t[0-9a-f]+")*$/)
  assert.deepEqual(buildQuery('b4').fallback, ['b4'])
})

test('equal RRF scores use literal titles and UTF-8 sync ID ordering', () => {
  const lexical: any[] = Array.from({ length: 20 }, (_, i) => ({ syncId: String(i) }))
  lexical[19].syncId = 'é'
  const vector = Array.from({ length: 4 }, (_, i) => ({ syncId: 'v' + i }))
  vector[3].syncId = 'z'
  const selected = order => order.filter(result => ['é', 'z'].includes(result.syncId)).map(result => result.syncId)
  assert.deepEqual(selected(fuseRanks({ lexical, vector })), ['z', 'é'])
  lexical[19].titleExact = true
  assert.deepEqual(selected(fuseRanks({ lexical, vector })), ['é', 'z'])
})

test('whiteboard element IDs retain their JSON string values', () => {
  const { chunks } = chunkNote({
    title: '', noteType: 'whiteboard',
    content: String.raw`{"elements":[{"type":"text","id":"\ud800","text":"\ud800ok"}]}`
  })
  assert.equal(chunks[1].elementId, '\ud800')
  assert.equal(chunks[1].bodyText, '�ok')
})
