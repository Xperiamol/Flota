// 导出到 Obsidian：一篇不少，图片、录音、画布里的图和笔记互链都能在库里打开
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
  const { getUserDataPath } = require('../../electron/utils/userDataPath')
  const ImageService = require('../../electron/services/ImageService')
  const NoteService = require('../../electron/services/NoteService')
  const DataImportService = require('../../electron/services/DataImportService')
  const service = new DataImportService(new NoteService(), {}, new ImageService())
  db.prepare('DELETE FROM notes').run()

  const root = getUserDataPath()
  const put = (name, bytes) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), bytes)
  }
  put('images/pic a.png', 'png-bytes')
  put('audio/voice.m4a', 'audio-bytes')
  put('images/whiteboard/shape.png', 'shape-bytes')
  put('secret.txt', 'secret')

  const notes = new NoteService()
  const create = async (note) => (await notes.createNote(note)).data
  for (let i = 0; i < 120; i += 1) await create({ title: `笔记 ${i}`, content: `正文 ${i}` })
  const target = await create({ title: '目标/笔记', content: '被链接的' })
  await create({
    title: '带附件',
    content: [
      '![图](app://images/pic%20a.png)', '[录音](app://audio/voice.m4a)',
      `见 [目标](app://note/${target.sync_id || target.id})`, '[官网](https://example.com)',
      '[偷看](app://images/../secret.txt)', '[不在了](app://note/missing)',
    ].join('\n\n'),
  })
  await create({
    title: '画布', note_type: 'whiteboard',
    content: JSON.stringify({ type: 'excalidraw', elements: [{ id: 'a', type: 'image', fileId: 'f1' }], fileMap: { f1: { fileName: 'shape.png', mimeType: 'image/png' } } }),
  })

  const vault = fs.mkdtempSync(path.join(os.homedir(), 'vault-'))
  const result = await service.exportToObsidian({ exportPath: vault, filters: {} })
  assert.equal(result.success, true, result.error)
  assert.deepEqual(result.data.errors, [])
  assert.equal(result.data.totalNotes, 123)
  assert.equal(fs.readdirSync(vault).filter((name) => name.endsWith('.md')).length, 123)

  const text = fs.readFileSync(path.join(vault, '带附件.md'), 'utf8')
  const attachment = (name) => fs.readFileSync(path.join(vault, 'attachments', name), 'utf8')
  assert.ok(text.includes('![[pic a.png]]'), text)
  assert.equal(attachment('pic a.png'), 'png-bytes')
  assert.ok(text.includes('![[voice.m4a]]'), text)
  assert.equal(attachment('voice.m4a'), 'audio-bytes')
  const [, linked] = text.match(/见 \[\[(.+?)\|目标\]\]/) || []
  assert.ok(linked && fs.existsSync(path.join(vault, `${linked}.md`)), text)
  assert.ok(text.includes('[官网](https://example.com)'))
  assert.ok(!fs.existsSync(path.join(vault, 'attachments', 'secret.txt')))
  assert.ok(text.includes('不在了') && !text.includes('[[app://'), text)

  const canvas = JSON.parse(attachment('画布.excalidraw'))
  assert.equal(canvas.files.f1.dataURL, `data:image/png;base64,${Buffer.from('shape-bytes').toString('base64')}`)

  print('RESULT obsidian export ok')
  process.exit(0)
})().catch((error) => { console.error(error); process.exit(1) })
