import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parse } from '@babel/parser'

const require = createRequire(import.meta.url)
const english = require('../../electron/locales/en-US.main.js')
const { tr, setMainLanguage, getMainLanguage } = require('../../electron/utils/mainTr.js')

const root = new URL('../../electron/', import.meta.url)
const placeholders = (text) => (text.match(/\{\d+\}/g) || []).sort().join()

// electron/ 源码里所有 tr('…') 的原文
function sources() {
  const found = new Map()
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(c?m?js)$/.test(name))) {
    const visit = (node) => {
      if (!node || typeof node.type !== 'string') return
      if (node.type === 'CallExpression' && node.callee.name === 'tr' && node.arguments[0]?.type === 'StringLiteral') {
        found.set(node.arguments[0].value, file)
      }
      for (const child of Object.values(node)) Array.isArray(child) ? child.forEach(visit) : visit(child)
    }
    visit(parse(readFileSync(new URL(file, root), 'utf8'), { sourceType: 'unambiguous' }).program)
  }
  return found
}

test('electron/ 下每条 tr() 文案都有英文', () => {
  const found = sources()
  assert.ok(found.size > 0)
  const missing = [...found]
    .filter(([source]) => !Object.prototype.hasOwnProperty.call(english, source))
    .map(([source, file]) => `${file}: ${source}`)
  assert.deepEqual(missing, [])
})

test('主进程英文表没有汉字残留，占位符不超出原文', () => {
  for (const [source, text] of Object.entries<string>(english)) {
    assert.equal(/[\u4e00-\u9fff]/.test(text), false, `${source} -> ${text}`)
    const extra = placeholders(text).split(',').filter((p) => p && !source.includes(p))
    assert.deepEqual(extra, [], source)
  }
})

test('中文环境与未知语言下 tr() 原样返回原文', () => {
  const previous = getMainLanguage()
  try {
    assert.equal(getMainLanguage(), 'zh-CN')
    setMainLanguage(undefined)
    assert.equal(getMainLanguage(), 'zh-CN')
    assert.equal(tr('导出笔记'), '导出笔记')
    assert.equal(tr('已更新 {0} 条笔记', 3), '已更新 3 条笔记')

    setMainLanguage('zh-CN')
    for (const source of Object.keys(english)) {
      assert.equal(tr(source), source)
    }

    setMainLanguage('en-US')
    assert.equal(tr('导出笔记'), 'Export Note')
    assert.equal(tr('已更新 {0} 条笔记', 3), 'Updated 3 note(s)')
    assert.equal(tr('toString'), 'toString')
  } finally {
    setMainLanguage(previous)
  }
})
