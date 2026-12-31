function compareBytes(a = '', b = '') {
  return Buffer.compare(Buffer.from(a), Buffer.from(b))
}

function compareLocalIds(a, b) {
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    const left = BigInt(a)
    const right = BigInt(b)
    if (left !== right) return left < right ? -1 : 1
  }
  return compareBytes(a, b)
}

function overlaps(a, b) {
  if (a.chunkId === b.chunkId) return true
  if (a.kind === 'whiteboard' && b.kind === 'whiteboard') return false
  if (a.kind === 'transcript' && b.kind === 'transcript') {
    if (a.audio !== b.audio || a.startMs == null || a.endMs == null ||
        b.startMs == null || b.endMs == null) return false
    return a.startMs < b.endMs && b.startMs < a.endMs
  }
  return a.sourceKey === b.sourceKey && a.kind === b.kind &&
    a.startByte < b.endByte && b.startByte < a.endByte
}

// Each input list is ordered strongest first. Chunk order is the order of hits
// within that route, with lexical hits preferred for evidence on precise queries.
function fuseRanks({ lexical = [], vector = [], lexicalFirst = false }) {
  const notes = new Map()
  for (const [route, candidates] of [['lexical', lexical], ['vector', vector]] as [string, any[]][]) {
    const seen = new Set()
    for (const candidate of candidates) {
      const syncId = candidate.syncId ?? ''
      const localNoteId = candidate.localNoteId ?? ''
      const key = syncId ? 'sync:' + syncId : 'local:' + localNoteId
      if (seen.has(key)) continue
      seen.add(key)
      if (!notes.has(key)) notes.set(key, { syncId, localNoteId, titleExact: false, exact: false })
      const note = notes.get(key)
      note[route] = { rank: seen.size, chunks: candidate.chunks ?? [] }
      note.titleExact ||= !!candidate.titleExact
      note.exact ||= route === 'lexical' && !!(candidate.exact || candidate.titleExact)
      if (compareLocalIds(localNoteId, note.localNoteId) < 0) note.localNoteId = localNoteId
    }
  }
  const results = Array.from(notes.values(), note => {
    const { lexical: word, vector: semantic, ...identity } = note
    const score = (word ? 1 / (60 + word.rank) : 0) +
      (semantic ? 0.8 / (60 + semantic.rank) : 0)
    const routes = [word, semantic].filter(Boolean)
    if (!lexicalFirst && word && semantic && 0.8 / (60 + semantic.rank) > 1 / (60 + word.rank)) {
      routes.reverse()
    }
    const chunks = []
    for (const chunk of routes.flatMap(route => route.chunks)) {
      if (!chunks.some(selected => overlaps(selected, chunk))) chunks.push(chunk)
      if (chunks.length === 2) break
    }
    return { ...identity, score, lexicalRank: word?.rank ?? null, vectorRank: semantic?.rank ?? null, chunks }
  })
  return results.sort((a, b) =>
    (lexicalFirst ? Number(b.exact) - Number(a.exact) : 0) ||
    b.score - a.score || Number(b.titleExact) - Number(a.titleExact) ||
    compareBytes(a.syncId, b.syncId) || compareLocalIds(a.localNoteId, b.localNoteId))
}

export = { fuseRanks }
