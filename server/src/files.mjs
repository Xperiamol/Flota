import { createReadStream, createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** 网址路径 → 目录里的文件。任何跳出目录的写法都拒绝。 */
export function resolveInside(root, urlPath) {
  let decoded
  try { decoded = decodeURIComponent(urlPath) } catch { throw new HttpError(400, 'Bad path') }
  const parts = decoded.split('/').filter(Boolean)
  if (parts.some(part => part === '.' || part === '..' || /[\\\0]/.test(part))) throw new HttpError(400, 'Bad path')
  return path.join(root, ...parts)
}

export async function stat(file) {
  try { return await fs.stat(file, { bigint: true }) } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
    throw error
  }
}

/** 每次写入都是新文件改名过来的，inode 加修改时间足以区分任意两个版本 */
export const etagOf = info => `"${info.ino.toString(36)}-${info.mtimeNs.toString(36)}-${info.size.toString(36)}"`

/** 所有改动排队执行：网页保存和设备同步不会交错写同一个索引 */
export class Queue {
  constructor() { this.tail = Promise.resolve() }
  run(task) {
    const result = this.tail.then(task)
    this.tail = result.catch(() => {})
    return result
  }
}

export class Files {
  constructor(dataDir) {
    this.root = path.join(dataDir, 'files')
    this.temp = path.join(dataDir, 'tmp')
    this.queue = new Queue()
  }

  async open() {
    await fs.mkdir(this.root, { recursive: true })
    // 上次异常退出留下的半截文件
    await fs.rm(this.temp, { recursive: true, force: true })
    await fs.mkdir(this.temp, { recursive: true })
  }

  tempFile() { return path.join(this.temp, randomBytes(12).toString('hex')) }

  /** 把请求正文收进临时文件；超过上限立即停 */
  async receive(stream, limit) {
    const file = this.tempFile()
    let size = 0
    const guard = new Transform({
      transform(chunk, _encoding, done) {
        size += chunk.length
        done(size > limit ? new HttpError(413, 'Too large') : null, chunk)
      },
    })
    try {
      await pipeline(stream, guard, createWriteStream(file, { flush: true }))
      return file
    } catch (error) {
      await fs.rm(file, { force: true })
      throw error
    }
  }

  /** 先写完整再改名：任何时候读到的不是旧版本就是新版本，不会是半截 */
  async writeText(target, text) {
    const file = this.tempFile()
    await fs.writeFile(file, text, { flush: true })
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.rename(file, target)
  }

  read(file, range) { return createReadStream(file, range) }
}

/** 单段 Range；iPhone 播放录音必须支持 */
export function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header || '')
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end && start < size ? { start, end } : 'invalid'
}
