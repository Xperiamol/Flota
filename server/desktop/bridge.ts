// 浏览器里的 “electron”：电脑版的 preload.ts 原样编译进来，调用经网络发给服务器
import { pack, unpack } from './codec.ts'

const listeners = new Map<string, Set<(event: unknown, ...args: unknown[]) => void>>()

/** 到期提醒可能在界面加载完之前就到了，留着等界面来取 */
const REMINDER = 'todo-reminder:update'
let reminder: any = null

/** 只和这个浏览器有关的，不用问服务器 */
const LOCAL: Record<string, (...args: any[]) => unknown> = {
  'window:is-note-open': () => false,
  'window:is-always-on-top': () => false,
  'window:renderer-ready': () => true,
  'system:open-external': (url: string) => { if (/^https?:/.test(url)) window.open(url, '_blank', 'noopener') },
}

async function invoke(channel: string, ...args: unknown[]) {
  if (LOCAL[channel]) return LOCAL[channel](...args)
  const response = await fetch('/api/app/invoke', {
    method: 'POST', headers: { 'X-Flota': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ channel, args: pack(args) }),
  })
  const body = await response.json()
  if (response.status === 401) location.href = '/'
  if (!response.ok) throw new Error(body.message)
  return unpack(body.value)
}

export const ipcRenderer = {
  invoke,
  send: (channel: string, ...args: unknown[]) => { invoke(channel, ...args).catch(() => {}) },
  on(channel: string, listener: any) {
    if (!listeners.has(channel)) listeners.set(channel, new Set())
    listeners.get(channel).add(listener)
    if (channel === REMINDER && reminder) listener({}, ...unpack(reminder))
  },
  removeListener: (channel: string, listener: any) => { listeners.get(channel)?.delete(listener) },
  removeAllListeners: (channel: string) => { listeners.delete(channel) },
}
export const contextBridge = { exposeInMainWorld: (name: string, api: any) => { (window as any)[name] = { ...api, isWeb: true } } }
export const webUtils = { getPathForFile: () => '' }

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
new EventSource(`/api/app/events?tz=${encodeURIComponent(zone)}`).onmessage = ({ data }) => {
  const [channel, args] = JSON.parse(data)
  if (channel === REMINDER) reminder = args
  for (const listener of listeners.get(channel) ?? []) listener({}, ...unpack(args))
}

// 笔记里的图片和录音地址是 app://images/…，浏览器不认识这个协议：显示时换成服务器地址，笔记内容不变
const RESOURCE = /^app:\/\/(?=(?:images|audio|wallpaper|attachments)\/)/
const web = (url: string) => url.replace(RESOURCE, '/app/')
const fix = (element: Element) => {
  const src = element.getAttribute('src')
  if (src && RESOURCE.test(src)) element.setAttribute('src', web(src))
}
new MutationObserver((records) => {
  for (const { type, target, addedNodes } of records) {
    if (type === 'attributes') fix(target as Element)
    for (const node of addedNodes) if (node instanceof Element) { fix(node); node.querySelectorAll('[src^="app://"]').forEach(fix) }
  }
}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] })
const nativeFetch = window.fetch.bind(window)
window.fetch = (input, init) => nativeFetch(typeof input === 'string' ? web(input) : input, init)
