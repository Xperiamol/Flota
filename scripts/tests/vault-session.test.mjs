import test from 'node:test'
import assert from 'node:assert/strict'
import { createVaultSession } from '../../src/utils/vaultSession.mjs'
import { openVaultFile, generateRecoveryCode, spaceKey } from '../../src/utils/noteVault.mjs'

const memoryStorage = () => {
  const data = new Map()
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
  }
}
const PASSWORD = 'correct horse battery'
const session = storage => createVaultSession({ storage, saveDelay: 10_000 })

test('编辑后锁定不丢内容，密文里没有明文', async () => {
  const storage = memoryStorage()
  const vault = session(storage)
  await vault.create(PASSWORD)
  const id = vault.add()
  vault.update(id, { title: '银行卡', content: '秘密内容-9527' })
  assert.equal(await vault.lock(), true)
  assert.equal(vault.getState().status, 'locked')
  assert.deepEqual(vault.getState().notes, [])
  assert.ok(!storage.getItem(spaceKey).includes('9527'))

  await assert.rejects(vault.unlock('wrong password!!'), /密码错误/)
  await vault.unlock(PASSWORD)
  assert.equal(vault.getState().notes[0].content, '秘密内容-9527')
})

test('锁定过程中交上来的最后输入也会保存', async () => {
  const storage = memoryStorage()
  const vault = session(storage)
  await vault.create(PASSWORD)
  const id = vault.add({ title: 'a' })
  vault.subscribe(() => {
    if (vault.getState().status === 'locking') vault.update(id, { content: '最后几个字' })
  })
  await vault.lock()
  await vault.unlock(PASSWORD)
  assert.equal(vault.getState().notes[0].content, '最后几个字')
})

test('空白条目不写盘，删除立即生效', async () => {
  const storage = memoryStorage()
  const vault = session(storage)
  await vault.create(PASSWORD)
  vault.add()
  const keep = vault.add({ title: '保留' })
  const drop = vault.add({ title: '删掉' })
  await vault.remove(drop)
  const file = await vault.exportFile()
  assert.deepEqual((await openVaultFile(file, PASSWORD)).map(n => n.id), [keep])
  await vault.lock()
  await vault.unlock(PASSWORD)
  assert.deepEqual(vault.getState().notes.map(n => n.title), ['保留'])
})

test('启用恢复码、继续编辑、重设密码后内容还在', async () => {
  const storage = memoryStorage()
  const vault = session(storage)
  await vault.create(PASSWORD)
  const id = vault.add({ title: '一' })
  const code = generateRecoveryCode()
  await vault.enableRecovery(code)
  assert.equal(vault.hasRecovery(), true)
  vault.update(id, { content: '启用之后写的' })
  await vault.lock()
  await assert.rejects(vault.resetPassword(generateRecoveryCode(), 'brand new password'), /恢复码不正确/)
  await vault.resetPassword(code, 'brand new password')
  await assert.rejects(vault.unlock(PASSWORD), /密码错误/)
  await vault.unlock('brand new password')
  assert.equal(vault.getState().notes[0].content, '启用之后写的')
})

test('导入不覆盖本机内容，重复导入不产生副本', async () => {
  const phone = session(memoryStorage())
  await phone.create('phone password 1')
  const id = phone.add({ title: '手机', content: '手机版本' })
  const file = await phone.exportFile()

  const vault = session(memoryStorage())
  await vault.create(PASSWORD)
  vault.add({ id, title: '电脑', content: '电脑版本' })
  assert.equal(await vault.importFile(file, 'phone password 1'), 1)
  assert.deepEqual(vault.getState().notes.map(n => n.content).sort(), ['手机版本', '电脑版本'].sort())
  assert.equal(await vault.importFile(file, 'phone password 1'), 0)
  await assert.rejects(vault.importFile(file, 'nope nope nope'), /文件密码错误/)
})

test('别处改过密文时拒绝覆盖', async () => {
  const storage = memoryStorage()
  const vault = session(storage)
  await vault.create(PASSWORD)
  vault.add({ title: 'x' })
  storage.setItem(spaceKey, 'FLOTA-LOCK-1:changed')
  await assert.rejects(vault.flush(), /别处更改/)
  assert.equal(storage.getItem(spaceKey), 'FLOTA-LOCK-1:changed')
  assert.equal(await vault.lock(), false)
  assert.equal(vault.getState().status, 'unlocked')
})
