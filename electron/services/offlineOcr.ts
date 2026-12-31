import childProcessModule = require('node:child_process')
const { execFile } = childProcessModule
import utilModule = require('node:util')
const { promisify } = utilModule
import fs = require('node:fs/promises')
import path = require('node:path')
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule

// macOS Vision runs on-device. The image path is a positional argument, never script text.
const script = `
ObjC.import('Vision')
function run(argv) {
  const request = $.VNRecognizeTextRequest.alloc.init
  request.recognitionLanguages = ['zh-Hans','zh-Hant','en-US']
  request.usesLanguageCorrection = true
  const handler = $.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(argv[0]), $({}))
  const error = Ref()
  if (!handler.performRequestsError($.NSArray.arrayWithObject(request), error)) throw Error('无法识别图片')
  const lines = []
  for (let i=0; i<request.results.count; i++) {
    const candidates = request.results.objectAtIndex(i).topCandidates(1)
    if (candidates.count) lines.push(ObjC.unwrap(candidates.firstObject.string))
  }
  return lines.join('\\n')
}`
export = async (root, src) => {
  const name = /^(?:app:\/\/)?images\/([\w.-]+\.(?:png|jpe?g|webp|heic|tiff?))$/i.exec(src)?.[1]
  if (!name || process.platform !== 'darwin') throw Error(tr('请选择本地图片'))
  const dir = await fs.realpath(path.join(root, 'images'))
  const file = await fs.realpath(path.join(dir, name))
  if (path.dirname(file) !== dir || !(await fs.stat(file)).isFile()) throw Error(tr('无效的图片路径'))
  const result = await promisify(execFile)('/usr/bin/osascript', ['-l','JavaScript','-e',script,file], { timeout:45000, maxBuffer:1048576 })
  return result.stdout.trim()
}
