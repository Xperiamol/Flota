const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const Database = require('better-sqlite3')
const NoteDAO = require('../../electron/dao/NoteDAO')
const { search_notes } = require('../../electron/services/aichat/tools/handlers/notes')
const { chunkNote, chunkRange, buildQuery, indexField, normalizeText: normalize } = require('../../electron/services/nativeCore')
const { fuseRanks } = require('../../electron/services/retrieval/fusion')
const { fixtureSet, TYPES } = require('./retrieval-fixtures.cts')

function baseline(db, notes) {
  db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, sync_id TEXT, title TEXT, content TEXT, ' +
    'updated_at TEXT, is_deleted INTEGER, note_type TEXT)')
  const insert = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?, ?)')
  const ids = new Map()
  db.transaction(() => {
    notes.forEach((note, i) => {
      ids.set(i + 1, note.id)
      insert.run(i + 1, note.id, note.title, note.content, '2026-01-01', note.isDeleted ?? 0,
        note.noteType ?? 'markdown')
    })
  })()
  // Use the actual handler, keyword preprocessing, DAO scoring and recording cues.
  const noteDAO = new NoteDAO()
  noteDAO.getDB = () => db
  return async query => {
    const rows = JSON.parse(await search_notes({ query, limit: 10 }, {}, { noteDAO }))
    return rows.map(row => ({ ...row, id: ids.get(row.id) }))
  }
}

function fts(db, notes) {
  db.exec(`
    CREATE VIRTUAL TABLE chunks_fts USING fts5(title, body, tokenize='unicode61');
    CREATE TABLE chunk_notes (rowid INTEGER PRIMARY KEY, note_id TEXT NOT NULL);
  `)
  const addChunk = db.prepare('INSERT INTO chunks_fts(title, body) VALUES (?, ?)')
  const addOwner = db.prepare('INSERT INTO chunk_notes VALUES (?, ?)')
  const chunks = new Map()
  const byNote = new Map()
  db.transaction(() => {
    notes.forEach((note, i) => {
      const indexed = chunkNote({
        ...note, transcripts: note.transcripts, syncId: note.id, localNoteId: String(i + 1)
      }).chunks
      if (!indexed.length) return
      byNote.set(note.id, indexed)
      for (const chunk of indexed) {
        const rowid = Number(addChunk.run(indexField(chunk.titleText), indexField(chunk.bodyText)).lastInsertRowid)
        addOwner.run(rowid, note.id)
        chunks.set(rowid, chunk)
      }
    })
  })()
  const match = db.prepare(`
    WITH matched AS MATERIALIZED (
      SELECT chunks_fts.rowid, note_id, bm25(chunks_fts, 3.0, 1.0) AS score
      FROM chunks_fts JOIN chunk_notes ON chunk_notes.rowid = chunks_fts.rowid
      WHERE chunks_fts MATCH ?
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY note_id ORDER BY score, rowid) AS n
      FROM matched
    ), selected AS (
      SELECT note_id FROM ranked WHERE n = 1 ORDER BY score, note_id LIMIT 80
    )
    SELECT rowid, note_id, score FROM ranked JOIN selected USING (note_id)
    WHERE n <= 2 ORDER BY score, note_id, rowid
  `)
  function search(query) {
    const { match: expression, literal, exact, fallback, phrases, looseTerms } = buildQuery(query)
    const ranked = new Map()
    function collect(id, chunk) {
      if (!ranked.has(id)) ranked.set(id, [])
      ranked.get(id).push(chunk)
    }
    function literalMatch(field, value) {
      const normalized = normalize(field)
      if (/[0-9]/.test(value) && /^[a-z0-9._-]+$/.test(value)) {
        return indexField(field).split(' ').includes(indexField(value))
      }
      return normalized.includes(value)
    }
    if (expression) {
      for (const row of match.all(expression)) {
        const chunk = chunks.get(row.rowid)
        if (phrases.length && ![chunk.titleText, chunk.bodyText].some(field =>
          phrases.some(phrase => normalize(field).includes(phrase)) ||
          indexField(field).split(' ').some(token => looseTerms.includes(token)))) continue
        collect(row.note_id, chunk)
      }
    }
    if (fallback.length) {
      for (const [id, indexed] of byNote) {
        if (ranked.has(id)) continue
        const hits = indexed.filter(chunk => fallback.some(term =>
          normalize(chunk.titleText).includes(term) || normalize(chunk.bodyText).includes(term)))
        if (hits.length) ranked.set(id, hits.slice(0, 2))
      }
    }
    const lexical = Array.from(ranked, ([syncId, hits]) => {
      const [title] = byNote.get(syncId)
      const titleExact = literalMatch(title.titleText, literal)
      const precise = exact.some(term => hits.some(chunk =>
        literalMatch(chunk.titleText, term) || literalMatch(chunk.bodyText, term)))
      return { syncId, titleExact, exact: precise, chunks: hits }
    })
    return fuseRanks({ lexical, lexicalFirst: exact.length > 0 })
      .slice(0, 10).map(result => ({ id: result.syncId, chunks: result.chunks }))
  }
  return { search, hasIndexed: id => byNote.has(id) }
}

