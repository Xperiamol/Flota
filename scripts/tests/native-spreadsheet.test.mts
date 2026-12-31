// 表格转换：Rust 与 SheetJS 逐字对照。null 表示交给 SheetJS，常见样本不允许出现
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const AdmZip = require('adm-zip')
const XLSX = require('xlsx')
const { markdownTable, escapeInline } = require('../../electron/services/documents/textUtils')
const { spreadsheetToMarkdown } = require('../../electron/services/nativeCore')

function legacy(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true, sheetRows: 5001 })
  const sections = []
  const notes = []
  let cells = 0
  workbook.SheetNames.forEach((name, index) => {
    if (workbook.Workbook?.Sheets?.[index]?.Hidden) { notes.push(`隐藏工作表「${name}」未显示`); return }
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false })
    if (!rows.length) return
    let shown = rows.slice(0, 5000)
    const width = Math.max(...shown.map(row => row.length), 1)
    if (cells + shown.length * width > 200000) shown = shown.slice(0, Math.max(1, Math.floor((200000 - cells) / width)))
    cells += shown.length * width
    const table = markdownTable(shown)
    if (!table) return
    const truncated = shown.length < rows.length ? `\n\n> 共 ${rows.length} 行，只显示前 ${shown.length} 行` : ''
    sections.push(`${workbook.SheetNames.length > 1 ? `## ${escapeInline(name)}\n\n` : ''}${table}${truncated}`)
  })
  if (!sections.length) throw new Error('表格里没有内容')
  return [...sections, ...notes.map(note => `> ${note}`)].join('\n\n')
}

const outcome = async run => { try { return await run() } catch (error) { return `错误：${error.message}` } }
/** 对照一个文件，返回 Rust 有没有处理 */
async function same(buffer, label, { supported }: { supported?: boolean } = {}) {
  const actual = await outcome(() => spreadsheetToMarkdown(buffer))
  if (supported !== undefined) assert.equal(actual !== null, supported, `${label} 是否由 Rust 处理`)
  if (actual === null) return false
  assert.equal(actual, await outcome(() => legacy(buffer)), label)
  return true
}

const zip = (entries: Record<string, string>) => {
  const archive = new AdmZip()
  for (const [name, content] of Object.entries(entries)) archive.addFile(name, Buffer.from(content))
  return archive.toBuffer()
}
const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
/** 手写的 xlsx：sheets 是 [名字, sheetData 内容, { state, dimension, after }] */
type Sheet = [name: string, data: string, options?: { state?: string; dimension?: string; after?: string }]
const xlsx = ({ sheets, formats = [], strings, workbookPr = '', extra = {} }: {
  sheets: Sheet[], formats?: (string | number)[], strings?: string, workbookPr?: string, extra?: Record<string, string>
}) => zip({
  '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="${PACKAGE}/content-types"><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${strings ? `<Override PartName="/xl/sharedStrings.xml" ContentType="${TYPE}.sharedStrings+xml"/>` : ''}</Types>`,
  'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns="${MAIN}" xmlns:r="${REL}">${workbookPr}<sheets>${sheets.map(([name, , options = {}], index) => `<sheet name="${escape(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"${options.state ? ` state="${options.state}"` : ''}/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}</Relationships>`,
  'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts count="${formats.length}">${formats.map((code, index) => typeof code === 'number' ? '' : `<numFmt numFmtId="${164 + index}" formatCode="${escape(code)}"/>`).join('')}</numFmts><cellXfs><xf numFmtId="0"/>${formats.map((code, index) => `<xf numFmtId="${typeof code === 'number' ? code : 164 + index}" applyNumberFormat="1"/>`).join('')}</cellXfs></styleSheet>`,
  ...(strings ? { 'xl/sharedStrings.xml': `<sst xmlns="${MAIN}">${strings}</sst>` } : {}),
  ...Object.fromEntries(sheets.map(([, data, options = {}], index) => [`xl/worksheets/sheet${index + 1}.xml`,
    `<worksheet xmlns="${MAIN}">${options.dimension ? `<dimension ref="${options.dimension}"/>` : ''}<sheetData>${data}</sheetData>${options.after || ''}</worksheet>`])),
  ...extra,
})
const column = XLSX.utils.encode_col

