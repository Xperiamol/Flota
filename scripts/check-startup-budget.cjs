const fs = require('fs')
const path = require('path')

function collectInitialScripts(html) {
  const scripts = new Set()
  const scriptPattern = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi
  const preloadPattern = /<link\b[^>]*\brel=["']modulepreload["'][^>]*\bhref=["']([^"']+)["'][^>]*>/gi
  const reversedPreloadPattern = /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']modulepreload["'][^>]*>/gi

  for (const pattern of [scriptPattern, preloadPattern, reversedPreloadPattern]) {
    let match
    while ((match = pattern.exec(html))) {
      const source = match[1].split(/[?#]/)[0]
      if (/\.m?js$/i.test(source)) {
        scripts.add(source.replace(/^\.?\//, ''))
      }
    }
  }

  return [...scripts]
}

function measure(distDir) {
  const htmlPath = path.join(distDir, 'index.html')
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`dist/index.html does not exist: ${htmlPath}`)
  }

  const html = fs.readFileSync(htmlPath, 'utf8')
  const files = collectInitialScripts(html).map((relativePath) => {
    const filePath = path.join(distDir, relativePath)
    return {
      path: relativePath,
      bytes: fs.existsSync(filePath) ? fs.statSync(filePath).size : 0
    }
  })

  return {
    total: files.reduce((sum, file) => sum + file.bytes, 0),
    files
  }
}

module.exports = { collectInitialScripts, measure }

if (require.main === module) {
  const distDir = path.resolve(process.argv[2] || 'dist')
  try {
    const result = measure(distDir)
    for (const file of result.files) {
      console.log(`${file.path}: ${file.bytes} bytes`)
    }
    console.log(`Total initial JS: ${result.total} bytes (${(result.total / 1024 / 1024).toFixed(2)} MB)`)
    if (result.total > 2.9 * 1024 * 1024) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
