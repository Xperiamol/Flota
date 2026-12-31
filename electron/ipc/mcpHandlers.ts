import electronModule = require('electron')
const { app, ipcMain } = electronModule;
import path = require('path')
import fs = require('fs')
import mcpLaunchModule = require('../services/mcpLaunch')
const { mcpLaunchConfig } = mcpLaunchModule;

function setupMCPHandlers() {
  // 4.10 及以前单独下载的组件（约 100 MB），现在不再需要
  const legacyDir = path.join(app.getPath('userData'), 'mcp-server');

  const handle = (channel: string, run: () => unknown) => ipcMain.handle(channel, async () => {
    try { return { success: true, data: await run() } }
    catch (error) { return { success: false, error: error.message } }
  });

  handle('mcp:getConfig', () => ({
    server: mcpLaunchConfig({
      execPath: process.execPath,
      appPath: app.getAppPath(),
      userData: app.getPath('userData'),
      appImage: process.env.APPIMAGE,
    }),
    hasLegacy: fs.existsSync(path.join(legacyDir, 'mcp-server-launcher.js')),
  }));
  handle('mcp:removeLegacy', () => fs.promises.rm(legacyDir, { recursive: true, force: true }));
}

export = { setupMCPHandlers };
