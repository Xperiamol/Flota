import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const testDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(testDir, '../..')
const lazyLibraryUrl = pathToFileURL(path.join(rootDir, 'src/plugins/createLazyLibrary.mjs')).href
const { createLazyLibrary } = await import(lazyLibraryUrl)
const budgetScriptUrl = pathToFileURL(path.join(rootDir, 'scripts/check-startup-budget.cjs')).href
const { collectInitialScripts } = await import(budgetScriptUrl)

test('createLazyLibrary shares concurrent loads', async () => {
  let calls = 0
  const library = createLazyLibrary(async () => {
    calls += 1
    return { icon: true }
  })
  const a = library.ensure()
  const b = library.ensure()
  assert.strictEqual(a, b)
  assert.deepEqual(await a, { icon: true })
  assert.strictEqual(calls, 1)
  assert.deepEqual(await library.ensure(), { icon: true })
})

test('createLazyLibrary retries after failure', async () => {
  let calls = 0
  const library = createLazyLibrary(async () => {
    calls += 1
    if (calls === 1) throw new Error('load failed')
    return 'ok'
  })
  await assert.rejects(library.ensure(), /load failed/)
  assert.equal(await library.ensure(), 'ok')
  assert.equal(calls, 2)
})

test('createLazyLibrary notifies subscribers once and supports unsubscribe', async () => {
  const library = createLazyLibrary(async () => 'loaded')
  let calls = 0
  const unsubscribe = library.subscribe(() => { calls += 1 })
  await library.ensure()
  await library.ensure()
  assert.equal(calls, 1)
  unsubscribe()
  await library.ensure()
  assert.equal(calls, 1)
})

test('createLazyLibrary isolates subscriber exceptions', async () => {
  const library = createLazyLibrary(async () => 'value')
  let goodCalls = 0
  library.subscribe(() => { throw new Error('bad listener') })
  library.subscribe(() => { goodCalls += 1 })
  assert.equal(await library.ensure(), 'value')
  assert.equal(goodCalls, 1)
})

test('collectInitialScripts includes scripts and modulepreloads without css or duplicates', () => {
  const html = `
    <script type="module" src="./assets/index.js"></script>
    <script src="/assets/shared.js"></script>
    <link rel="modulepreload" href="./assets/shared.js">
    <link href="./assets/other.js" rel="modulepreload">
    <link rel="stylesheet" href="./assets/style.css">
  `
  assert.deepEqual(
    collectInitialScripts(html),
    ['assets/index.js', 'assets/shared.js', 'assets/other.js']
  )
})

test('source guard forbids wildcard icon imports outside the plugin library', () => {
  const srcDir = path.join(rootDir, 'src')
  const violations = []
  const scan = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) scan(fullPath)
      else if (/\.(?:js|jsx|mjs)$/.test(entry.name)) {
        const relative = path.relative(rootDir, fullPath).replaceAll(path.sep, '/')
        if (relative === 'src/plugins/pluginIconLibrary.js') continue
        const text = fs.readFileSync(fullPath, 'utf8')
        if (/import\s+\*\s+as\s+\w+[^\n]*(?:AppIcons|@mui\/icons-material)/m.test(text)) {
          violations.push(relative)
        }
      }
    }
  }
  scan(srcDir)
  assert.deepEqual(violations, [])
})
