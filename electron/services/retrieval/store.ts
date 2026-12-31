import nativeCoreModule = require('../nativeCore')
const { indexNotes, RULE_VERSION, indexField, buildQuery, normalizeText: normalize, VectorIndex } = nativeCoreModule
import fusionModule = require('./fusion')
const { fuseRanks } = fusionModule

const eligible = alias => `${alias}.is_deleted = 0 AND
  substr(${alias}.content, 1, 13) COLLATE BINARY <> 'FLOTA-LOCK-1:'`

function clearIndex(notes) {
  return `
    DELETE FROM retrieval_fts WHERE rowid IN (
      SELECT id FROM retrieval_chunks WHERE note_id IN (${notes})
    );
    DELETE FROM retrieval_chunks WHERE note_id IN (${notes});
    DELETE FROM retrieval_state WHERE note_id IN (${notes});
  `
}

// Give a re-created queue entry a fresh starting revision. Deleting a note and
// reusing its ID must not make in-flight work look current again.
const initialRevision = 'abs(random() % 281474976710656)'
const advance = 'ON CONFLICT(note_id) DO UPDATE SET revision = revision + 1'
const enqueue = id => `
  INSERT INTO retrieval_queue(note_id, revision) VALUES (${id}, ${initialRevision}) ${advance};
`
const displaced = 'SELECT id FROM notes WHERE sync_id = new.sync_id AND id IS NOT new.id'
const HAN = /^\p{Script=Han}+$/u
const triggerNames = ['insert', 'update', 'delete', 'sync_conflict', 'update_conflict', 'chunk_delete']

