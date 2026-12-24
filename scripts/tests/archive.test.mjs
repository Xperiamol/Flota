import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const AdmZip = require('adm-zip')
const addonPath = fileURLToPath(new URL('../../electron/native/flota_core.node', import.meta.url))
const skip = existsSync(addonPath) ? false : 'Native addon is missing. Run npm run build:native.'
const servicePath = require.resolve('../../electron/services/archive.js')
const report = '附件/报告 最终版.pdf'

function loadArchive(disableNative) {
  const previous = process.env.FLOTA_DISABLE_NATIVE
  if (disableNative) process.env.FLOTA_DISABLE_NATIVE = '1'
  else delete process.env.FLOTA_DISABLE_NATIVE
  delete require.cache[servicePath]
  try {
    return require(servicePath)
  } finally {
    if (previous === undefined) delete process.env.FLOTA_DISABLE_NATIVE
    else process.env.FLOTA_DISABLE_NATIVE = previous
  }
}

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'flota-archive-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

for (const native of [false, true]) {
  const backend = native ? 'native' : 'adm-zip fallback'
  const options = { skip: native && skip }
  test(`${backend} round trips both source types and extracts selected entries`, options, async t => {
    const { writeZip, listZip, extractZip, nativeAvailable } = loadArchive(!native)
    assert.equal(nativeAvailable, native)
    const dir = await tempDir(t)
    const source = join(dir, 'source.txt')
    const zip = join(dir, 'test.zip')
    const out = join(dir, 'output')
    const data = Buffer.from([0, 1, 2, 255])
    await writeFile(source, 'report')
    await writeZip(zip, [
      { name: report, path: source },
      { name: 'missing.txt', path: join(dir, 'missing') },
      { name: 'bytes.bin', data },
    ])
    assert.deepEqual(await listZip(zip), [report, 'bytes.bin'])
    await extractZip(zip, [report], out)
    assert.equal(await readFile(join(out, report), 'utf8'), 'report')
    assert.equal(existsSync(join(out, 'bytes.bin')), false)
    await extractZip(zip, ['bytes.bin'], out)
    assert.deepEqual(await readFile(join(out, 'bytes.bin')), data)
  })

  test(`${backend} overwrites a leftover partial file and follows a linked folder`, options, async t => {
    const { writeZip, extractZip } = loadArchive(!native)
    const dir = await tempDir(t)
    const zip = join(dir, 'test.zip')
    await writeFile(zip + '.part', '上次崩溃留下的半截文件')
    await writeZip(zip, [{ name: 'images/a.txt', data: Buffer.from('a') }])
    assert.equal(existsSync(zip + '.part'), false)
    const out = join(dir, 'output')
    const elsewhere = join(dir, 'elsewhere')
    await mkdir(out)
    await mkdir(elsewhere)
    await symlink(elsewhere, join(out, 'images'), 'junction')
    await extractZip(zip, ['images/a.txt'], out)
    assert.equal(await readFile(join(elsewhere, 'a.txt'), 'utf8'), 'a')
  })

  test(`${backend} rejects traversal names on write and extract`, options, async t => {
    const { writeZip, extractZip } = loadArchive(!native)
    const dir = await tempDir(t)
    const zipPath = join(dir, 'test.zip')
    const out = join(dir, 'output')
    for (const name of ['../x', '/x', 'a\\b']) {
      await assert.rejects(writeZip(zipPath, [{ name, data: Buffer.from('bad') }]), /Invalid ZIP entry name/)
    }
    const zip = new AdmZip()
    zip.addFile('safe', Buffer.from('bad'))
    const malicious = zip.toBuffer()
    // Replace the same-length name in the local and central headers.
    for (let offset = malicious.indexOf('safe'); offset !== -1; offset = malicious.indexOf('safe', offset + 4)) {
      malicious.write('../x', offset, 4)
    }
    await writeFile(zipPath, malicious)
    await mkdir(out)
    await assert.rejects(extractZip(zipPath, ['../x'], out), /Invalid ZIP entry name/)
    assert.equal(existsSync(join(dir, 'x')), false)
  })
}

test('native and adm-zip read each other’s archives with Unicode paths', { skip }, async t => {
  const { writeZip, listZip, extractZip, nativeAvailable } = loadArchive(false)
  assert.equal(nativeAvailable, true)
  const dir = await tempDir(t)
  const legacyPath = join(dir, 'legacy.zip')
  const nativePath = join(dir, 'native.zip')
  const out = join(dir, 'output')
  const data = Buffer.from('旧备份')
  const legacy = new AdmZip()
  legacy.addFile(report, data)
  legacy.addFile('empty/', Buffer.alloc(0))
  const legacyData = legacy.toBuffer()
  // Old adm-zip versions wrote UTF-8 names with the encoding flag unset.
  legacyData.writeUInt16LE(legacyData.readUInt16LE(6) & ~0x800, 6)
  const central = legacyData.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
  legacyData.writeUInt16LE(legacyData.readUInt16LE(central + 8) & ~0x800, central + 8)
  await writeFile(legacyPath, legacyData)
  assert.deepEqual(await listZip(legacyPath), [report])
  await extractZip(legacyPath, [report], out)
  assert.deepEqual(await readFile(join(out, report)), data)
  await writeZip(nativePath, [{ name: report, data }])
  assert.deepEqual(new AdmZip(nativePath).readFile(report), data)
})
