import electronModule = require('electron')
const { app, BrowserWindow, net, shell } = electronModule
import path = require('path')
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule
import updateDownloadModule = require('./updateDownload')
const { downloadUpdate, matches, pickUpdate, updateTarget } = updateDownloadModule
import installUpdateModule = require('./installUpdate')
const { canReplace, replaceAppImage, runInstaller } = installUpdateModule

const MANIFEST_URL = 'https://download.flota.cn/downloads/release-manifest.json'
const PROGRESS_INTERVAL_MS = 200

type Phase = 'idle' | 'downloading' | 'ready' | 'error'

/**
 * 应用内更新：下载官网的安装包，校验后安装。
 * Windows 静默运行安装程序，Linux 替换 AppImage，两者都会重新打开 Flota；
 * Mac 的包没有 Apple 签名，不能自动替换，打开安装包让用户拖进「应用程序」。
 */
class AppUpdateService {
  private state: { phase: Phase; version: string; received: number; total: number; error: string } =
    { phase: 'idle', version: '', received: 0, total: 0, error: '' }
  private update: ReturnType<typeof pickUpdate> = null
  private file = ''
  private abort: AbortController | null = null
  private lastSent = 0

  private get dir() { return path.join(app.getPath('userData'), 'updates') }

  /** 官网清单里的最新版本；取不到时返回 null，由调用方改查 GitHub */
  async latest(): Promise<{ version: string; publishedAt: string; installable: boolean } | null> {
    try {
      const response = await net.fetch(`${MANIFEST_URL}?t=${Date.now()}`, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
      if (!response.ok) return null
      const manifest = await response.json()
      const update = pickUpdate(manifest, this.target())
      if (this.state.phase !== 'downloading') this.update = update
      const version = String(manifest?.version || '')
      return version ? { version, publishedAt: String(manifest.publishedAt || ''), installable: Boolean(update) } : null
    } catch (error) {
      console.warn('[app-update] manifest unavailable:', error?.message || error)
      return null
    }
  }

  status() {
    return { ...this.state, mode: process.platform === 'darwin' ? 'open' : 'restart' }
  }

  async download() {
    if (this.state.phase === 'downloading') return this.status()
    if (!this.update) await this.latest()
    const update = this.update
    if (!update) return this.set({ phase: 'error', error: tr('暂时不能在应用里更新，请到浏览器下载') })
    this.abort = new AbortController()
    this.set({ phase: 'downloading', version: update.version, received: 0, total: update.file.size, error: '' })
    try {
      this.file = await downloadUpdate({
        file: update.file, dir: this.dir, signal: this.abort.signal,
        fetch: (url, options) => net.fetch(url, options),
        onProgress: (received) => {
          this.state.received = received
          if (Date.now() - this.lastSent >= PROGRESS_INTERVAL_MS) this.send()
        },
      })
      return this.set({ phase: 'ready', received: update.file.size })
    } catch (error) {
      if (this.abort.signal.aborted) return this.set({ phase: 'idle' })
      console.error('[app-update] download failed:', error)
      return this.set({
        phase: 'error',
        error: error?.message === 'CHECKSUM' ? tr('安装包校验失败，已删除，请重新下载') : tr('下载中断，再试一次会接着下载'),
      })
    }
  }

  cancel() {
    this.abort?.abort()
    return this.status()
  }

  async install() {
    // 下载后到安装前文件可能被改过，运行前再核对一次
    if (this.state.phase !== 'ready' || !this.update || !await matches(this.file, this.update.file)) {
      return this.set({ phase: 'error', error: tr('安装包校验失败，已删除，请重新下载') })
    }
    const file = this.file
    if (process.platform === 'darwin') {
      const error = await shell.openPath(file)
      if (error) return this.set({ phase: 'error', error })
    } else {
      // 等保存完、数据库关闭后再启动安装
      app.once('quit', () => (process.platform === 'win32' ? runInstaller(file) : replaceAppImage(file, process.env.APPIMAGE)))
    }
    app.quit()
    return this.status()
  }

  private target() {
    if (!app.isPackaged) return null
    return updateTarget({
      platform: process.platform, arch: process.arch,
      appImage: canReplace(process.env.APPIMAGE) ? process.env.APPIMAGE : undefined,
      translated: app.runningUnderARM64Translation,
    })
  }

  private set(next: Partial<AppUpdateService['state']>) {
    Object.assign(this.state, next)
    this.send()
    return this.status()
  }

  private send() {
    this.lastSent = Date.now()
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('app-update:status', this.status())
    }
  }
}

export = new AppUpdateService()
