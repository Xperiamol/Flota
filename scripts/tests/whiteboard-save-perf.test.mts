import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { build } from 'esbuild'
import { createRequire } from 'node:module'

const load = async entry => {
  const out = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent' })
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)
}
const { summarizeWhiteboard, canvasSummaryOf, canvasPreviewText } = await load('src/utils/whiteboardSummary.ts')
const { summarizeCanvas } = createRequire(import.meta.url)('../../electron/services/nativeCore')
const { createPreviewScheduler, previewDimensions, PREVIEW_MAX_EDGE } = await load('src/utils/whiteboardPreviewScheduler.ts')
const { filesNeedingSave, preserveWhiteboardFileMap } = await load('src/utils/whiteboardFileMap.ts')
const { referencesIn } = await load('src/utils/todoReferences.ts')

const board = (elements, fileMap?) => JSON.stringify({ type: 'excalidraw', elements, fileMap })

test('画布摘要：跳过已删除元素，预览取前 100 字，坏内容抛错', () => {
  const texts = Array.from({ length: 60 }, (_, i) => ({ type: 'text', text: `**节点${i}**` }))
  const summary = summarizeWhiteboard(board([{ type: 'text', text: '删掉的', isDeleted: true }, { type: 'rectangle' }, ...texts], { a: 1 }))
  assert.equal(summary.live, 61)
  assert.deepEqual(summary.fileMap, { a: 1 })
  // 与"全部清洗后拼接再截断"的结果一致
  assert.equal(canvasPreviewText({ content: board(texts) }), texts.map((_, i) => `节点${i}`).join(' ').substring(0, 100))
  assert.equal(canvasPreviewText({ content: board([{ type: 'rectangle' }]) }), '画布笔记 · 1 个元素')
  assert.equal(canvasPreviewText({ content: '{坏' }), '画布笔记')
  assert.throws(() => summarizeWhiteboard('{坏'))
})

test('主进程（Rust）和界面（JS）对同一张画布算出相同的摘要', async () => {
  const boards = [
    board([]),
    board([{ type: 'text', text: ' 标题\n第二行 ' }, { type: 'arrow', text: null }, { type: 'image' }, { type: 'text', text: '', isDeleted: false }, { type: 'ellipse', isDeleted: true }]),
    board([{ type: 'text', text: '长'.repeat(350) }, { type: 'text', text: '😀'.repeat(80) }, { type: 'text', text: '不再收录' }]),
    board(Array.from({ length: 300 }, (_, i) => ({ type: i % 3 ? 'text' : 'rectangle', text: i % 3 ? `节点 ${i}` : undefined }))),
  ]
  for (const content of boards) {
    const { fileMap, ...summary } = summarizeWhiteboard(content)
    const { words, ...native } = await summarizeCanvas(content) // words 只给搜索用
    assert.equal(typeof words, 'string')
    assert.deepEqual(native, summary)
    assert.deepEqual(canvasSummaryOf({ content: null, canvas: summary }), summary)
  }
  assert.equal(await summarizeCanvas('{坏'), null)
})

test('预览尺寸：小画布 2 倍，大画布最长边不超过上限', () => {
  assert.deepEqual(previewDimensions(400, 300), { width: 800, height: 600, scale: 2 })
  const large = previewDimensions(11400, 17400)
  assert.equal(large.height, PREVIEW_MAX_EDGE)
  assert.ok(large.width < large.height)
})

test('预览调度：停手后只导最后一版，继续画会推后，导出串行', async () => {
  const rendered = []
  let running = 0, peak = 0
  const scheduler = createPreviewScheduler({
    delay: 30,
    render: async scene => { peak = Math.max(peak, ++running); await sleep(10); running -= 1; rendered.push(scene); return scene },
    save: async () => {},
  })
  scheduler.schedule('a', 'a1')
  await sleep(15)
  scheduler.schedule('a', 'a2')
  await sleep(20)
  scheduler.postpone('a')
  await sleep(20)
  assert.deepEqual(rendered, [])
  await sleep(40)
  assert.deepEqual(rendered, ['a2'])
  scheduler.schedule('b', 'b')
  scheduler.schedule('c', 'c')
  await scheduler.flushAll()
  assert.deepEqual(rendered, ['a2', 'b', 'c'])
  assert.equal(peak, 1)
  assert.equal(scheduler.pending('b'), false)
  scheduler.postpone('nothing')
})

test('预览导出失败不影响后面的导出', async () => {
  const saved = []
  const scheduler = createPreviewScheduler({ delay: 5, render: async scene => { if (scene === 'bad') throw new Error('x'); return scene }, save: async key => saved.push(key) })
  const warn = console.warn
  console.warn = () => {}
  try {
    scheduler.schedule('1', 'bad')
    scheduler.schedule('2', 'good')
    await scheduler.flushAll()
  } finally { console.warn = warn }
  assert.deepEqual(saved, ['2'])
})

test('只重传没落盘过或已不被引用的图片，合并结果与全量保存一致', () => {
  const files = { kept: { dataURL: 'k' }, fresh: { dataURL: 'f' }, undone: { dataURL: 'u' } }
  const previous = board([], { kept: { fileName: 'k.png' } })
  const saved = new Set(['kept', 'undone'])
  // undone 曾经存过，但上一版已不引用它（可能已被清理），必须重新写
  assert.deepEqual(Object.keys(filesNeedingSave(files, saved, previous)).sort(), ['fresh', 'undone'])
  assert.deepEqual(Object.keys(filesNeedingSave(files, new Set(), previous)).length, 3)
  assert.deepEqual(filesNeedingSave(files, saved, '{坏'), files)
  const elements = ['kept', 'fresh'].map(fileId => ({ type: 'image', fileId }))
  assert.deepEqual(preserveWhiteboardFileMap(elements, { fresh: { fileName: 'f.png' } }, previous),
    { kept: { fileName: 'k.png' }, fresh: { fileName: 'f.png' } })
})

test('链接预检不改变结果', () => {
  assert.equal(referencesIn('没有链接的长文 `code`', 'todo').size, 0)
  assert.deepEqual([...referencesIn('看 [任务](app://todo/abc) 和 `[假的](app://todo/no)`', 'todo')], ['abc'])
  assert.equal(referencesIn(null, 'note').size, 0)
})
