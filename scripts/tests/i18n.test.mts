import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { parse } from '@babel/parser'
import english from '../../src/locales/en-US.ui.ts'

const root = new URL('../../src/', import.meta.url)
const load = async (file) => (await import(`data:text/javascript;base64,${readFileSync(new URL(file, root)).toString('base64')}`)).default
const keysOf = (value, prefix = '') => Object.entries(value).flatMap(([key, child]) => (
  child && typeof child === 'object' ? keysOf(child, `${prefix}${key}.`) : [`${prefix}${key}`]))
const placeholders = (text) => (text.match(/\{\d+\}/g) || []).sort().join()

// 源码里所有 tr('…') 的原文
function sources() {
  const found = new Map()
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name))) {
    const visit = (node) => {
      if (!node || typeof node.type !== 'string') return
      if (node.type === 'CallExpression' && node.callee.name === 'tr' && node.arguments[0]?.type === 'StringLiteral') {
        found.set(node.arguments[0].value, file)
      }
      for (const child of Object.values(node)) Array.isArray(child) ? child.forEach(visit) : visit(child)
    }
    visit(parse(readFileSync(new URL(file, root), 'utf8'), { sourceType: 'module', plugins: ['jsx', 'typescript'] }).program)
  }
  return found
}

test('zh-CN 与 en-US 语言文件键完全一致', async () => {
  assert.deepEqual(keysOf(await load('locales/en-US.ts')).sort(), keysOf(await load('locales/zh-CN.ts')).sort())
})

test('每条 tr() 文案都有英文', () => {
  const missing = [...sources()].filter(([source]) => !(source in english)).map(([source, file]) => `${file}: ${source}`)
  assert.deepEqual(missing, [])
})

test('英文没有汉字残留，占位符不超出原文', () => {
  for (const [source, text] of Object.entries(english)) {
    const extra = placeholders(text).split(',').filter((p) => p && !source.includes(p))
    assert.deepEqual(extra, [], source)
  }
})
