// Portable envelope shared with Android. Byte layout is salt | nonce | ciphertext | GCM tag.
import { tr } from './tr.mjs'
import { vaultPrefix } from '../../electron/utils/notePrivacy.mjs'
export { vaultPrefix }
export const spaceKey = 'flota.private-space.v1'
const SPACE_PREFIX = 'FLOTA-SPACE-2:'
const randomHex = size => Array.from(crypto.getRandomValues(new Uint8Array(size)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
export const generateRecoveryCode = () => randomHex(16).match(/.{8}/g).join('-')
function recoverySecret(code) {
  const normalized = code.replace(/[\s-]/g, '').toUpperCase()
  if (!/^[0-9A-F]{32}$/.test(normalized)) throw Error(tr('恢复码格式不正确'))
  return normalized
}
export const hasSpaceRecovery = value => value.startsWith(SPACE_PREFIX)
const parseSpace = value => JSON.parse(value.slice(SPACE_PREFIX.length))
const packSpace = envelope => SPACE_PREFIX + JSON.stringify(envelope)
function requireDataKey(value) {
  if (typeof value !== 'string' || !/^[0-9A-F]{64}$/.test(value)) throw Error(tr('密码箱密钥不正确'))
  return value
}
export async function openLocalSpace(value, password) {
  if (!hasSpaceRecovery(value)) return { notes: await openVaultFile(value, password), dataKey: password }
  const envelope = parseSpace(value)
  const dataKey = requireDataKey(await decrypt(envelope.password, password))
  return { notes: await openVaultFile(envelope.data, dataKey), dataKey }
}
export async function saveLocalSpace(previous, notes, dataKey) {
  const data = await sealNote(notes, dataKey)
  await openVaultFile(data, dataKey)
  return hasSpaceRecovery(previous) ? packSpace({ ...parseSpace(previous), data }) : data
}
export async function enableSpaceRecovery(value, password, code) {
  const current = await openLocalSpace(value, password)
  const dataKey = randomHex(32)
  const data = await saveLocalSpace('', current.notes, dataKey)
  const recovery = await sealNote(dataKey, recoverySecret(code))
  const wrapped = await sealNote(dataKey, password)
  return packSpace({ data, recovery, password: wrapped })
}
export async function resetSpacePassword(value, code, newPassword) {
  if (!hasSpaceRecovery(value) || newPassword.length < 10) throw Error(tr('无法重设密码'))
  const envelope = parseSpace(value)
  const dataKey = requireDataKey(await decrypt(envelope.recovery, recoverySecret(code)))
  await openVaultFile(envelope.data, dataKey)
  return packSpace({ ...envelope, password: await sealNote(dataKey, newPassword) })
}
const utf8 = new TextEncoder()
async function keyFor(password, salt) {
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
export async function sealNote(note, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await keyFor(password, salt)
  const data = utf8.encode(JSON.stringify(note))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data)
  const bytes = new Uint8Array(28 + encrypted.byteLength)
  bytes.set(salt)
  bytes.set(iv, 16)
  bytes.set(new Uint8Array(encrypted), 28)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return vaultPrefix + btoa(binary)
}
async function decrypt(content, password) {
  if (!content.startsWith(vaultPrefix)) throw Error(tr('无法识别的格式'))
  const bytes = Uint8Array.from(atob(content.slice(vaultPrefix.length)), c => c.charCodeAt(0))
  const key = await keyFor(password, bytes.slice(0, 16))
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(16, 28) }, key, bytes.slice(28))
  return JSON.parse(new TextDecoder().decode(data))
}
export async function openVaultFile(content, password) {
  const notes = await decrypt(content.trim(), password)
  if (!Array.isArray(notes) || notes.some(n => !n || typeof n.id !== 'string' ||
      typeof n.title !== 'string' || typeof n.content !== 'string' ||
      !Array.isArray(n.tags) || !n.tags.every(t => typeof t === 'string') ||
      !Number.isSafeInteger(n.createdAt) || !Number.isSafeInteger(n.updatedAt)) ||
      new Set(notes.map(n => n.id)).size !== notes.length) throw Error(tr('密码箱文件格式不正确'))
  return notes
}
export async function openNote(content, password) {
  const note = await decrypt(content, password)
  if (!['title','content','tags'].every(k => typeof note[k] === 'string')) throw Error(tr('笔记格式不正确'))
  return note
}
