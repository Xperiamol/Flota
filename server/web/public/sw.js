// 断网时也能打开：页面先走网络、失败用缓存；带指纹的资源和笔记图片先用缓存。
// 笔记数据不在这里，由页面存进 IndexedDB。
const SHELL = 'flota-shell-1'
const FILES = 'flota-files-1'
const FILE_LIMIT = 300

self.addEventListener('install', event => event.waitUntil(caches.open(SHELL).then(cache => cache.add('/')).then(() => self.skipWaiting())))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name !== SHELL && name !== FILES) await caches.delete(name)
  await self.clients.claim()
})()))

async function cacheFirst(request, name, limit) {
  const cache = await caches.open(name)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.status === 200) {
    await cache.put(request, response.clone())
    if (limit) {
      const keys = await cache.keys()
      for (const key of keys.slice(0, Math.max(0, keys.length - limit))) await cache.delete(key)
    }
  }
  return response
}

async function page(request) {
  const cache = await caches.open(SHELL)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put('/', response.clone())
    return response
  } catch (error) {
    const cached = await cache.match('/')
    if (cached) return cached
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  // 点开附件也算导航，不能把它当成首页存下来
  if (request.mode === 'navigate' && !/^\/(?:files|dav|api|full|app)\//.test(url.pathname)) event.respondWith(page(request))
  else if (url.pathname.startsWith('/assets/')) event.respondWith(cacheFirst(request, SHELL, 200))
  // 录音按段读取，不进缓存；画布预览图会原地更新，也不缓存
  else if (/^\/files\/images\/(?!whiteboard-preview\/)/.test(url.pathname)) event.respondWith(cacheFirst(request, FILES, FILE_LIMIT))
})
