import test from 'node:test'
import assert from 'node:assert/strict'
import { splitGraphemes, nextSmoothCount, DRAIN_DURATION_MS } from '../../src/utils/aiCore/smoothText.ts'
import rehypeCaret from '../../src/utils/aiCore/rehypeCaret.ts'
import { getRunningTool, groupCompletedTools } from '../../src/utils/aiCore/toolSummary.ts'

test('splitGraphemes 按字素切分，不拆开代理对、ZWJ emoji 与组合字符', () => {
  assert.deepEqual(splitGraphemes(''), [])
  assert.deepEqual(splitGraphemes('你好abc'), ['你', '好', 'a', 'b', 'c'])
  assert.deepEqual(splitGraphemes('新👩‍💻结束'), ['新', '👩‍💻', '结', '束'])
  assert.deepEqual(splitGraphemes('😀🇨🇳e\u0301'), ['😀', '🇨🇳', 'e\u0301'])
})

test('nextSmoothCount 在流式期间按 max(1, ceil(积压 / 14)) 逐帧放出', () => {
  // 积压 1~14 字：每帧 1 字
  assert.equal(nextSmoothCount({ shownCount: 0, totalCount: 1, active: true }), 1)
  assert.equal(nextSmoothCount({ shownCount: 0, totalCount: 14, active: true }), 1)
  // 积压 15 字：ceil(15/14) = 2
  assert.equal(nextSmoothCount({ shownCount: 0, totalCount: 15, active: true }), 2)
  // 积压 140 字：ceil(140/14) = 10
  assert.equal(nextSmoothCount({ shownCount: 10, totalCount: 150, active: true }), 20)
  // 已经追上时不越界
  assert.equal(nextSmoothCount({ shownCount: 20, totalCount: 20, active: true }), 20)
})

test('nextSmoothCount 在 active 变为 false 后于 200ms 内放完剩余文字', () => {
  // 剩余 20 字：50ms 放约 25%，100ms 放 50%，200ms 放完
  assert.equal(
    nextSmoothCount({ shownCount: 10, totalCount: 30, active: false, drainStartCount: 10, elapsedMs: 50 }),
    15
  )
  assert.equal(
    nextSmoothCount({ shownCount: 15, totalCount: 30, active: false, drainStartCount: 10, elapsedMs: 100 }),
    20
  )
  assert.equal(
    nextSmoothCount({ shownCount: 20, totalCount: 30, active: false, drainStartCount: 10, elapsedMs: DRAIN_DURATION_MS }),
    30
  )
  // 已展示进度高于时间进度时不回退
  assert.equal(
    nextSmoothCount({ shownCount: 25, totalCount: 30, active: false, drainStartCount: 10, elapsedMs: 20 }),
    25
  )
})

test('rehypeCaret 把光标插到最后一个文字节点后面，代码块末尾换行前也成立', () => {
  const paraTree: any = {
    type: 'root',
    children: [
      { type: 'element', tagName: 'p', properties: {}, children: [{ type: 'text', value: '第一段' }] },
      { type: 'text', value: '\n' },
      {
        type: 'element',
        tagName: 'p',
        properties: {},
        children: [
          { type: 'text', value: '第二段 ' },
          { type: 'element', tagName: 'strong', properties: {}, children: [{ type: 'text', value: '重点' }] },
        ],
      },
    ],
  }
  rehypeCaret({ fading: false })(paraTree)
  const strongChildren = paraTree.children[2].children[1].children
  assert.equal(strongChildren.length, 2)
  assert.equal(strongChildren[1].tagName, 'span')
  assert.deepEqual(strongChildren[1].properties.className, ['reply-caret'])

  const codeTree: any = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'pre',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'code',
            properties: {},
            children: [{ type: 'text', value: 'const x = 1\n' }],
          },
        ],
      },
    ],
  }
  rehypeCaret({ fading: true })(codeTree)
  const codeChildren = codeTree.children[0].children[0].children
  assert.equal(codeChildren[0].value, 'const x = 1')
  assert.deepEqual(codeChildren[1].properties.className, ['reply-caret', 'reply-caret-fading'])
  assert.equal(codeChildren[2].value, '\n')
})

test('toolSummary 识别进行中工具并把已完成工具按名称合并、失败项单独标出', () => {
  assert.equal(
    getRunningTool([
      { name: 'get_today_todos', done: true },
      { name: 'search_notes', done: false },
    ], null)?.name,
    'search_notes'
  )
  assert.equal(getRunningTool([], 'read_note')?.name, 'read_note')
  assert.equal(getRunningTool([{ name: 'read_note', done: true }], null), null)

  const grouped = groupCompletedTools([
    { name: 'get_today_todos', done: true, summary: '找到 3 条待办' },
    { name: 'search_notes', done: true, summary: '命中 2 篇' },
    { name: 'search_notes', done: true, summary: '命中 4 篇' },
    { name: 'web_search', done: true, error: '未开启联网搜索' },
  ])
  assert.equal(grouped.length, 3)
  assert.deepEqual(grouped.map((item) => [item.name, item.failed, item.count]), [
    ['get_today_todos', false, 1],
    ['search_notes', false, 2],
    ['web_search', true, 1],
  ])
  assert.deepEqual(grouped[1].summaries, ['命中 2 篇', '命中 4 篇'])
  assert.deepEqual(grouped[2].summaries, ['未开启联网搜索'])
})
