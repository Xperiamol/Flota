const fs = require('node:fs/promises')
const path = require('node:path')

let native
if (process.env.FLOTA_DISABLE_NATIVE !== '1') {
  try {
    const addon = require('../native/flota_core.node')
    if (['zipWrite', 'zipList', 'zipExtract'].every(name => typeof addon[name] === 'function')) {
      native = addon
    }
  } catch {
    // The addon may be unavailable on this installation.
  }
}
const nativeAvailable = Boolean(native)
const AdmZip = nativeAvailable ? null : require('adm-zip')

function validateName(name) {
  if (typeof name !== 'string' || name.includes('\\') ||
      name.split('/').some(part => part === '' || part === '.' || part === '..') ||
      name.split('/', 1)[0].includes(':')) {
    throw new Error(`Invalid ZIP entry name: ${JSON.stringify(name)}`)
  }
}

async function writeZip(dest, entries) {
  if (nativeAvailable) return native.zipWrite(dest, entries)

  const part = `${dest}.part`
  const reservation = await fs.open(part, 'wx')
  try {
    await reservation.close()
    const zip = new AdmZip({ noSort: true })
    const names = new Set()
    for (const { name, path: source, data } of entries) {
      validateName(name)
      const hasPath = source != null
      const hasData = data != null
      if (hasPath === hasData || (hasPath && typeof source !== 'string') ||
          (hasData && !Buffer.isBuffer(data))) {
        throw new Error('Each ZIP entry requires exactly one of path or data')
      }
      if (names.has(name)) throw new Error(`Duplicate ZIP entry: ${name}`)
      names.add(name)
      if (hasData) {
        zip.addFile(name, data)
        continue
      }
      let file
      try {
        file = await fs.open(source, 'r')
      } catch (error) {
        if (error.code === 'ENOENT') continue
        throw error
      }
      try {
        zip.addFile(name, await file.readFile(), '', await file.stat())
      } finally {
        await file.close()
      }
    }
    await zip.writeZipPromise(part)
    await fs.rename(part, dest)
  } catch (error) {
    await fs.rm(part, { force: true })
    throw error
  }
}

async function listZip(file) {
  if (nativeAvailable) return native.zipList(file)
  return new AdmZip(file).getEntries().filter(entry => !entry.isDirectory).map(entry => entry.entryName)
}

async function extractZip(file, names, into) {
  if (nativeAvailable) return native.zipExtract(file, names, into)
  const zip = new AdmZip(file)
  for (const name of names) validateName(name)
  for (const name of names) {
    const entry = zip.getEntry(name)
    if (!entry || entry.isDirectory) {
      throw Object.assign(new Error(`ZIP entry not found: ${name}`), { code: 'ENOENT' })
    }
    let parent = into
    const parts = name.split('/')
    for (const part of parts.slice(0, -1)) {
      parent = path.join(parent, part)
      try {
        if (!(await fs.lstat(parent)).isDirectory()) {
          throw new Error(`Invalid ZIP extraction directory: ${parent}`)
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        break
      }
    }
    const target = path.join(into, name)
    try {
      if ((await fs.lstat(target)).isSymbolicLink()) await fs.unlink(target)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    zip.extractEntryTo(name, into, true, true)
    const modified = entry.header.time
    if (Number.isFinite(modified.getTime())) await fs.utimes(target, modified, modified)
  }
}

module.exports = { writeZip, listZip, extractZip, nativeAvailable }
