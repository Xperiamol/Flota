import assert from 'node:assert/strict'
import test from 'node:test'
import { formatShortcutDisplay } from '../../src/utils/shortcutUtils.ts'

test('macOS displays native symbols for each modifier', () => {
  assert.equal(formatShortcutDisplay('CmdOrCtrl+Shift+Alt+Ctrl+K', 'MacIntel'), '⌘ + ⇧ + ⌥ + ⌃ + K')
  assert.equal(formatShortcutDisplay('Meta+N', 'macOS'), '⌘ + N')
})

test('native editing shortcuts display the Command key on macOS', () => {
  assert.equal(formatShortcutDisplay('Ctrl+Shift+Z', 'MacIntel', { nativeEditing: true }), '⌘ + ⇧ + Z')
})

test('Windows and Linux retain the existing shortcut display', () => {
  for (const platform of ['Win32', 'Linux x86_64']) {
    assert.equal(formatShortcutDisplay('CmdOrCtrl+Shift+K', platform), 'Ctrl + Shift+K')
    assert.equal(formatShortcutDisplay('Ctrl+Z', platform, { nativeEditing: true }), 'Ctrl + Z')
    assert.equal(formatShortcutDisplay('', platform), '')
  }
})
