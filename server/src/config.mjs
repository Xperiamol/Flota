import { readFileSync } from 'node:fs'
import path from 'node:path'

export function loadConfig(env = process.env) {
  const password = env.FLOTA_PASSWORD_FILE
    ? readFileSync(env.FLOTA_PASSWORD_FILE, 'utf8').trim()
    : (env.FLOTA_PASSWORD || '')
  if (password.length < 10) {
    throw new Error('请设置 FLOTA_PASSWORD，至少 10 个字符 / FLOTA_PASSWORD must be at least 10 characters')
  }
  return {
    password,
    user: env.FLOTA_USER || 'flota',
    port: Number(env.PORT) || 8787,
    host: env.HOST || '0.0.0.0',
    dataDir: path.resolve(env.FLOTA_DATA || './data'),
    // 客户端同步设置里的“同步目录”，默认都是 /Flota/
    folder: (env.FLOTA_FOLDER || 'Flota').replace(/^\/+|\/+$/g, ''),
    // 只有前面确实有反向代理时才能打开，否则访问者可以伪造来源地址绕过登录限制
    trustProxy: env.FLOTA_TRUST_PROXY === '1',
    maxUploadBytes: (Number(env.FLOTA_MAX_UPLOAD_MB) || 200) * 1024 * 1024,
    full: env.FLOTA_FULL !== '0',
    sessionDays: Number(env.FLOTA_SESSION_DAYS) || 90,
  }
}