function checkCorpus(fixtures) {
  const notesById = new Map<any, any>(fixtures.notes.map(note => [note.id, note]))
  assert.equal(notesById.size, fixtures.notes.length)
  assert.equal(fixtures.cases.length, 60)
  for (const [split, count] of [['development', 3], ['frozen', 7]]) {
    for (const type of TYPES) {
      assert.equal(fixtures.cases.filter(item => item.type === type && item.split === split).length, count)
    }
  }
  for (const item of fixtures.cases) {
    assert.equal(item.excluded.length, 3)
    for (const { id, grade, evidence } of [...item.relevant, ...item.excluded]) {
      const note = notesById.get(id)
      assert.ok(note)
      if (!grade) continue
      const range = chunkRange(note.content, evidence.startByte, evidence.endByte)
      assert.equal(note.content.slice(range.start, range.end), evidence.text, item.id)
      const { chunks } = chunkNote({ ...note, syncId: id })
      assert.ok(chunks.some(chunk => covers(chunk, evidence)), item.id + ': evidence must fit a chunk')
    }
  }
}

function covers(chunk, evidence) {
  return chunk.kind === 'body' && chunk.startByte <= evidence.startByte && chunk.endByte >= evidence.endByte
}

function metrics(rows, method) {
  const values = { r5: 0, r10: 0, mrr: 0, ndcg: 0, evidence: 0, joint: 0, jointCount: 0,
    validRanges: 0, ranges: 0 }
  for (const { item, results, notesById } of rows) {
    const judgments = new Map<any, any>(item.relevant.map(hit => [hit.id, hit]))
    const first = results.findIndex(result => judgments.has(result.id))
    const count = k => results.slice(0, k).filter(result => judgments.has(result.id)).length
    const gain = (grade, index) => (2 ** grade - 1) / Math.log2(index + 2)
    values.r5 += count(5) / judgments.size
    values.r10 += count(10) / judgments.size
    values.mrr += first < 0 ? 0 : 1 / (first + 1)
    values.ndcg += results.reduce((sum, hit, index) => sum + gain(judgments.get(hit.id)?.grade ?? 0, index), 0) /
      item.relevant.map(hit => hit.grade).sort((a, b) => b - a)
        .reduce((sum, grade, index) => sum + gain(grade, index), 0)
    if (item.type === 'joint') {
      values.jointCount++
      values.joint += Number(count(10) === judgments.size)
    }
    let supported = 0
    for (const result of results) {
      const evidence = judgments.get(result.id)?.evidence
      if (method === 'baseline') {
        if (evidence && [result.content, result.snippet].some(text => text?.includes(evidence.text))) supported++
      } else {
        if (evidence && result.chunks.some(chunk => covers(chunk, evidence))) supported++
        const original = notesById.get(result.id).content
        const bytes = Buffer.from(original)
        for (const chunk of result.chunks) {
          const coords = chunkRange(original, chunk.startByte, chunk.endByte)
          values.ranges++
          const expectedLine = offset => 1 + [...original.matchAll(/\r\n|\r|\n/g)]
            .filter(match => match.index + match[0].length <= offset).length
          if (coords && expectedLine(coords.start) === chunk.startLine &&
            expectedLine(Math.max(coords.start, coords.end - 1)) === chunk.endLine &&
            bytes.subarray(chunk.startByte, chunk.endByte).toString() === original.slice(coords.start, coords.end)) {
            values.validRanges++
          }
        }
      }
    }
    values.evidence += supported / judgments.size
  }
  return values
}

function printRows(rows, method) {
  const percentage = (value, total) => total ? (100 * value / total).toFixed(1) : '—'
  const fields = ['r5', 'r10', 'mrr', 'ndcg', 'evidence']
  for (const split of ['all', 'development', 'frozen']) {
    const subset = rows.filter(row => split === 'all' || split === row.item.split)
    for (const type of ['all', ...TYPES]) {
      const data = subset.filter(row => type === 'all' || type === row.item.type)
      const values = metrics(data, method)
      console.log([method, split, type, data.length,
        ...fields.map(field => percentage(values[field], data.length)),
        percentage(values.joint, values.jointCount), percentage(values.validRanges, values.ranges)].join('\t'))
    }
  }
}

