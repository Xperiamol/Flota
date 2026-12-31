// 完整版网页：电脑版界面 + 换掉 electron 的 preload；后台：主进程源码 + 替身
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const out = path.resolve(here, '../dist-desktop')
execFileSync(process.execPath, [path.join(root, 'scripts/build-main.cjs')], { stdio: 'inherit' })
execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--base=/full/', `--outDir=${out}`, '--emptyOutDir'], { cwd: root, stdio: 'inherit' })
await build({ entryPoints: [path.join(root, 'electron/preload.ts')], outfile: path.join(out, 'bridge.js'), bundle: true, format: 'iife', target: 'es2022', minify: true, alias: { electron: path.join(here, 'bridge.ts') }, define: { 'process.platform': '"web"' } })
await build({ entryPoints: [path.join(here, 'host.ts')], outfile: path.join(here, 'host.js'), bundle: true, platform: 'node', format: 'esm', target: 'node22' })
const page = path.join(out, 'index.html')
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/<link rel="icon"[^>]*>/, '<link rel="icon" type="image/png" href="/icon-192.png">').replace('<script', '<script src="/full/bridge.js"></script>\n    <script'))
