import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getContrastRatio } from '@mui/system/colorManipulator'
import { chipColors, DARK_CHIP_BACKGROUND } from '../../src/utils/chipColors.mjs'

const read = (file) => readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8')
const hex = (text) => [...text.matchAll(/color: '(#[0-9a-f]{6})'/gi)].map((m) => m[1])
const presets = [
  ...hex(read('components/settings/Settings.jsx').split('const themeColorPresets = [')[1].split('];')[0]),
  ...hex(read('utils/priorityUtils.js')),
  '#9c27b0', // 待办行里的标签
  // 标签名算出来的颜色：色相一圈，取饱和度和亮度范围的两端
  ...Array.from({ length: 36 }, (_, i) => [`hsl(${i * 10}, 60%, 45%)`, `hsl(${i * 10}, 80%, 54%)`]).flat(),
]

test('深色模式下所有预设色的标签文字对比度至少 4.5:1', () => {
  assert.ok(presets.length > 80)
  for (const color of presets) {
    const { color: text } = chipColors(color, true)
    assert.ok(getContrastRatio(text, DARK_CHIP_BACKGROUND) >= 4.5, `${color} -> ${text}`)
  }
})

test('浅色模式保持原色', () => {
  for (const color of presets) assert.equal(chipColors(color, false).color, color)
})
