/** 在浏览器里打开的完整版（自部署）：没有窗口、本机文件和插件目录，相关入口不显示 */
export const isWeb = Boolean(globalThis.window?.electronAPI?.isWeb)