const numbers = [0, 1, -1, 5, 9, 12, 60, 61, 99, 100, 999, 1000, 1234, -1234, 12345, 1234567, 123456789, 1e10, 12345678901, 123456789012, 1e15, 1e21, -1e21,
  0.1, 0.5, -0.5, 1.5, 2.5, -2.5, 0.05, 0.005, 1.005, 0.125, 0.045, 0.995, 9.995, 99.995, 999.9999, 0.333333333, 2 / 3, 3.14159265358979, 1234.5, 1234.567, -1234.567, 1e-5, 1.5e-7, 0.0001234, 0.00012345678901, 1234567.891,
  44197, 44197.5, 45292.999988426, 45292.75, 59.5, 60.5, 0.999999, 43831.0416666667, 2958465, 2958466, 0.0416666667, 1.25, 366.123456, 10000000000.5, 99999999999.5, 0.99999999999]
const formats = ['General', '0', '0.0', '0.00', '0.000', '#,##0', '#,##0.0', '#,##0.00', '#,##0.000', '0%', '0.0%', '0.00%', '#', '#.##', '#.0', '0.##', '00000', '000.00', '#,###', '#,###.00', '0.00E+00', '0.0E+0', '##0.0E+0', '0E-0',
  '# ?/?', '# ??/??', '# ?/8', '# ??/16', '?/?', '¥#,##0.00', '"¥"#,##0.00', '[$¥-804]#,##0.00', '[$€-407] #,##0.00', '[$-804]0', '$#,##0', '$ #,##0.00', '#,##0.00;[Red]-#,##0.00', '#,##0;(#,##0)', '0.00_);(0.00)', '0.00_);[Red]\\(0.00\\)',
  '_ * #,##0.00_ ;_ * \\-#,##0.00_ ;_ * "-"??_ ;_ @_ ', '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-', '0;-0;;@', '0;;', ';;;', '"第"0"名"', '0"元"', '0.0"万"', '#,##0,', '#,##0,,"M"', '0.0,', '[>=100]0;[<0]"负"0;0.00', '[Red][<60]0;0', '[=1]"是";[=0]"否";0',
  '000-0000-0000', '0000-00-00', '(###) ###-####', '@', '"文字："@', 'General"元"', '0;General', '-0', '+0;-0;0', '0 0', '0.0 0', '#" "??/??', '00,000.00', '#,##0.00 "USD"',
  'yyyy-mm-dd', 'yyyy/m/d', 'yyyy"年"m"月"d"日"', '[$-804]yyyy"年"m"月"d"日"', 'm"月"d"日"', 'yyyy-mm-dd hh:mm:ss', 'yyyy-mm-dd hh:mm', 'hh:mm', 'h:mm', 'hh:mm:ss', 'h:mm:ss AM/PM', 'h:mm AM/PM', '上午/下午h"时"mm"分"', '[$-F400]h:mm:ss AM/PM', '[$-F800]dddd, mmmm dd, yyyy',
  '[h]:mm', '[h]:mm:ss', '[mm]:ss', '[ss]', '[s].00', 'mm:ss', 'mm:ss.0', 'mm:ss.00', 'hh:mm:ss.000', 'd-mmm-yy', 'd-mmm', 'mmm-yy', 'mmmm', 'mmmmm', 'ddd', 'dddd', 'yy', 'yyyy', 'e', 'dd/mm/yyyy', 'dd.mm.yyyy', 'd.m', 'aaaa', 'm/d/yy h:mm', 'h', 'm', 's', 'ss.0', 'A/P h', 'B1yyyy', 'gge"年"']

