import path = require('path')

interface LaunchContext {
  execPath: string
  appPath: string
  userData: string
  /** AppImage 每次启动挂载的目录都不同，只有 .AppImage 文件本身的路径是固定的 */
  appImage?: string
}

/** 写进 MCP 客户端配置的启动命令：直接运行应用自带的服务，不用另外安装 */
function mcpLaunchConfig({ execPath, appPath, userData, appImage }: LaunchContext) {
  return {
    command: appImage || execPath,
    args: appImage
      ? ['-e', "require(require('path').join(process.execPath, '../resources/app.asar/electron/mcp-server.js'))"]
      : [path.join(appPath, 'electron', 'mcp-server.js')],
    env: { ELECTRON_RUN_AS_NODE: '1', FLOTA_USER_DATA: userData },
  }
}

export = { mcpLaunchConfig }
