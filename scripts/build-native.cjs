const { spawnSync } = require('node:child_process')
const { copyFileSync, mkdirSync } = require('node:fs')
const { homedir } = require('node:os')
const { join, resolve } = require('node:path')

const root = resolve(__dirname, '..')
const crate = join(root, 'native', 'flota-core-node')
const target = join(crate, 'target')
const candidates = [
  'cargo',
  '/opt/homebrew/opt/rustup/bin/cargo',
  join(homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo')
]
const cargo = candidates.find(candidate => {
  const result = spawnSync(candidate, ['--version'], { stdio: 'ignore' })
  return !result.error || result.error.code !== 'ENOENT'
})
if (!cargo) {
  console.error('Cargo not found. Install Rust to build the native core.')
  process.exit(1)
}

const result = spawnSync(cargo, [
  'build', '--release', '--manifest-path', join(crate, 'Cargo.toml'), '--target-dir', target, '--locked'
], {
  cwd: root,
  stdio: 'inherit',
  // Windows 上把 C 运行库一起编进去，没装 VC++ 运行库的电脑也能启动
  env: process.platform === 'win32' ? { ...process.env, RUSTFLAGS: '-C target-feature=+crt-static' } : process.env
})
if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)

const library = {
  darwin: 'libflota_core_node.dylib',
  win32: 'flota_core_node.dll'
}[process.platform] || 'libflota_core_node.so'
const destination = join(root, 'electron', 'native')
mkdirSync(destination, { recursive: true })
copyFileSync(join(target, 'release', library), join(destination, 'flota_core.node'))
