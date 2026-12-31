import electronModule = require('electron')
const { app } = electronModule
import path = require('path')
import ipcHelpers = require('./helpers')
const { registerIpcHandlers } = ipcHelpers
import mainTrModule = require('../utils/mainTr')
const { tr } = mainTrModule

const registerSttHandlers = (services) => {
  const tryCatch = (methodName, errorMsg) =>
    ipcHelpers.createTryCatchHandler(services, 'sttService', methodName, errorMsg)

  registerIpcHandlers([
    { channel: 'stt:get-config', handler: tryCatch('getConfig', '获取STT配置失败') },
    { channel: 'stt:save-config', handler: tryCatch('saveConfig', '保存STT配置失败') },
    { channel: 'stt:test-connection', handler: tryCatch('testConnection', '测试STT连接失败') },
    { channel: 'stt:prepare-offline', handler: async (event, options) => {
      try {
        let sourceDir
        if (options?.importLocal === true) {
          const selected = await require('electron').dialog.showOpenDialog({ title: tr('选择 Xenova/whisper-tiny 文件夹（含 onnx 子目录）'), properties: ['openDirectory'] })
          if (selected.canceled) return { cancelled: true }
          sourceDir = selected.filePaths[0]
        }
        return { success: true, data: await services.sttService.offline.run('prepare', null, null,
          progress => { if (!event.sender.isDestroyed()) event.sender.send('stt:model-progress', progress) }, sourceDir) };
      } catch (error) { return { success: false, error: error.message }; }
    } },
    {
      channel: 'stt:transcribe',
      handler: async (event, { audioFile, options }) => {
        try {
          let resolvedFile = audioFile
          if (Array.isArray(audioFile)) {
            resolvedFile = Buffer.from(audioFile)
          } else if (audioFile && typeof audioFile === 'string' && !path.isAbsolute(audioFile)) {
            resolvedFile = path.join(app.getPath('userData'), audioFile)
          }
          return await services.sttService.transcribe(resolvedFile, options)
        } catch (error) {
          console.error('语音转文字失败:', error)
          return { success: false, error: error.message }
        }
      }
    }
  ])
}

export = { registerSttHandlers }
