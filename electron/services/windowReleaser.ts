// 主窗口只是隐藏到托盘时，界面进程和它的显存一直占着（300 条笔记实测 400MB 以上）。
// 隐藏够久且确认不会丢东西后，销毁窗口；下次打开时重建并回到原来的页面。

class WindowReleaser {
  timer: NodeJS.Timeout | null
  snapshot: any
  released: boolean
  delayMs: any
  getWindow: any
  isEnabled: any
  isBusy: any
  flush: any
  destroy: any
  logger: any

  /**
   * @param {object} deps
   * @param {() => import('electron').BrowserWindow|null} deps.getWindow
   * @param {() => boolean} deps.isEnabled       设置里的开关
   * @param {() => boolean} deps.isBusy          主进程里还有事在用这个窗口（AI 生成等）
   * @param {(win) => Promise<void>} deps.flush  把编辑中的内容存好，失败要抛错
   * @param {(win) => void} deps.destroy
   * @param {number} [deps.delayMs]
   * @param {object} [deps.logger]
   */
  constructor({ getWindow, isEnabled, isBusy, flush, destroy, delayMs = 5 * 60 * 1000, logger = console }) {
    Object.assign(this, { getWindow, isEnabled, isBusy, flush, destroy, delayMs, logger });
    this.timer = null;
    // 被释放时界面所在的位置，新窗口取走后清空
    this.snapshot = null;
    this.released = false;
  }

  attach(window) {
    window.on('hide', () => this.schedule());
    window.on('show', () => this.cancel());
  }

  schedule() {
    this.cancel();
    this.timer = setTimeout(() => { this.tryRelease(); }, this.delayMs);
  }

  cancel() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  takeSnapshot() {
    const { snapshot } = this;
    this.snapshot = null;
    return snapshot;
  }

  async tryRelease() {
    const hidden = () => {
      const win = this.getWindow();
      return win && !win.isDestroyed() && !win.isVisible() ? win : null;
    };
    const win = hidden();
    if (!win || !this.isEnabled()) return false;

    // 每一步之后都重新确认：这期间用户可能又把窗口叫出来了
    const timer = this.timer;
    const stillWanted = () => this.timer === timer && hidden() === win;
    try {
      if (this.isBusy()) return this._retry(stillWanted);
      await this.flush(win);
      if (!stillWanted()) return false;
      const snapshot = await win.webContents.executeJavaScript(
        'window.__flotaPrepareRelease ? window.__flotaPrepareRelease() : null'
      );
      if (!stillWanted()) return false;
      if (!snapshot || this.isBusy()) return this._retry(stillWanted);
      this.snapshot = snapshot;
      this.released = true;
      this.destroy(win);
      return true;
    } catch (error) {
      this.logger.warn('[WindowReleaser] 暂不释放:', error?.message || error);
      return this._retry(stillWanted);
    }
  }

  _retry(stillWanted) {
    if (stillWanted()) this.schedule();
    return false;
  }
}

export = { WindowReleaser };
