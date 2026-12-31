import path = require('path')
import workerThreadsModule = require('worker_threads')
const { Worker } = workerThreadsModule
import documentConverterModule = require('./DocumentConverter')
const { convertDocument, DOCUMENT_EXTENSIONS } = documentConverterModule
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule

const TIMEOUT_MS = 90 * 1000
const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024

// 工作线程内抛出中文错误，主进程收到后再翻译
const translateWorkerError = (message) => {
  if (typeof message !== 'string') return message
  const pdf = message.match(/^PDF 解析失败：([\s\S]*)$/)
  if (pdf) return tr('PDF 解析失败：{0}', pdf[1])
  return tr(message)
}

const localizeResult = (result) => (result && result.sourceLabel ? { ...result, sourceLabel: tr(result.sourceLabel) } : result)

interface ConvertedDocument {
  title: string; markdown: string; sourceType: string; sourceLabel: string; skippedImages: number;
}

/**
 * 在工作线程里转换文档；超时则终止线程。线程无法启动时（极少数打包环境）退回当前进程转换。
 * @param {{ buffer: Buffer|Uint8Array, name: string, baseDir?: string }} input
 */
const convertDocumentIsolated = (input, { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<ConvertedDocument> => {
  if (input.buffer?.length > MAX_DOCUMENT_BYTES) {
    return Promise.reject(new Error(tr('文件过大，最多支持 {0} MB', MAX_DOCUMENT_BYTES / 1024 / 1024)))
  }
  return new Promise<ConvertedDocument>((resolve, reject) => {
    let settled = false
    let started = false
    let worker
    const finish = (callback) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker?.terminate().catch(() => {})
      callback()
    }
    const fallback = (error) => finish(() => {
      if (started) return reject(error)
      convertDocument(input).then(
        (result) => resolve(localizeResult(result)),
        (err) => reject(new Error(translateWorkerError(err?.message || String(err))))
      )
    })
    const timer = setTimeout(() => finish(() => reject(new Error(tr('文件解析超时，文件可能过大或已损坏')))), timeoutMs)
    try {
      worker = new Worker(path.join(__dirname, 'convertWorker.js'), {
        workerData: input,
        resourceLimits: { maxOldGenerationSizeMb: 2048 },
      })
    } catch (error) {
      return fallback(error)
    }
    worker.once('online', () => { started = true })
    worker.once('message', (message) => finish(() => (
      message.error
        ? reject(new Error(translateWorkerError(message.error)))
        : resolve(localizeResult(message.result))
    )))
    worker.once('error', (error) => fallback(error))
    worker.once('exit', (code) => finish(() => reject(new Error(code === 0 ? tr('文件解析失败') : tr('文件解析失败，文件可能过大或已损坏')))))
  })
}

export = { convertDocumentIsolated, convertDocument, DOCUMENT_EXTENSIONS, MAX_DOCUMENT_BYTES }
