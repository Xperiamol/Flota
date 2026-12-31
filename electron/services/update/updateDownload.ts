import crypto = require('crypto')
import fs = require('fs')
import path = require('path')
import streamModule = require('stream/promises')
import nodeStream = require('stream')

interface UpdateFile { url: string; sha512: string; size: number }

const HOST = 'https://download.flota.cn/'
const VERSION = /^\d+\.\d+\.\d+$/

/** 当前系统对应清单里的哪个安装包；不能在应用里更新时返回 null */
const updateTarget = ({ platform, arch, appImage, translated }: { platform: string; arch: string; appImage?: string; translated?: boolean }) => {
  if (platform === 'win32') return arch === 'x64' || arch === 'arm64' ? 'windows' : null
  if (platform === 'darwin') return arch === 'arm64' || translated ? 'macosArm64' : 'macosX64'
  if (platform === 'linux') return appImage && arch === 'x64' ? 'linux' : null
  return null
}

/** 从 release-manifest.json 里取出安装包信息；字段不全、不是官方下载地址的一律不要 */
const pickUpdate = (manifest: any, target: string | null): { version: string; file: UpdateFile } | null => {
  const version = String(manifest?.version || '')
  const file = target ? manifest?.files?.[target] : null
  if (!VERSION.test(version) || !file) return null
  const { url, sha512, size } = file
  if (typeof url !== 'string' || !url.startsWith(HOST)) return null
  if (typeof sha512 !== 'string' || Buffer.from(sha512, 'base64').length !== 64) return null
  if (!Number.isSafeInteger(size) || size <= 0) return null
  return { version, file: { url, sha512, size } }
}

const matches = async (filePath: string, file: UpdateFile): Promise<boolean> => {
  const stat = await fs.promises.stat(filePath).catch(() => null)
  if (stat?.size !== file.size) return false
  const hash = crypto.createHash('sha512')
  await streamModule.pipeline(fs.createReadStream(filePath), hash)
  return hash.digest('base64') === file.sha512
}

/**
 * 下载安装包到 dir，核对大小和 SHA-512 后返回路径。
 * 中断时留下 .part，下次从断开的地方接着下；校验不过就删掉重来。
 */
const downloadUpdate = async ({ file, dir, fetch, signal, onProgress }: {
  file: UpdateFile
  dir: string
  fetch: (url: string, options: any) => Promise<Response>
  signal?: AbortSignal
  onProgress?: (received: number, total: number) => void
}): Promise<string> => {
  const name = path.basename(new URL(file.url).pathname)
  const target = path.join(dir, name)
  const part = `${target}.part`
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 })
  // 只留这一版的文件
  for (const old of await fs.promises.readdir(dir)) {
    if (old !== name && old !== `${name}.part`) await fs.promises.rm(path.join(dir, old), { recursive: true, force: true })
  }
  if (await matches(target, file)) return target
  await fs.promises.rm(target, { force: true })

  let received = (await fs.promises.stat(part).catch(() => null))?.size || 0
  if (received > file.size) { await fs.promises.rm(part, { force: true }); received = 0 }
  if (received < file.size) {
    const response = await fetch(file.url, { signal, headers: received ? { Range: `bytes=${received}-` } : {} })
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
    // 服务器不支持续传时会从头发整个文件
    if (response.status !== 206) received = 0
    onProgress?.(received, file.size)
    const count = new nodeStream.Transform({
      transform(chunk, _encoding, done) {
        received += chunk.length
        if (received > file.size) return done(new Error('Update is larger than announced'))
        onProgress?.(received, file.size)
        done(null, chunk)
      },
    })
    await streamModule.pipeline(nodeStream.Readable.fromWeb(response.body as any), count,
      fs.createWriteStream(part, { flags: received ? 'a' : 'w', mode: 0o600 }), { signal })
  }
  if (received < file.size) throw new Error('Update download was cut short')
  if (!await matches(part, file)) {
    await fs.promises.rm(part, { force: true })
    throw new Error('CHECKSUM')
  }
  await fs.promises.rename(part, target)
  return target
}

export = { downloadUpdate, matches, pickUpdate, updateTarget }
