import fs = require('node:fs')
import path = require('node:path')
import cryptoModule = require('node:crypto')
const { createHash } = cryptoModule
import promisesModule = require('node:stream/promises')
const { pipeline } = promisesModule
import streamModule = require('node:stream')
const { Transform } = streamModule
import models = require('./modelFiles.json')
type ModelSpec = { revision: string; files: Record<string, [size: number, hash: string]> }
const hosts = ['https://huggingface.co', 'https://hf-mirror.com']

// Hugging Face reports SHA-256 for LFS objects and Git blob IDs for small files.
async function matches(file, [size, expected]) {
  if (fs.statSync(file, { throwIfNoEntry: false })?.size !== size) return false
  const hash = createHash(expected.length === 64 ? 'sha256' : 'sha1')
  if (expected.length === 40) hash.update('blob ' + size + '\0')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex') === expected
}

function installed(root, id) {
  return Object.entries((models[id] as ModelSpec).files).every(([name, [size]]) =>
    fs.statSync(path.join(root, id, name), { throwIfNoEntry: false })?.size === size)
}

async function prepareModel(root, id, progress, signal, sourceDir = null) {
  const { revision, files } = models[id] as ModelSpec
  const total = Object.values(files).reduce((sum, [size]) => sum + size, 0)
  let finished = 0
  for (const [name, spec] of Object.entries(files)) {
    signal?.throwIfAborted()
    const [size] = spec
    const dest = path.join(root, id, name)
    const part = dest + '.part'
    if (!await matches(dest, spec)) {
      await fs.promises.mkdir(path.dirname(dest), { recursive: true })
      const failures = []
      if (sourceDir) {
        const source = path.join(sourceDir, name)
        if (!await matches(source, spec)) throw Error('模型文件缺失或校验失败 · ' + name)
        await fs.promises.copyFile(source, part)
      } else for (const host of hosts) {
        const controller = new AbortController()
        let timer
        function resetTimeout() {
          clearTimeout(timer)
          timer = setTimeout(() => controller.abort(new Error('连接超时')), 30000)
        }
        try {
          if (await matches(part, spec)) break
          let offset = fs.statSync(part, { throwIfNoEntry: false })?.size || 0
          if (offset >= size) offset = 0
          resetTimeout()
          const response = await fetch(host + '/' + id + '/resolve/' + revision + '/' + name, {
            headers: offset ? { Range: 'bytes=' + offset + '-' } : {},
            signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
          })
          if (response.status === 200) offset = 0
          else if (response.status !== 206 || !response.headers.get('content-range')?.startsWith('bytes ' + offset + '-')) {
            throw Error('HTTP ' + response.status)
          }
          let loaded = offset
          const counter = new Transform({ transform(chunk, _, cb) {
            resetTimeout()
            loaded += chunk.length
            if (loaded > size) return cb(Error('模型文件长度异常'))
            progress(finished + loaded, total)
            cb(null, chunk)
          } })
          await pipeline(response.body as unknown as AsyncIterable<Uint8Array>, counter, fs.createWriteStream(part, { flags: offset ? 'a' : 'w' }), { signal: signal || controller.signal })
          if (!await matches(part, spec)) {
            await fs.promises.unlink(part)
            throw Error('文件校验失败')
          }
          break
        } catch (error) {
          controller.abort()
          signal?.throwIfAborted()
          failures.push(new URL(host).hostname + ' ' + error.message)
        } finally { clearTimeout(timer) }
      }
      if (!await matches(part, spec)) throw Error(name + ' · ' + failures.join(' / '))
      await fs.promises.rename(part, dest)
    }
    finished += size
    progress(finished, total)
  }
}
export = { prepareModel, installed }
