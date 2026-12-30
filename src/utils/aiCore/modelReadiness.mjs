export const isAIModelReady = (config) => Boolean(
  config?.enabled && (config.apiKey || (config.provider === 'custom' && config.apiUrl))
)
