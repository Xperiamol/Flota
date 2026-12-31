const assert = require('node:assert/strict')
const path = require('node:path')
const { getInstance } = require('../../electron/dao/DatabaseManager')
const Mem0Service = require('../../electron/services/Mem0Service')
const { rankMemories, findDuplicateMemory } = require('../../electron/services/nativeCore')
const expectedScores = require('./memory-rank-golden.json')

const queries = ['ALPHA-BETA tea', '咖啡豆', 'x 茶', 'API.v2 設定', 'beta work', '💡', '豈㐀 test', 'none']
const contents = [
  'Alpha-beta loose tea and coffee', '咖啡豆與綠茶', 'api.v2 設定 test',
  'beta at WORK 茶', '豈㐀 independent fact',
]
const vectors = [[1, 0, 0], [0, 1, 0], [0.75, 0.5, 0.25], [-1, 0, 0], [0, 0, 0]]
const options = { threshold: 0, limit: 20, touch: false }

async function golden(memory) {
  contents.forEach((content, i) => memory._insertMemory(
    'golden', content, vectors[i], 'general', 'semantic', 'user_manual',
  ))
  const scores = []
  for (const query of queries) {
    const results = await memory.searchMemories('golden', query, options)
    assert.equal(results.length, contents.length)
    scores.push(contents.map(content => results.find(row => row.content === content).vecScore))
  }
  return scores
}

function checkAddon() {
  const vector = new Float32Array([1, 0])
  const query = { text: '', vector, floor: 0.5, vectorWeight: 1 }
  const blob = Buffer.alloc(9).subarray(1)
  blob.writeFloatLE(1)
  assert.deepEqual(rankMemories(query, ['a', 'b', 'c', 'd'], [
    blob, blob.subarray(0, 7), blob.subarray(0, 4), null,
  ]), [1, 0, 0, 0])
  assert.throws(() => rankMemories(query, ['a'], []), /equal lengths/)
  assert.throws(() => findDuplicateMemory('a', vector, [], [null], 0.9, 0.6), /equal lengths/)
  assert.equal(findDuplicateMemory('a', vector, ['b'], [null], 0.9, 0.6), null)
  assert.deepEqual(findDuplicateMemory('A!', vector, ['a'], [null], 0.9, 0.6), {
    index: 0, score: 1, exact: true,
  })
}

async function checkService(memory) {
  const insert = (content, vector, layer, category, sourceKey?) => memory._insertMemory(
    'rank', content, vector, category, layer, 'user_manual', { sourceKey },
  )
  const along = vectors[0]
  const lexical = insert('Espresso recipe', vectors[1], 'semantic', 'recipes')
  const both = insert('Espresso preparation', along, 'semantic', 'recipes')
  const legacy = insert('Old entry', along, 'profile', 'general')
  memory.db.prepare('UPDATE mem0_memories SET embedding_blob = NULL, embedding_model = NULL, embedding = ? WHERE id = ?')
    .run(JSON.stringify([0.8, 0.6, 0]), legacy)

  const ranked = await memory.searchMemories('rank', 'espresso preparation', options)
  assert.deepEqual(ranked.map(row => row.id), [both, legacy, lexical])
  const filtered = await memory.searchMemories('rank', 'espresso preparation', {
    ...options, category: 'recipes', layers: ['semantic'],
  })
  assert.deepEqual(filtered.map(row => row.id), [both, lexical])
  assert.deepEqual(await memory.searchMemories('rank', 'espresso preparation', {
    ...options, category: 'recipes', layers: ['profile'],
  }), [])

  memory.db.prepare('INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, 1, 1)')
    .run(1, 'Private note', 'Unlocked note content')
  const locked = insert('Secret reference', along, 'artifact', 'private', 'note:1')
  assert.ok(memory.db.prepare('SELECT id FROM mem0_memories WHERE id = ?').get(locked))
  memory.db.prepare('UPDATE notes SET content = ? WHERE id = 1').run('FLOTA-LOCK-1:ciphertext')
  const todo = insert('Secret task annotation', along, 'artifact', 'private', 'todo:1')
  // Simulate the todo redactor changing the text before it reaches the scorer.
  const visibleText = memory._visibleMemoryText.bind(memory)
  memory._visibleMemoryText = row => row.id === todo ? 'Public task' : visibleText(row)
  const results = await memory.searchMemories('rank', 'secret', { ...options, category: 'private' })
  assert.ok(!results.some(row => row.id === locked))
  assert.deepEqual(results.map(row => [row.id, row.content, row.vecScore]), [[todo, 'Public task', 0]])

  const first = await memory.addMemory('dedup', '我喜歡喝無糖冰咖啡')
  const other = await memory.addMemory('dedup', '我喜歡去公園跑步')
  const near = await memory.addMemory('dedup', '我喜歡喝無糖冰咖啡呢')
  assert.equal(other.superseded, undefined)
  assert.equal(near.superseded, first.id)
  assert.deepEqual((await memory.searchMemories('dedup', '喜歡', options)).map(row => row.id).sort(),
    [other.id, near.id].sort())
}

async function main() {
  const manager = getInstance()
  const dbPath = path.join(process.env.HOME, 'memory-rank.sqlite')
  await manager.initialize(dbPath)
  const memory = new Mem0Service(dbPath, process.env.HOME)
  await memory.initDatabase()
  memory.initialized = true
  memory.textToVector = async text => vectors[queries.indexOf(text) % vectors.length] || vectors[0]
  try {
    const scores = await golden(memory)
    scores.forEach((row, i) => row.forEach((score, j) => {
      assert.ok(Math.abs(score - expectedScores[i][j]) <= 1e-9, `${queries[i]} / ${contents[j]}: ${score}`)
    }))
    checkAddon()
    await checkService(memory)
  } finally {
    memory.close()
    manager.close()
  }
  console.log('RESULT ok')
}

main().catch(error => { console.log('ERROR ' + error.stack); process.exitCode = 1 })