const sheetOf = (style, values) => values.map((value, index) => `<row r="${index + 1}"><c r="A${index + 1}" s="${style}"><v>${value}</v></c><c r="B${index + 1}" t="inlineStr"><is><t>#</t></is></c></row>`).join('')

test('数字格式：常用写法 × 边界数值，1900 与 1904 日期', async context => {
  const builtins = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 32, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 55, 56, 58, 60, 100]
  const missed = new Set()
  let cells = 0
  for (const format of [...builtins, ...formats]) for (const workbookPr of ['', '<workbookPr date1904="1"/>']) {
    for (const value of numbers) {
      cells++
      if (!await same(xlsx({ sheets: [['S', sheetOf(1, [value])]], formats: [format], workbookPr }), `${format} ← ${value} ${workbookPr}`)) missed.add(format)
    }
  }
  context.diagnostic(`${cells} 格；至少一个数值交给 SheetJS 的格式：${[...missed].join('  ') || '无'}`)
})

test('随机拼出的格式与随机数值', async context => {
  let seed = 0x7a31
  const pick = list => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return list[(seed >>> 8) % list.length] }
  const parts = ['0', '#', '#,##0', '.00', '.0', '0.0#', '?', '/', ' ', '%', 'E+00', '"元"', '\\-', '-', '(', ')', '_ ', '* ', ';', '@', 'yyyy', 'mm', 'm', 'd', 'hh', 'h', 'ss', ':', '.000', 'AM/PM', '[h]', '[Red]', '[>5]', '[$¥-804]', ',', '1', 'General']
  let handled = 0
  for (let round = 0; round < 6000; round++) {
    const format = Array.from({ length: 1 + round % 6 }, () => pick(parts)).join('')
    const value = pick([...numbers, (seed % 1e9) / pick([1, 7, 100, 1e4, 1e9]), -(seed % 1e7) / 100])
    if (await same(xlsx({ sheets: [['S', sheetOf(1, [value])]], formats: [format] }), `${format} ← ${value}`)) handled++
  }
  context.diagnostic(`6000 个里 Rust 处理 ${handled} 个，其余交给 SheetJS`)
})

test('常规格式：随机数值', async () => {
  const values = [...numbers]
  let seed = 99991
  for (let index = 0; index < 4900; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    values.push((index % 2 ? -1 : 1) * (seed / 2 ** 32) * 10 ** (index % 36 - 15), Number(((seed % 1e7) / 1000).toFixed(index % 4)))
  }
  for (let from = 0; from < values.length; from += 4900) await same(xlsx({ sheets: [['S', sheetOf(0, values.slice(from, from + 4900))]] }), '常规', { supported: true })
})

test('xlsx 单元格：类型、转义、公式缓存值、错误值、富文本、缺行号列号、隐藏表、合并单元格', async () => {
  const strings = '<si><t>普通</t></si><si><t xml:space="preserve"> 前后空格 </t></si><si><r><t>富</t></r><r><rPr><b/></rPr><t xml:space="preserve"> 文本</t></r><rPh sb="0" eb="1"><t>注音</t></rPh></si><si><t>a&lt;b&gt;&amp;|\\&#10;换_x000D_行</t></si><si><t/></si><si><t></t></si><si><t>多行\r\n文字</t></si>'
  const data = `<row r="2" spans="1:9"><c r="B2" t="s"><v>0</v></c><c r="C2" t="s"><v>1</v></c><c r="D2" t="s"><v>2</v></c><c r="E2" t="s"><v>3</v></c><c r="F2" t="s"><v>4</v></c><c r="G2" t="s"><v>5</v></c><c r="H2" t="s"><v>6</v></c></row>
    <row r="3"/><row r="4"><c r="B4"><f>1+1</f><v>2</v></c><c r="C4" t="str"><f>"x"&amp;"y"</f><v>x&amp;amp;y 中文</v></c><c r="D4" t="b"><v>1</v></c><c r="E4" t="b"><v>0</v></c><c r="F4" t="e"><v>#DIV/0!</v></c><c r="G4" t="e"><v>#NULL!</v></c><c r="H4"><f>A1</f></c><c r="I4" s="1"/></row>
    <row r="5"><c r="B5" t="e"><v>#N/A</v></c></row><row r="6"><c r="B6" t="str"><v></v></c></row><row><c><v>7</v></c><c t="inlineStr"><is><t>行内</t></is></c></row><row r="20"><c r="B20" t="s" s="2"><v>0</v></c><c r="C20" s="1"><v>45292</v></c><c r="D20" t="b" s="2"><v>1</v></c></row>`
  const formats = ['yyyy-mm-dd', '0;0;0;"["@"]"']
  for (const dimension of [undefined, 'A1:I20', 'B2:D4', 'A1', 'C1:XFD1048576', 'A1:A1']) {
    await same(xlsx({ strings, formats, sheets: [['一 & <二>', data, { dimension, after: '<mergeCells count="1"><mergeCell ref="B2:C3"/></mergeCells>' }], ['藏', data, { state: 'hidden' }], ['深藏', '', { state: 'veryHidden' }], ['空', '']] }), String(dimension), { supported: true })
  }
  await same(xlsx({ sheets: [['空', '']] }), '空表', { supported: true })
  await same(xlsx({ sheets: [['空白', '<row r="1"><c r="A1" t="str"><v> </v></c></row>']] }), '只有空白', { supported: true })
})

