// 主进程源码是 TypeScript。逐个文件就地编译成同名 .js（不进 Git），__dirname、工作线程和打包路径都不用变
const { readdirSync, statSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { buildSync } = require('esbuild')

const root = resolve(__dirname, '../electron')
const files = readdirSync(root, { recursive: true }).map(String)
const sources = files.filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
const mtime = (file) => { try { return statSync(join(root, file)).mtimeMs } catch { return 0 } }
const output = (file) => file.replace(/\.ts$/, '.js')

const stale = process.argv.includes('--force') ? sources : sources.filter((file) => mtime(output(file)) < mtime(file))
if (stale.length) {
  buildSync({
    entryPoints: stale.map((file) => join(root, file)),
    outdir: root,
    outbase: root,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    charset: 'utf8',
    tsconfig: join(root, 'tsconfig.json'),
    logLevel: 'warning',
  })
}
