import test from 'node:test'
import assert from 'node:assert/strict'
import {
  displayWidth,
  truncateLabel,
  selectVisibleLabels,
} from '../../plugins/examples/knowledge-graph/view/linkGraph.js'
import { groupTagsForDisplay } from '../../src/utils/tagFilterUtils.mjs'
import { buildTimelineBottomMask } from '../../src/hooks/useScrollFade.js'

test('知识图谱标签宽度：中文按 1、英文按 0.5 计算，超过 16 截断加省略号', () => {
  assert.equal(displayWidth('笔记'), 2)
  assert.equal(displayWidth('Flota'), 2.5)
  assert.equal(displayWidth('产品架构设计文档'), 8)
  assert.equal(truncateLabel('产品架构设计文档', 16), '产品架构设计文档')
  // 刚好 16 个汉字不截断
  const exact16 = '一二三四五六七八九十甲乙丙丁戊己'
  assert.equal(truncateLabel(exact16, 16), exact16)
  // 超过 16 个汉字截断并加 …
  const longZh = '这是一个超级超级超长的测试标题用来验证截断'
  const cutZh = truncateLabel(longZh, 16)
  assert.ok(cutZh.endsWith('…'))
  assert.ok(displayWidth(cutZh.slice(0, -1)) <= 16)
  // 英文按半个字算：32 个 ASCII 刚好 16 宽，不截断；33 个截断
  const ascii32 = 'a'.repeat(32)
  assert.equal(truncateLabel(ascii32, 16), ascii32)
  const ascii33 = 'a'.repeat(33)
  assert.equal(truncateLabel(ascii33, 16), `${'a'.repeat(32)}…`)
  // 混排截断不留尾随空格
  const mixed = 'SQLite WAL mode performance tuning guide for local desktop apps'
  const cutMixed = truncateLabel(mixed, 16)
  assert.ok(cutMixed.endsWith('…'))
  assert.ok(!cutMixed.endsWith(' …'))
  assert.ok(displayWidth(cutMixed.slice(0, -1)) <= 16)
})

test('知识图谱标签避让：按度数从高到低放置，重叠低度数隐藏，悬停或放大后显示', () => {
  const nodes = [
    { key: 'n0', kind: 'note', title: '低度数重叠节点' },
    { key: 'n1', kind: 'note', title: '高度数核心节点' },
    { key: 'n2', kind: 'note', title: '远处独立节点' },
  ]
  const positions = [
    { x: 100, y: 100 },
    { x: 108, y: 104 }, // 与 n0 标签框重叠
    { x: 420, y: 300 }, // 远离，不重叠
  ]
  const degree = [1, 5, 1]
  const candidates = new Set([0, 1, 2])

  // 默认缩放：n1 度数更高被放置，n0 与其重叠被隐藏，n2 不重叠正常显示
  const visible = selectVisibleLabels({ nodes, positions, degree, scale: 1, candidates })
  assert.equal(visible.has(1), true)
  assert.equal(visible.has(2), true)
  assert.equal(visible.has(0), false)

  // 悬停 n0：n0 作为 priority 强制显示
  const onHover = selectVisibleLabels({
    nodes,
    positions,
    degree,
    scale: 1,
    candidates,
    priorityIndices: [0],
  })
  assert.equal(onHover.has(0), true)

  // 放大到阈值以上：所有候选标签都显示
  const zoomed = selectVisibleLabels({
    nodes,
    positions,
    degree,
    scale: 1.5,
    candidates,
    labelAllScale: 1.4,
  })
  assert.equal(zoomed.has(0), true)
  assert.equal(zoomed.has(1), true)
  assert.equal(zoomed.has(2), true)
})

test('TagFilter 分组前缀与第一个子标签合并为不可拆单元', () => {
  const input = [
    { name: '日常', depth: 0, isVirtual: false },
    { name: '项目', depth: 0, isVirtual: true },
    { name: '项目/Flota', depth: 1, isVirtual: false },
    { name: '项目/设计', depth: 1, isVirtual: false },
    { name: '孤立组', depth: 0, isVirtual: true },
    { name: '阅读', depth: 0, isVirtual: false },
  ]
  const grouped = groupTagsForDisplay(input)
  assert.deepEqual(grouped, [
    { type: 'single', tag: input[0] },
    { type: 'groupHead', prefix: input[1], firstChild: input[2] },
    { type: 'single', tag: input[3] },
    { type: 'single', tag: input[4] },
    { type: 'single', tag: input[5] },
  ])
})

test('时间轴底部渐变遮罩：底部缝隙完全透明且在输入框上方渐隐，适配所有主题', () => {
  const mask = buildTimelineBottomMask(100)
  assert.match(mask, /^linear-gradient\(to bottom,/)
  assert.match(mask, /transparent 100%\)$/)
  // 渐隐起点高于透明终点，且透明终点覆盖底部 12px 缝隙（>= 14px）
  const matches = [...mask.matchAll(/calc\(100% - (\d+)px\)/g)].map((m) => Number(m[1]))
  assert.equal(matches.length, 2)
  assert.ok(matches[0] > matches[1], `fadeStart(${matches[0]}) should be > fadeEnd(${matches[1]})`)
  assert.ok(matches[1] >= 14, `fadeEnd(${matches[1]}) should cover bottom 12px dock padding`)
})