test('行数和单元格数上限', async () => {
  const rows = (count, width, from = 1) => Array.from({ length: count }, (_, row) => `<row r="${row + from}">${Array.from({ length: width }, (_, at) => `<c r="${column(at)}${row + from}"><v>${row * at}</v></c>`).join('')}</row>`).join('')
  for (const [count, width, from] of [[4999, 2], [5000, 2], [5001, 2], [5300, 3], [3000, 90], [10, 2, 4998], [10, 2, 6000]]) {
    for (const dimension of [undefined, `A1:${column(width - 1)}${count + (from || 1) - 1}`]) {
      await same(xlsx({ sheets: [['大', rows(count, width, from), { dimension }], ['小', rows(3, 3)]] }), `${count}×${width}`, { supported: true })
    }
  }
})

test('没对照过的写法交给 SheetJS，损坏的文件不崩溃', async () => {
  const cell = '<row r="1"><c r="A1"><v>1</v></c></row>'
  await same(xlsx({ sheets: [['S', '<row r="1"><c r="A1" t="d"><v>2024-01-01</v></c></row>']] }), 'ISO 日期', { supported: false })
  await same(xlsx({ sheets: [['S', '<row r="1"><c r="A1" t="inlineStr"><is><t>&#x1F600;</t></is></c></row>']] }), '表情引用', { supported: false })
  await same(xlsx({ sheets: [['S', cell], ['S', cell]] }), '重名', { supported: false })
  const good = xlsx({ sheets: [['S', cell]] })
  for (const size of [0, 1, 4, 100, good.length - 30]) await same(good.subarray(0, size), `截断到 ${size}`, { supported: false })
})

const aoa = [['日期', '金额', '占比', '备注', '布尔'], [new Date(Date.UTC(2024, 1, 29)), 1234.5, 0.256, 'a|b <c>', true], [new Date(Date.UTC(2023, 11, 31, 13, 5, 9)), -9876543.21, 1.5, '多行\n文字', false], [], [null, null, null, '尾']]
test('SheetJS 写出的 xlsx / xlsm / ods', async () => {
  const sheet = XLSX.utils.aoa_to_sheet(aoa, { cellDates: false, UTC: true, dateNF: 'yyyy-mm-dd hh:mm' })
  for (const [ref, z] of [['B2', '#,##0.00'], ['B3', '#,##0.00;[Red]-#,##0.00'], ['C2', '0.0%'], ['C3', '0%']]) sheet[ref].z = z
  sheet['!merges'] = [XLSX.utils.decode_range('D3:E3')]
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, '数据')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[1, , 3], [], [, 'x']], { origin: 'C5' }), '偏移')
  for (const bookType of ['xlsx', 'xlsm', 'ods']) for (const bookSST of [false, true]) {
    await same(XLSX.write(book, { type: 'buffer', bookType, bookSST }), bookType, { supported: true })
  }
})