function createRetrievalStore(db, { loadTranscripts = () => [] }: { loadTranscripts?: (content: any) => any } = {}) {
  let removed = false
  let cached
  function install() {
    removed = false
    cached = undefined
    const build = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS retrieval_chunks (
          id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL, payload TEXT NOT NULL,
          title_text TEXT, body_text TEXT
        );
        CREATE INDEX IF NOT EXISTS retrieval_chunks_note ON retrieval_chunks(note_id);
        CREATE TABLE IF NOT EXISTS retrieval_vectors (
          chunk_id INTEGER PRIMARY KEY, model TEXT NOT NULL, vector BLOB NOT NULL
        );
        CREATE TRIGGER IF NOT EXISTS retrieval_chunk_delete AFTER DELETE ON retrieval_chunks BEGIN
          DELETE FROM retrieval_vectors WHERE chunk_id = old.id;
        END;
        CREATE VIRTUAL TABLE IF NOT EXISTS retrieval_fts USING fts5(title, body, tokenize='unicode61');
        INSERT INTO retrieval_fts(retrieval_fts, rank) VALUES ('secure-delete', 1);
        CREATE TABLE IF NOT EXISTS retrieval_state (
          note_id INTEGER PRIMARY KEY, fingerprint TEXT, rule_version INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS retrieval_queue (
          note_id INTEGER PRIMARY KEY, revision INTEGER NOT NULL
        );
        CREATE TRIGGER IF NOT EXISTS retrieval_insert AFTER INSERT ON notes BEGIN
          ${clearIndex('new.id')}
          ${enqueue('new.id')}
        END;
        CREATE TRIGGER IF NOT EXISTS retrieval_update AFTER UPDATE ON notes
        WHEN new.id IS NOT old.id OR new.title IS NOT old.title OR new.content IS NOT old.content
          OR new.is_deleted IS NOT old.is_deleted OR new.note_type IS NOT old.note_type
          OR new.sync_id IS NOT old.sync_id
        BEGIN
          ${clearIndex('old.id, new.id')}
          DELETE FROM retrieval_queue WHERE note_id = old.id AND old.id IS NOT new.id;
          ${enqueue('new.id')}
        END;
        CREATE TRIGGER IF NOT EXISTS retrieval_delete AFTER DELETE ON notes BEGIN
          ${clearIndex('old.id')}
          DELETE FROM retrieval_queue WHERE note_id = old.id;
        END;
        -- REPLACE can delete a different ID through the sync_id unique constraint.
        -- Invalidate it while it is still identifiable, and queue it in case
        -- the caller used IGNORE and the existing note survives.
        CREATE TRIGGER IF NOT EXISTS retrieval_sync_conflict BEFORE INSERT ON notes
        WHEN EXISTS (${displaced}) BEGIN
          ${clearIndex(displaced)}
          INSERT INTO retrieval_queue(note_id, revision)
            SELECT id, ${initialRevision} FROM notes WHERE sync_id = new.sync_id AND id IS NOT new.id
            ${advance};
        END;
        CREATE TRIGGER IF NOT EXISTS retrieval_update_conflict BEFORE UPDATE OF sync_id ON notes
        WHEN new.sync_id IS NOT old.sync_id AND EXISTS (${displaced}) BEGIN
          ${clearIndex(displaced)}
          INSERT INTO retrieval_queue(note_id, revision)
            SELECT id, ${initialRevision} FROM notes WHERE sync_id = new.sync_id AND id IS NOT new.id
            ${advance};
        END;
      `)
      const stale = table => `NOT EXISTS (
        SELECT 1 FROM notes n WHERE n.id = ${table}.note_id AND ${eligible('n')}
      )`
      db.exec(`
        DELETE FROM retrieval_chunks WHERE ${stale('retrieval_chunks')};
        DELETE FROM retrieval_vectors
        WHERE NOT EXISTS (SELECT 1 FROM retrieval_chunks c WHERE c.id = retrieval_vectors.chunk_id);
        DELETE FROM retrieval_fts
        WHERE NOT EXISTS (SELECT 1 FROM retrieval_chunks c WHERE c.id = retrieval_fts.rowid);
        DELETE FROM retrieval_state WHERE ${stale('retrieval_state')};
        DELETE FROM retrieval_queue WHERE ${stale('retrieval_queue')};
      `)
      db.prepare(`
        INSERT INTO retrieval_queue(note_id, revision)
        SELECT n.id, ${initialRevision} FROM notes n LEFT JOIN retrieval_state s ON s.note_id = n.id
        WHERE ${eligible('n')} AND (s.note_id IS NULL OR s.rule_version <> ?)
        ON CONFLICT(note_id) DO NOTHING
      `).run(RULE_VERSION)
      return { queued: queueSize() }
    })
    const secureDelete = db.pragma('secure_delete', { simple: true })
    db.pragma('secure_delete = ON')
    try {
      return build.immediate()
    } catch (error) {
      db.pragma(`secure_delete = ${secureDelete}`)
      throw error
    }
  }

  function remove() {
    removed = true
    cached = undefined
    const secureDelete = db.pragma('secure_delete', { simple: true })
    for (const name of triggerNames) db.exec(`DROP TRIGGER IF EXISTS retrieval_${name}`)
    db.pragma('secure_delete = ON')
    try {
      db.exec(`
        DROP TABLE IF EXISTS retrieval_vectors;
        DROP TABLE IF EXISTS retrieval_fts;
        DROP TABLE IF EXISTS retrieval_chunks;
        DROP TABLE IF EXISTS retrieval_state;
        DROP TABLE IF EXISTS retrieval_queue;
      `)
      db.pragma('wal_checkpoint(TRUNCATE)')
    } finally {
      db.pragma(`secure_delete = ${secureDelete}`)
    }
  }

  function queueSize() {
    return db.prepare('SELECT count(*) FROM retrieval_queue').pluck().get()
  }

  function touch(noteIds) {
    const enqueueNote = db.prepare(enqueue('?'))
    db.transaction(() => {
      for (const id of noteIds) enqueueNote.run(id)
    })()
  }

  // 读和写之间要等后台计算；期间改过的笔记 revision 对不上，留在队列里下次再做
  async function drain({ limit = 20 }: { limit?: any } = {}) {
    const rows = db.prepare(`
      SELECT q.note_id, q.revision, n.id, n.sync_id, n.note_type, n.title, n.content
      FROM retrieval_queue q LEFT JOIN notes n ON n.id = q.note_id AND ${eligible('n')}
      ORDER BY q.note_id LIMIT ?
    `).all(limit)
    const work = rows.filter(row => row.id != null).flatMap(row => {
      try {
        return [{ row, note: {
          localNoteId: String(row.id), syncId: row.sync_id ?? '', noteType: row.note_type ?? 'markdown',
          title: row.title, content: row.content, transcripts: loadTranscripts(row.content)
        } }]
      } catch {
        return []
      }
    })
    const results = new Map<any, any>((await indexNotes(work.map(({ note }) => note))).map((result, i) => [work[i].row, result]))
    if (removed) return { processed: 0, remaining: 0 }
    for (const row of rows) {
      if (row.id != null && !results.get(row)) console.warn('Retrieval could not index note', row.note_id)
    }
    const current = db.prepare(`
      SELECT q.revision, n.id FROM retrieval_queue q
      LEFT JOIN notes n ON n.id = q.note_id AND ${eligible('n')}
      WHERE q.note_id = ?
    `)
    const deleteFts = db.prepare('DELETE FROM retrieval_fts WHERE rowid IN (SELECT id FROM retrieval_chunks WHERE note_id = ?)')
    const deleteChunks = db.prepare('DELETE FROM retrieval_chunks WHERE note_id = ?')
    const deleteState = db.prepare('DELETE FROM retrieval_state WHERE note_id = ?')
    const dequeue = db.prepare('DELETE FROM retrieval_queue WHERE note_id = ?')
    const insertChunk = db.prepare(`
      INSERT INTO retrieval_chunks(note_id, payload, title_text, body_text) VALUES (?, ?, ?, ?)
    `)
    const insertFts = db.prepare('INSERT INTO retrieval_fts(rowid, title, body) VALUES (?, ?, ?)')
    const insertState = db.prepare('INSERT INTO retrieval_state VALUES (?, ?, ?)')
    return db.transaction(() => {
      let processed = 0
      for (const row of rows) {
        const result = results.get(row)
        const id = row.note_id
        const latest = current.get(id)
        if (!latest || latest.revision !== row.revision) continue
        deleteFts.run(id)
        deleteChunks.run(id)
        deleteState.run(id)
        if (latest.id != null && result) {
          for (const { payload, titleText, bodyText, titleTokens, bodyTokens } of result.chunks) {
            const { lastInsertRowid } = insertChunk.run(id, payload, titleText, bodyText)
            insertFts.run(lastInsertRowid, titleTokens, bodyTokens)
          }
          insertState.run(id, result.fingerprint ?? null, RULE_VERSION)
        }
        dequeue.run(id)
        processed++
      }
      return { processed, remaining: queueSize() }
    }).immediate()
  }

  function pendingVectors(model, limit) {
    if (removed) return []
    return db.prepare(`
      SELECT c.id, c.title_text AS titleText, c.body_text AS bodyText
      FROM retrieval_chunks c JOIN notes n ON n.id = c.note_id
      LEFT JOIN retrieval_vectors v ON v.chunk_id = c.id AND v.model = ?
      WHERE v.chunk_id IS NULL AND ${eligible('n')}
      ORDER BY c.id LIMIT ?
    `).all(model, limit)
  }

  function saveVectors(model, rows) {
    if (removed || !rows.length) return []
    const save = db.prepare(`
      INSERT INTO retrieval_vectors(chunk_id, model, vector)
      SELECT c.id, @model, @vector FROM retrieval_chunks c JOIN notes n ON n.id = c.note_id
      WHERE c.id = @id AND c.title_text IS @titleText AND c.body_text IS @bodyText AND ${eligible('n')}
      ON CONFLICT(chunk_id) DO UPDATE SET model = excluded.model, vector = excluded.vector
    `)
    const written = db.transaction(() =>
      rows.filter(row => save.run({ ...row, model }).changes > 0)
    ).immediate()
    const ids = written.map(row => row.id)
    if (cached) {
      cached.index.remove(ids)
      if (cached.model === model) {
        const compatible = written.filter(row => row.vector.length === cached.dimensions)
        cached.index.insert(compatible.map(row => row.id), Buffer.concat(compatible.map(row => row.vector)))
      }
    }
    return ids
  }

  function loadVectorIndex(model, dimensions) {
    if (cached?.model === model && cached.dimensions === dimensions) return cached.index
    const index = new VectorIndex(dimensions)
    const batch = db.prepare(`
      SELECT chunk_id AS id, vector FROM retrieval_vectors
      WHERE model = ? AND chunk_id > ? AND length(vector) = ?
      ORDER BY chunk_id LIMIT 512
    `)
    let after = 0
    while (true) {
      const rows = batch.all(model, after, dimensions)
      if (!rows.length) break
      index.insert(rows.map(row => row.id), Buffer.concat(rows.map(row => row.vector)))
      after = rows.at(-1).id
    }
    cached = { model, dimensions, index }
    return index
  }

  function semantic(model, vector, { limit = 20, floor = 0.33 }: { limit?: any; floor?: any } = {}) {
    if (removed || !vector.length || limit <= 0) return []
    const index = loadVectorIndex(model, vector.length)
    const verify = db.prepare(`
      SELECT c.id, c.note_id, c.payload, c.title_text, c.body_text, n.sync_id
      FROM retrieval_vectors v JOIN retrieval_chunks c ON c.id = v.chunk_id
      JOIN notes n ON n.id = c.note_id
      WHERE v.model = ? AND ${eligible('n')}
        AND c.id IN (SELECT value FROM json_each(?))
    `)
    const hits = index.search(vector, limit * 4, floor)
    if (!hits.length) return []
    const rows = new Map<any, any>(verify.all(model, JSON.stringify(hits.map(hit => hit.id))).map(row => [row.id, row]))
    index.remove(hits.filter(hit => !rows.has(hit.id)).map(hit => hit.id))

    const candidates = new Map()
    for (const { id, score } of hits) {
      const row = rows.get(id)
      if (!row) continue
      let note = candidates.get(row.note_id)
      if (!note) {
        if (candidates.size === limit) continue
        note = { localNoteId: String(row.note_id), syncId: row.sync_id, chunks: [], similarity: score }
        candidates.set(row.note_id, note)
      }
      if (note.chunks.length < 2) note.chunks.push(chunkFromRow(row))
    }
    return [...candidates.values()]
  }

  function search(query, { limit = 20, vector = [] }: { limit?: any; vector?: any[] } = {}) {
    const { match, literal, exact, fallback, phrases, looseTerms } = buildQuery(query)
    const lexicalFirst = exact.length > 0 || phrases.length > 0
    const minimum = Math.max(1, Math.ceil(looseTerms.length * 0.2))
    const candidates = new Map()
    const fields = 'c.id, c.note_id, c.payload, c.title_text, c.body_text, n.sync_id'
    function collect(row) {
      let note = candidates.get(row.note_id)
      if (!note) {
        if (candidates.size === 80) return
        note = { localNoteId: String(row.note_id), syncId: row.sync_id, chunks: [] }
        candidates.set(row.note_id, note)
      }
      if (note.chunks.length === 2) return
      const titleText = row.title_text ?? ''
      const bodyText = row.body_text ?? ''
      if (lexicalFirst) {
        note.titleExact ||= literalMatch(titleText, literal)
        note.exact ||= (exact.includes(literal) && note.titleExact) ||
          exact.some(term => literalMatch(titleText, term) || literalMatch(bodyText, term))
      }
      note.chunks.push(chunkFromRow(row))
    }
    if (match) {
      let filter = ''
      if ((!lexicalFirst && minimum > 1) || phrases.length) {
        db.function('retrieval_accept', { deterministic: true }, (title, body, titleText, bodyText) => {
          const tokens = ' ' + title + ' ' + body + ' '
          const contains = term => tokens.includes(' ' + term + ' ')
          if (!lexicalFirst) return looseTerms.filter(contains).length >= minimum ? 1 : 0
          if (looseTerms.some(contains)) return 1
          // 原文直接命中就不必归一化，归一化整块正文很贵
          const raw = (titleText ?? '') + '\n' + (bodyText ?? '')
          if (phrases.some(phrase => raw.includes(phrase))) return 1
          const normalized = normalize(raw)
          return phrases.some(phrase => normalized.includes(phrase)) ? 1 : 0
        })
        const textFields = phrases.length ? 'c.title_text, c.body_text' : 'NULL, NULL'
        filter = `AND retrieval_accept(f.title, f.body, ${textFields})`
      }
      const hits = db.prepare(`
        WITH matches AS MATERIALIZED (
          SELECT c.id, c.note_id, bm25(retrieval_fts, 3.0, 1.0) AS score
          FROM retrieval_fts f JOIN retrieval_chunks c ON c.id = f.rowid
          JOIN notes n ON n.id = c.note_id
          WHERE retrieval_fts MATCH ? AND ${eligible('n')} ${filter}
        ), ranked AS MATERIALIZED (
          SELECT *, row_number() OVER (PARTITION BY note_id ORDER BY score, id) AS position
          FROM matches
        ), selected AS (
          SELECT note_id FROM ranked WHERE position = 1 ORDER BY score, note_id LIMIT 80
        )
        SELECT ${fields} FROM selected JOIN ranked r USING (note_id)
        JOIN retrieval_chunks c ON c.id = r.id JOIN notes n ON n.id = c.note_id
        WHERE r.position <= 2 ORDER BY r.score, c.note_id, c.id
      `)
      for (const row of hits.iterate(match)) collect(row)
    }
    if (fallback.length && candidates.size < 80) {
      db.function('retrieval_normalize', { deterministic: true }, text => normalize(text ?? ''))
      // 纯汉字没有全半角、大小写变体，直接交给 SQLite 匹配；其他才逐块归一化
      const predicate = fallback.map(term => ['c.title_text', 'c.body_text']
        .map(field => `${HAN.test(term) ? field : `retrieval_normalize(${field})`} LIKE ? ESCAPE '\\'`)
        .join(' OR ')).join(' OR ')
      const patterns = fallback.flatMap(term => {
        const pattern = '%' + term.replace(/[\\%_]/g, '\\$&') + '%'
        return [pattern, pattern]
      })
      const alreadyMatched = new Set(candidates.keys())
      const hits = db.prepare(`
        SELECT ${fields} FROM retrieval_chunks c JOIN notes n ON n.id = c.note_id
        WHERE ${eligible('n')} AND (${predicate})
        ORDER BY c.note_id, c.id
      `)
      for (const row of hits.iterate(...patterns)) {
        if (alreadyMatched.has(row.note_id)) continue
        if (candidates.size === 80 && !candidates.has(row.note_id)) break
        collect(row)
      }
    }
    return fuseRanks({ lexical: [...candidates.values()], vector, lexicalFirst })
      .slice(0, limit).map(({ localNoteId, syncId, score, chunks }) => ({
        noteId: Number(localNoteId), syncId, score, chunks
      }))
  }

  return { install, remove, touch, drain, search, pendingVectors, saveVectors, semantic }
}

function chunkFromRow(row) {
  return { ...JSON.parse(row.payload), titleText: row.title_text ?? '', bodyText: row.body_text ?? '' }
}

function literalMatch(field, term) {
  if (/[0-9]/.test(term) && /^[a-z0-9._-]+$/.test(term)) {
    return indexField(field).split(' ').includes(indexField(term))
  }
  return normalize(field).includes(term)
}

export = { createRetrievalStore }
