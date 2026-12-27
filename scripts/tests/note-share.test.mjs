import test from 'node:test'
import assert from 'node:assert/strict'
import { plainText, redactPrivateLinks } from '../../src/utils/noteShare.mjs'

test('复制文字去掉 Markdown 记号，清单转成勾选框', () => {
  const source = '# 周会\n\n**重点**和*斜体*，见[链接](https://a.example)。\n\n- [x] 整理\n- [ ] 排期\n- 一项\n> 引用\n\n---\n![图](images/a.png)'
  assert.equal(plainText('周会', source), '周会\n\n重点和斜体，见链接。\n\n☑ 整理\n☐ 排期\n一项\n引用\n\n图')
})

test('双链只留目标标题，代码块原样保留，转义字符还原', () => {
  assert.equal(plainText('', '看 [[读书笔记#第一章|别名]] 和 \\[\\[周会\\]\\]'), '看 读书笔记 和 周会')
  assert.equal(plainText('标题', '```js\nconst a_b = **1**\n```'), '标题\n\nconst a_b = **1**')
  assert.equal(plainText('', 'a\\*b\\*c snake_case_name <span style="color:red">红</span>'), 'a*b*c snake_case_name 红')
})

test('表格去掉分隔行', () => {
  assert.equal(plainText('', '| 事项 | 人 |\n|---|---|\n| 同步 | 小林 |'), '| 事项 | 人 |\n| 同步 | 小林 |')
})

test('分享内容里不留上锁笔记的标题和链接', () => {
  const targets = [{ id: 7, sync_id: 'abc', title: '私密日记' }, { id: 8, sync_id: 'dup', title: null }]
  const source = '看 [[私密日记]]、[[私密日记#细节|别名]]、![[私密日记]]、[[7]]、[点这里](app://note/abc)、<a href="app://note/dup">x</a>'
  const redacted = redactPrivateLinks(source, targets)
  for (const secret of ['私密日记', '别名', '点这里', 'abc', 'dup']) assert.ok(!redacted.includes(secret), secret)
  const open = '留下 [[公开笔记]] 和 [公开](app://note/pub)'
  assert.equal(redactPrivateLinks(open, targets), open)
})
