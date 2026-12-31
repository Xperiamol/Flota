// 一张键值表：state 是上次的列表，note: 是正文缓存，draft: / todo: 是还没发出去的修改
let opening
const open = () => (opening ||= new Promise((resolve, reject) => {
  const request = indexedDB.open('flota', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('kv')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
}))

async function run(mode, action) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('kv', mode)
    const request = action(transaction.objectStore('kv'))
    transaction.oncomplete = () => resolve(request?.result)
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
}

export const get = key => run('readonly', store => store.get(key))
export const set = (key, value) => run('readwrite', store => store.put(value, key))
export const del = key => run('readwrite', store => store.delete(key))
export const clear = () => run('readwrite', store => store.clear())
export async function entries(prefix) {
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`)
  const [keys, values] = await Promise.all([run('readonly', s => s.getAllKeys(range)), run('readonly', s => s.getAll(range))])
  return keys.map((key, i) => [key.slice(prefix.length), values[i]])
}
