import childProcess = require('child_process')
import fs = require('fs')
import path = require('path')

/** 沿用原来的安装位置和范围，装完重新打开；装给所有用户的会弹一次管理员确认 */
const WINDOWS_ARGS = ['--updated', '/S', '--force-run']

const launch = (file: string, args: string[], env = process.env) =>
  childProcess.spawn(file, args, { detached: true, stdio: 'ignore', env }).unref()

const runInstaller = (file: string) => launch(file, WINDOWS_ARGS)

/** AppImage 放在只读位置时换不掉，交给浏览器下载 */
const canReplace = (file?: string): boolean => {
  if (!file) return false
  try {
    fs.accessSync(file, fs.constants.W_OK)
    fs.accessSync(path.dirname(file), fs.constants.W_OK)
    return true
  } catch { return false }
}

const replaceAppImage = (file: string, current: string) => {
  // 先放到同一目录再改名，中途断电也不会留下半个文件
  const next = `${current}.new`
  fs.copyFileSync(file, next)
  fs.chmodSync(next, 0o755)
  fs.renameSync(next, current)
  // 继承的这几个变量指向旧的挂载点
  const { APPIMAGE, APPDIR, ARGV0, OWD, ...env } = process.env
  // 旧进程退出后才放开单实例锁，等它走了再开新的
  launch('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; exec "$0"', current, String(process.pid)], env)
}

export = { canReplace, replaceAppImage, runInstaller, WINDOWS_ARGS }
