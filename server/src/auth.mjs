import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const COOKIE = 'flota_session'
const DAY = 24 * 3600 * 1000
const digest = text => createHash('sha256').update(String(text)).digest()
const same = (a, b) => timingSafeEqual(digest(a), digest(b))

/** 一户 IPv6 能随意换后 64 位，按前 64 位算同一个来源；IPv4 原样 */
function sourceOf(address) {
  if (!address.includes(':') || address.includes('.')) return address
  const [head, tail] = address.split('::')
  const parts = head.split(':').filter(Boolean)
  const rest = tail === undefined ? [] : tail.split(':').filter(Boolean)
  while (tail !== undefined && parts.length + rest.length < 8) parts.push('0')
  return [...parts, ...rest].slice(0, 4).join(':')
}

/** 每个来源地址连续输错太多次就先等一等。只记失败次数，正常使用不受影响。 */
export class LoginLimiter {
  constructor({ limit = 10, windowMs = 15 * 60 * 1000, now = Date.now } = {}) {
    Object.assign(this, { limit, windowMs, now, failures: new Map() })
  }

  blocked(source) {
    const address = sourceOf(source)
    const entry = this.failures.get(address)
    if (!entry) return false
    if (this.now() - entry.since > this.windowMs) {
      this.failures.delete(address)
      return false
    }
    return entry.count >= this.limit
  }

  fail(source) {
    const address = sourceOf(source)
    const now = this.now()
    if (this.failures.size > 5000) {
      for (const [key, entry] of this.failures) if (now - entry.since > this.windowMs) this.failures.delete(key)
      // 仍然太多说明正被大量地址扫描：丢掉最早的，内存不能无限涨
      while (this.failures.size > 5000) this.failures.delete(this.failures.keys().next().value)
    }
    const entry = this.failures.get(address)
    if (!entry || now - entry.since > this.windowMs) this.failures.set(address, { count: 1, since: now })
    else entry.count += 1
  }

  succeed(source) { this.failures.delete(sourceOf(source)) }
}

export class Auth {
  constructor({ user, password, secret, sessionDays, limiter = new LoginLimiter() }) {
    Object.assign(this, { user, password, sessionDays, limiter })
    // 密码参与签名：换密码之后，所有设备上的旧登录立即失效
    this.key = createHmac('sha256', secret).update(password).digest()
  }

  static newSecret() { return randomBytes(32).toString('hex') }

  sign(expires) { return createHmac('sha256', this.key).update(String(expires)).digest('base64url') }

  issue(now = Date.now()) {
    const expires = now + this.sessionDays * DAY
    return `${expires}.${this.sign(expires)}`
  }

  /** @returns {number} 剩余有效毫秒数，无效为 0 */
  remaining(token, now = Date.now()) {
    const [expires, signature] = String(token || '').split('.')
    if (!signature || !/^\d+$/.test(expires) || !same(signature, this.sign(expires))) return 0
    return Math.max(0, Number(expires) - now)
  }

  checkPassword(password) { return typeof password === 'string' && same(password, this.password) }

  checkBasic(header) {
    const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(header || '')
    if (!match) return false
    const text = Buffer.from(match[1], 'base64').toString('utf8')
    const colon = text.indexOf(':')
    if (colon < 0) return false
    const user = same(text.slice(0, colon), this.user)
    return this.checkPassword(text.slice(colon + 1)) && user
  }

  readCookie(header) {
    for (const part of String(header || '').split(';')) {
      const [name, ...value] = part.trim().split('=')
      if (name === COOKIE) return value.join('=')
    }
    return ''
  }

  cookie(token, secure) {
    const age = token ? this.sessionDays * 24 * 3600 : 0
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`
  }
}