const ods = body => zip({
  mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
  'META-INF/manifest.xml': '<?xml version="1.0"?><manifest:manifest xmlns:manifest="m"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/></manifest:manifest>',
  'styles.xml': '<?xml version="1.0"?><office:document-styles xmlns:office="o"/>',
  'content.xml': `<?xml version="1.0"?><office:document-content xmlns:office="o" xmlns:table="t" xmlns:text="x"><office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>`,
})
test('ods：重复行列、合并、空格与换行标签、批注、错误值、隐藏表、空段落', async () => {
  const text = (value, attrs = '') => `<table:table-cell office:value-type="string"${attrs}><text:p>${value}</text:p></table:table-cell>`
  const body = `<table:table table:name="甲 &amp; 乙"><table:table-column/><table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="3"/></table:table-row>
    <table:table-row><table:table-cell/>${text('  两<text:s/>个 <text:s text:c="3"/>空格 ')}${text('甲</text:p><text:p>乙<text:line-break/>丙<text:tab/>丁')}${text('重复', ' table:number-columns-repeated="3"')}</table:table-row>
    <table:table-row table:number-rows-repeated="3"><table:table-cell/><table:table-cell office:value-type="float" office:value="1234.5"><text:p>1,234.50</text:p></table:table-cell><table:table-cell office:value-type="percentage" office:value="0.5"><text:p>50%</text:p></table:table-cell><table:table-cell office:value-type="date" office:date-value="2024-02-29"><text:p>2024年2月29日</text:p></table:table-cell><table:table-cell office:value-type="time" office:time-value="PT12H30M00S"><text:p>12:30</text:p></table:table-cell><table:table-cell office:value-type="boolean" office:boolean-value="true"><text:p>TRUE</text:p></table:table-cell></table:table-row>
    <table:table-row><table:table-cell table:number-columns-spanned="2" office:value-type="string"><text:p>合并</text:p></table:table-cell><table:covered-table-cell/><table:table-cell office:value-type="string" calcext:value-type="error"><text:p>#DIV/0!</text:p></table:table-cell><table:table-cell office:value-type="string"><office:annotation><dc:creator>我</dc:creator><text:p>批注</text:p></office:annotation><text:p>正文&lt;</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p></text:p></table:table-cell><table:table-cell office:value-type="string" office:string-value="属性值"><text:p>段落</text:p></table:table-cell></table:table-row>
    <table:table-row table:number-rows-repeated="1048000"><table:table-cell table:number-columns-repeated="16384"/></table:table-row></table:table>
    <table:table table:name="空"><table:table-row><table:table-cell/></table:table-row></table:table>`
  await same(ods(body), 'ods', { supported: true })
  await same(ods(`<table:table table:name="长"><table:table-row table:number-rows-repeated="6000">${text('x')}</table:table-row></table:table>`), '重复 6000 行', { supported: true })
  await same(ods('<table:table table:name="格式"><table:table-row><table:table-cell office:value-type="float" office:value="5"/><table:table-cell office:value-type="float" office:value="5"></table:table-cell></table:table-row></table:table>'), '没有显示文字', { supported: false })
})

test('扩展信息里的 x15:workbookPr 不影响 1904 日期', async () => {
  const buffer = xlsx({ sheets: [['表', '<row r="1"><c r="A1" s="1"><v>42735</v></c></row>']], formats: ['yyyy-mm-dd'],
    workbookPr: '<workbookPr date1904="true"/><extLst><ext><x15:workbookPr xmlns:x15="urn:x" chartTrackingRefBase="1"/></ext></extLst>' })
  await same(buffer, '1904', { supported: true })
  assert.match(await spreadsheetToMarkdown(buffer), /2021-01-01/)
})