async function checkLifecycle(scenarios) {
  for (const scenario of scenarios) {
    let current
    for (const snapshot of scenario.snapshots) {
      // Simulate the snapshot delivered to the pure functions. Production
      // sync, revisions and index invalidation are outside this evaluation.
      if (!current || snapshot.revision > current.revision) current = snapshot
      const db = new Database(':memory:')
      try {
        const notes = [{ ...current, id: current.syncId ?? 'synthetic', title: '独立状态样本' }]
        const searchLegacy = baseline(db, notes)
        const experiment = fts(db, notes)
        assert.equal((await searchLegacy(scenario.query)).length > 0, snapshot.hit, scenario.id)
        assert.equal(experiment.search(scenario.query).length > 0, snapshot.hit, scenario.id)
        if (current.isDeleted || current.content.startsWith('FLOTA-LOCK-1:')) {
          assert.equal(experiment.hasIndexed(notes[0].id), false, scenario.id)
        }
      } finally {
        db.close()
      }
    }
  }
}

async function main() {
  const db = new Database(':memory:')
  const isolatedHome = mkdtempSync(join(tmpdir(), 'flota-retrieval-eval-'))
  process.env.HOME = process.env.USERPROFILE = process.env.APPDATA = isolatedHome
  try {
    const fixtures = fixtureSet()
    checkCorpus(fixtures)
    const { store } = require('../../electron/services/recordings')
    const cue = { startMs: 2300, endMs: 4100, text: '银匙柜的备用卡贴在柜门。' }
    store().put('synthetic-cue.mp3', {
      version: 1, audio: 'audio/synthetic-cue.mp3',
      revision: '1735689600000-00000000-0000-4000-8000-000000000001', text: cue.text, segments: [cue]
    })
    const searchLegacy = baseline(db, fixtures.notes)
    const experiment = fts(db, fixtures.notes)
    const notesById = new Map<any, any>(fixtures.notes.map(note => [note.id, note]))
    const legacyRows = []
    const ftsRows = []
    for (const item of fixtures.cases) {
      legacyRows.push({ item, results: await searchLegacy(item.query), notesById })
      ftsRows.push({ item, results: experiment.search(item.query), notesById })
    }
    const negativeRows = []
    for (const item of fixtures.negatives) {
      const old = await searchLegacy(item.query)
      const next = experiment.search(item.query)
      for (const id of item.excluded) {
        assert.ok(!old.some(hit => hit.id === id) && !next.some(hit => hit.id === id))
        assert.equal(experiment.hasIndexed(id), false)
      }
      negativeRows.push([item.id, old.length, next.length])
    }
    const edgeRows = []
    for (const edge of fixtures.edges) {
      const old = (await searchLegacy(edge.query)).find(row => row.id === edge.expected)
      const next = experiment.search(edge.query).find(row => row.id === edge.expected)
      edgeRows.push([edge.id, !!old, !!next, edge.startMs
        ? !!old?.recordings?.some(entry => entry.startMs === edge.startMs)
        : '—'])
    }
    await checkLifecycle(fixtures.lifecycle)
    console.log('RESULT seed=' + fixtures.seed + ' notes=' + fixtures.notes.length +
      ' positives=' + fixtures.cases.length + ' negatives=' + fixtures.negatives.length)
    console.log('method\tsplit\ttype\tn\tRecall@5%\tRecall@10%\tMRR@10×100\tnDCG@10×100\tEvidence@10%\tJoint@10%\tSource ranges valid%')
    printRows(legacyRows, 'baseline')
    printRows(ftsRows, 'fts')
    const regressions = legacyRows.flatMap(({ item, results }, index) => {
      const nextIds = new Set(ftsRows[index].results.map(hit => hit.id))
      return item.relevant.filter(hit => results.some(row => row.id === hit.id) && !nextIds.has(hit.id))
        .map(hit => item.id + ' → ' + hit.id)
    })
    console.log('\nBaseline targets missing from FTS Top 10: ' + (regressions.join(', ') || 'none'))
    console.log('\nno-answer case\tbaseline returned\tfts returned')
    for (const row of negativeRows) console.log(row.join('\t'))
    console.log('\ncoverage case\tbaseline target hit\tfts target hit\tbaseline playback correct')
    for (const row of edgeRows) console.log(row.join('\t'))
    console.log('\nSnapshot lifecycle fixtures passed: ' + fixtures.lifecycle.map(item => item.id).join(', '))
  } finally {
    db.close()
    rmSync(isolatedHome, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error('ERROR', error.stack)
  process.exitCode = 1
})
