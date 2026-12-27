const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const golden = require('./obsidian-text-golden.json')
const ObsidianImporter = require('../../electron/services/importers/ObsidianImporter')

const examples = [
  ['lf.md', '---\ntitle: "题目"\ncategory: project\ncreated: 2024-02-29\nmodified: 2024-03-01\n---\n\n# 后备\n正文 #中文'],
  ['crlf.md', '---\r\ntags: [#甲, english, #甲, "quoted", ]\r\naliases:\r\n  - 第一\r\n  - second\r\n---\r\n# 标题\r\n#甲 #中文-1 #a/b #😀\r\n'],
  ['empty.md', '---\n\n---\n\n# 如果有空行'],
  ['empty.md', '---\n---\n# 紧邻分隔线'],
  ['missing.md', '---\ntitle: 未闭合\n---'],
  ['bom.md', '\uFEFF---\ntitle: BOM blocks frontmatter\n---\n'],
  ['duplicate.md', '---\ntags:\n  - #first\ntags:\n  - second\naliases: [single, raw: value]\ntitle: [a, b]\n__proto__: ignored\n---\n# 蓝'],
  ['quoting.md', '---\n: ignored\n empty : "\nsingle: \x27\nurls: https://example.test/a:b\nlist: "[]"\ntags: #one, two\n---\n#one #中文标签 #𠀀 #龥 #龦 #tag_2-a'],
  ['fallback/名字.note.md', '## 二级\r不是标题'],
  ['heading.md', '# \r\n多行标题\u2028# 下一个'],
  ['spaces.md', '# \n## 第二行'],
  ['tags.md', '#标签 #all #all #under_score #t-ag #x/y'],
  ['links.md', '[[笔记]] [[../子/页#标题|演示]] [[#纯标题]] [[no|]] ![[pic.png|300]] ![[other.pdf]] [[multi\nline]] [[link#head]]'],
  ['code.md', '\x60\x60\x60md\n[[inside]] #代码 ![[assets/A.PNG]]\n\x60\x60\x60\n\x60[[inline]]\x60'],
  ['attachments.md', '![[ ../assets/图.png#x|200 ]] ![[same.jpg]] ![[same.jpg]] ![[.png]] ![[file.tar.gz]] ![[A.PNG/]] ![[https://host/p.png]]'],
  ['markdown.md', '![a](<../assets/a b.JPG>) ![b](../%E5%9B%BE.png "t") ![c](../bad%zz.png) ![d](../encoded%2Ffile.png) ![e](../%F0%28%8C%BC.png) ![f](../p%20x.png)'],
  ['remote.md', '![x](HTTPS://host/a.png) ![x](//cdn/a.png) ![x](data:image/png) ![x](Images/a.png) ![x](./images/a.png) ![x](<C:\\pics\\a.png>)'],
  ['mixed.md', '![first](early.png) ![[late.png]] ![empty]() ![x](\uFEFFa.png\uFEFF) ![x](file.png \'title\') ![x](p.png#anchor)'],
  ['nested.md', '![[skip [[inner]] ![[[triple]] [![x](http://a.test/p.png)](../x) [[\r\n]]'],
]

;(async () => {
  const importer = new ObsidianImporter({}, {})
  const configs = [{}, { convertWikiLinks: false }, { imageExtensions: ['.jpg', '', '.webp'] }]
  for (const [index, config] of configs.entries()) {
    importer.updateConfig(config)
    const files = examples.map(([filePath, text]) => ({ text, filePath }))
    const actual = await importer.parseTexts(files, true)
    assert.deepEqual(actual.map(note => ({ ...note, frontMatter: note.frontMatter ?? null })), golden[index])
  }

  const file = path.join(os.homedir(), 'nonexistent.md')
  importer.updateConfig({ preserveFrontMatter: false })
  const note = await importer.parseFile(examples[0][1], file)
  assert.equal(note.category, 'project')
  assert.equal(note.created_at, '2024-02-29')
  assert.equal(note.updated_at, '2024-03-01')
  assert.equal(note.metadata.frontMatter, null)
  const vault = await fs.mkdtemp(path.join(os.tmpdir(), 'flota-obsidian-'))
  try {
    const subfolder = path.join(vault, 'project')
    await fs.mkdir(subfolder)
    await fs.writeFile(path.join(vault, '图.png'), 'attachment fixture')
    const files = Array.from({ length: 34 }, (_, index) => path.join(subfolder, `${index}.md`))
    await Promise.all(files.slice(1).map(file => fs.writeFile(file, '# 批量\n![[../图.png|320]]')))
    const saved = []
    let copies = 0
    const batchImporter = new ObsidianImporter(
      { createNote: async note => ({ success: true, data: { id: saved.push(note) } }) },
      { saveImageFromPath: async source => {
        assert.equal(source, path.join(vault, '图.png'))
        copies++
        return 'images/copied.png'
      } }
    )
    // Include a file that disappeared after the scan.
    batchImporter.scanFolder = async () => files
    batchImporter.on('error', () => {})
    const batches = []
    const parse = batchImporter.parseTexts.bind(batchImporter)
    batchImporter.parseTexts = (files, attachments) => {
      batches.push(files.length)
      return parse(files, attachments)
    }
    const result = await batchImporter.import({ folderPath: vault })
    assert.deepEqual(batches, [31, 2])
    assert.equal(result.data.errorCount, 1)
    assert.equal(result.data.successCount, 33)
    assert.deepEqual(result.data.results.map(row => row.filePath), files)
    assert.equal(copies, 1)
    assert.ok(saved.every(note => note.category === 'project' && note.created_at && note.updated_at &&
      note.content === '# 批量\n![图](images/copied.png)'))
  } finally {
    await fs.rm(vault, { recursive: true, force: true })
  }
  console.log('RESULT Obsidian text parity ok')
})().catch(error => {
  console.error('ERROR', error.stack)
  process.exitCode = 1
})
