import helpersModule = require('./helpers')
const { registerIpcHandlers } = helpersModule

const RETRIEVAL_INDEX_SETTING = 'retrieval_index_enabled'

const registerRetrievalHandlers = (services) => {
  registerIpcHandlers([
    {
      channel: 'retrieval:get-enabled',
      handler: async () => services.clipSettingDAO.get(RETRIEVAL_INDEX_SETTING)?.value !== false
    },
    {
      channel: 'retrieval:set-enabled',
      handler: async (_event, enabled) => {
        const settingDAO = services.clipSettingDAO
        const currentEnabled = settingDAO?.get(RETRIEVAL_INDEX_SETTING)?.value !== false
        if (typeof enabled !== 'boolean') {
          return { success: false, enabled: currentEnabled, error: 'enabled must be a boolean' }
        }

        const previousSetting = settingDAO?.get(RETRIEVAL_INDEX_SETTING)
        const previousEnabled = previousSetting?.value !== false
        try {
          if (!settingDAO) throw new Error('Settings database is not initialized')
          if (!services.retrieval) throw new Error('Retrieval service is not initialized')

          settingDAO.set(RETRIEVAL_INDEX_SETTING, enabled, 'boolean')
          services.retrieval.stop()
          services.retrieval.start()
          return { success: true, enabled }
        } catch (error) {
          console.error('更新笔记检索索引设置失败:', error)
          try {
            if (previousSetting) {
              settingDAO.set(
                RETRIEVAL_INDEX_SETTING,
                previousSetting.value,
                previousSetting.type,
                previousSetting.description
              )
            } else {
              settingDAO?.delete(RETRIEVAL_INDEX_SETTING)
            }
            services.retrieval?.stop()
            services.retrieval?.start()
          } catch (rollbackError) {
            console.error('恢复笔记检索索引设置失败:', rollbackError)
          }
          return { success: false, enabled: previousEnabled, error: error.message }
        }
      }
    }
  ])
}

export = { registerRetrievalHandlers }
