// 界面和服务器之间传参数：JSON 表达不了的几种值单独标记，其余原样
const TAG = '$flota'

const toBase64 = (bytes: Uint8Array) => {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

export function pack(value: unknown): unknown {
  if (value === undefined) return { [TAG]: 'undefined' }
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? null : value
  if (value instanceof Date) return { [TAG]: 'date', value: value.getTime() }
  if (value instanceof ArrayBuffer) return { [TAG]: 'buffer', value: toBase64(new Uint8Array(value)) }
  if (ArrayBuffer.isView(value)) return { [TAG]: 'bytes', value: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) }
  if (value instanceof Error) return { message: value.message }
  if (Array.isArray(value)) return value.map(pack)
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) if (item !== undefined) out[key] = pack(item)
  return out
}

export function unpack(value: any): any {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(unpack)
  switch (value[TAG]) {
    case 'undefined': return undefined
    case 'date': return new Date(value.value)
    case 'bytes': return fromBase64(value.value)
    case 'buffer': return fromBase64(value.value).buffer
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unpack(item)]))
}
