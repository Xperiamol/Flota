import test from 'node:test'
import assert from 'node:assert/strict'
import { countEditorWords } from '../../src/utils/wordStats.ts'

test('正文里的小于号不会吞掉后面的字', () => {
  const { wordCount } = countEditorWords('冷启动 < 甲乙丙\n\n丁戊己\n\n> 引用')
  assert.equal(wordCount, 3 + 3 + 3 + 2)
})

test('真正的标签、注释、链接地址不算字数', () => {
  assert.equal(countEditorWords('<span style="color:red">红字</span><br/><!-- 备注\n两行 -->').wordCount, 2)
  assert.equal(countEditorWords('[[笔记|别名]] [文字](https://a.com/b)').wordCount, 4)
})
