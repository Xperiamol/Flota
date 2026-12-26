// 从文件导入笔记：多行 CSV 不拆散、画布还是画布，内容和时间与文件里一致
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const print = console.log.bind(console)
console.log = () => {}

;(async () => {
  const manager = require('../../electron/dao/DatabaseManager').getInstance()
  await manager.initialize()
  const db = manager.getDatabase()
  const NoteService = require('../../electron/services/NoteService')
  const DataImportService = require('../../electron/services/DataImportService')
  const service = new DataImportService(new NoteService(), {}, {})
  const dir = fs.mkdtempSync(path.join(os.homedir(), 'import-'))
  const load = async (name, text) => {
    db.prepare('DELETE FROM notes').run()
    const filePath = path.join(dir, name)
    fs.writeFileSync(filePath, text)
    const result = await service.importNotes({ filePath })
    return { result, notes: db.prepare('SELECT title, content, tags, category, note_type, created_at FROM notes ORDER BY id').all() }
  }

  // 随机内容，偏向换行、引号、逗号和表情
  let seed = 7
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n
  const parts = ['\n', '\r\n', '"', '""', ',', ' ', '好', 'a', '😀', '\t', '标题', '\u2028']
  const text = () => `始${Array.from({ length: random(30) }, () => parts[random(parts.length)]).join('')}末`
  const written = Array.from({ length: 300 }, () => ({
    title: text(), content: text(), tags: '工作,会议', category: 'default', created_at: '2025-03-04T05:06:07.000Z', updated_at: '2025-03-05T05:06:07.000Z'
  }))
  const csv = await load('notes.csv', `\ufeff${service.convertToCSV(written)}`)
  assert.equal(csv.result.data.successCount, written.length)
  assert.deepEqual(csv.notes.map(({ title, content }) => ({ title, content })), written.map(({ title, content }) => ({ title, content })))
  assert.ok(csv.notes.every((note) => note.tags === '工作,会议' && note.created_at.startsWith('2025-03-04')))

  const broken = await load('broken.csv', 'title,content\n甲,"没有结尾')
  assert.equal(broken.result.success, false)
  assert.match(broken.result.error, /第 2 行的引号没有闭合/)
  assert.equal(broken.notes.length, 0)

  const content = JSON.stringify({ type: 'excalidraw', elements: [] })
  const json = await load('notes.json', JSON.stringify({ notes: [{ title: '画布', content, note_type: 'whiteboard' }, { title: '普通', content: '正文', tags: ['甲', '乙'] }] }))
  assert.deepEqual(json.notes.map((note) => note.note_type), ['whiteboard', 'markdown'])
  assert.equal(json.notes[1].tags, '甲,乙')

  print('RESULT note import ok')
  process.exit(0)
})().catch((error) => {
  print('ERROR', error.stack)
  process.exit(1)
})
