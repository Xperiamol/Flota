import test from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import callout from '../../src/markdown/plugins/callout.ts'

const render = text => new MarkdownIt({ breaks: true }).use(callout).render(text)
const parts = html => ({
  title: /callout-title">([^]*?)<\/span>/.exec(html)[1],
  body: /callout-content">([^]*?)<\/div>/.exec(html)[1].replace(/\s+/g, ' ').trim(),
})

test('提示块的标记和标题不会在正文里再出现一次', () => {
  assert.deepEqual(parts(render('> [!tip] 排版建议\n> 正文**粗**\n> 第二行')), { title: '排版建议', body: '<p>正文<strong>粗</strong><br> 第二行</p>' })
  assert.deepEqual(parts(render('> [!warning] 只有标题')), { title: '只有标题', body: '' })
})

test('没写标题时用类型名，正文不会被当成标题', () => {
  const { title, body } = parts(render('> [!note]\n> 仅正文'))
  assert.notEqual(title, '仅正文')
  assert.equal(body, '<p>仅正文</p>')
})

test('标题里的 HTML 按文字显示，普通引用不受影响', () => {
  assert.equal(parts(render('> [!note] <b>x</b>')).title, '&lt;b&gt;x&lt;/b&gt;')
  assert.match(render('> 普通引用'), /<blockquote>\s*<p>普通引用<\/p>/)
})
