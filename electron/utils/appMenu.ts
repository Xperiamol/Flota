import electronModule = require('electron')
const { app, Menu, shell } = electronModule
import mainTrModule = require('./mainTr')
const { tr } = mainTrModule

// macOS 顶部菜单栏。Windows / Linux 使用无边框窗口 + 自绘标题栏，不展示系统菜单。
//
// 菜单项通过 'app-menu:command' 交给渲染层执行，渲染层复用应用内已有逻辑（新建笔记、切换视图等）。
// 与全局快捷键 / 渲染层快捷键重复的加速键只做展示（registerAccelerator: false），避免触发两次。

const REPO_URL = 'https://github.com/Xperiamol/Flota'

const buildAppMenuTemplate = ({ showMainWindow, isDev = false }: { showMainWindow?: any; isDev?: boolean } = {}) => {
  const send = (command: string, payload?: unknown) => {
    showMainWindow?.((win) => win.webContents.send('app-menu:command', { command, payload }))
  }

  // 仅展示快捷键提示，实际由全局快捷键或渲染层处理
  const hint = (accelerator: string) => ({ accelerator, registerAccelerator: false })

  return [
    {
      label: 'Flota',
      submenu: [
        { role: 'about', label: tr('关于 Flota') },
        { label: tr('检查更新…'), click: () => send('check-updates') },
        { type: 'separator' },
        { label: tr('设置…'), accelerator: 'Cmd+,', click: () => send('open-settings') },
        { type: 'separator' },
        { role: 'services', label: tr('服务') },
        { type: 'separator' },
        { role: 'hide', label: tr('隐藏 Flota') },
        { role: 'hideOthers', label: tr('隐藏其他') },
        { role: 'unhide', label: tr('全部显示') },
        { type: 'separator' },
        { role: 'quit', label: tr('退出 Flota') }
      ]
    },
    {
      label: tr('文件'),
      submenu: [
        { label: tr('新建笔记'), ...hint('Cmd+N'), click: () => send('new-note') },
        { label: tr('新建白板'), click: () => send('new-whiteboard') },
        { label: tr('新建待办'), ...hint('Cmd+T'), click: () => send('new-todo') },
        { label: tr('快速输入'), ...hint('Cmd+Shift+N'), click: () => send('quick-input') },
        { type: 'separator' },
        { label: tr('打开文件…'), accelerator: 'Cmd+O', click: () => send('open-file') },
        { type: 'separator' },
        { role: 'close', label: tr('关闭窗口') }
      ]
    },
    {
      label: tr('编辑'),
      submenu: [
        { role: 'undo', label: tr('撤销') },
        { role: 'redo', label: tr('重做') },
        { type: 'separator' },
        { role: 'cut', label: tr('剪切') },
        { role: 'copy', label: tr('拷贝') },
        { role: 'paste', label: tr('粘贴') },
        { role: 'pasteAndMatchStyle', label: tr('粘贴并匹配样式') },
        { role: 'delete', label: tr('删除') },
        { role: 'selectAll', label: tr('全选') },
        { type: 'separator' },
        {
          label: tr('语音'),
          submenu: [
            { role: 'startSpeaking', label: tr('开始朗读') },
            { role: 'stopSpeaking', label: tr('停止朗读') }
          ]
        }
      ]
    },
    {
      label: tr('视图'),
      submenu: [
        { label: tr('笔记'), click: () => send('view', 'notes') },
        { label: tr('待办'), click: () => send('view', 'todo') },
        { label: tr('日历'), click: () => send('view', 'calendar') },
        { label: tr('时间轴'), click: () => send('view', 'timeline') },
        { label: 'AI', click: () => send('view', 'ai') },
        { type: 'separator' },
        { label: tr('命令面板'), ...hint('Cmd+Shift+P'), click: () => send('command-palette') },
        { label: tr('问 AI'), ...hint('Cmd+K'), click: () => send('ai-panel') },
        { label: tr('笔记导航 / 书签'), ...hint('Cmd+J'), click: () => send('note-navigator') },
        { label: tr('显示 / 隐藏侧边栏'), click: () => send('toggle-sidebar') },
        { type: 'separator' },
        { role: 'resetZoom', label: tr('实际大小') },
        { role: 'zoomIn', label: tr('放大') },
        { role: 'zoomOut', label: tr('缩小') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: tr('进入 / 退出全屏') },
        ...(isDev
          ? [
              { type: 'separator' },
              { role: 'reload', label: tr('重新载入') },
              { role: 'toggleDevTools', label: tr('开发者工具') }
            ]
          : [])
      ]
    },
    {
      role: 'window',
      label: tr('窗口'),
      submenu: [
        { role: 'minimize', label: tr('最小化') },
        { role: 'zoom', label: tr('缩放') },
        { type: 'separator' },
        { role: 'front', label: tr('前置全部窗口') }
      ]
    },
    {
      role: 'help',
      label: tr('帮助'),
      submenu: [
        { label: tr('项目主页'), click: () => shell.openExternal(REPO_URL) },
        { label: tr('版本更新说明'), click: () => shell.openExternal(`${REPO_URL}/releases`) },
        { label: tr('反馈问题'), click: () => shell.openExternal(`${REPO_URL}/issues`) },
        { type: 'separator' },
        { label: tr('打开日志文件夹'), click: () => shell.openPath(app.getPath('userData')) }
      ]
    }
  ] as Electron.MenuItemConstructorOptions[]
}

const installAppMenu = ({ showMainWindow, isDev = false }) => {
  if (process.platform !== 'darwin') return
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenuTemplate({ showMainWindow, isDev })))
}

export = { installAppMenu, buildAppMenuTemplate }
