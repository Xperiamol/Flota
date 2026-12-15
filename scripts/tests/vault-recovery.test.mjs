import test from 'node:test'
import assert from 'node:assert/strict'
import { generateRecoveryCode, openLocalSpace, sealNote, saveLocalSpace, enableSpaceRecovery, resetSpacePassword, openVaultFile } from '../../src/utils/noteVault.mjs'

test('recovery migrates existing data, preserves later changes and rejects outdated credentials', async () => {
  const notes = [{ id: 'a', title: '隐私', content: '正文', tags: [], createdAt: 1, updatedAt: 2 }]
  const password = 'original password'
  const replacement = 'replacement password'
  const original = await sealNote(notes, password)
  const code = generateRecoveryCode()
  assert.match(code, /^(?:[0-9A-F]{8}-){3}[0-9A-F]{8}$/)
  const enabled = await enableSpaceRecovery(original, password, code)
  await assert.rejects(() => enableSpaceRecovery(original, replacement, code))
  const opened = await openLocalSpace(enabled, password)
  assert.deepEqual(opened.notes, notes)
  const changed = [{ ...notes[0], content: '修改后正文' }]
  const updated = await saveLocalSpace(enabled, changed, opened.dataKey)
  await assert.rejects(() => resetSpacePassword(updated, generateRecoveryCode(), replacement))
  const reset = await resetSpacePassword(updated, code.replaceAll('-', '').toLowerCase(), replacement)
  await assert.rejects(() => openLocalSpace(reset, password))
  assert.deepEqual((await openLocalSpace(reset, replacement)).notes, changed)
  const nextCode = generateRecoveryCode()
  const rotated = await enableSpaceRecovery(reset, replacement, nextCode)
  await assert.rejects(() => resetSpacePassword(rotated, code, password))
  const final = await resetSpacePassword(rotated, nextCode, password)
  assert.deepEqual((await openLocalSpace(final, password)).notes, changed)
  assert.deepEqual(await openVaultFile(await sealNote(changed, password), password), changed)
})
