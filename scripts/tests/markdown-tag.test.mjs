import test from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import tag from '../../src/markdown/plugins/tag.ts'

const tags = (text) => [...new MarkdownIt().use(tag).render(text).matchAll(/data-tag="([^"]+)"/g)].map((match) => match[1])

test('标签在行首、行尾、独占一行和中文标点旁都能识别', () => {
  assert.deepEqual(tags('#标签'), ['标签'])
  assert.deepEqual(tags('前 #甲 后'), ['甲'])
  assert.deepEqual(tags('行尾 #甲\n下一行 #乙'), ['甲', '乙'])
  assert.deepEqual(tags('（#甲），#乙。'), ['甲', '乙'])
})

test('网址锚点、标题和纯数字不是标签', () => {
  assert.deepEqual(tags('https://a.com/x#part'), [])
  assert.deepEqual(tags('# 标题'), [])
  assert.deepEqual(tags('第 #1 名'), [])
  assert.deepEqual(tags('C#语言'), [])
})
