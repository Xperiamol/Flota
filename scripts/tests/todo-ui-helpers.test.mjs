import test from 'node:test'
import assert from 'node:assert/strict'
import { computeScrollFade, buildScrollFadeMask } from '../../src/hooks/useScrollFade.js'
import { getPluginInitial, buildPluginTooltip, findDuplicatePluginIconIds } from '../../src/utils/sidebarPluginIcons.mjs'
import { quadrantRowWeights } from '../../src/utils/todoDisplayUtils.js'

test('computeScrollFade 与 buildScrollFadeMask 在首尾和中间状态输出正确渐隐', () => {
  assert.deepEqual(computeScrollFade(0, 300, 280), { top: false, bottom: false })
  assert.deepEqual(computeScrollFade(0, 300, 301), { top: false, bottom: false })
  assert.deepEqual(computeScrollFade(0, 300, 500), { top: false, bottom: true })
  assert.deepEqual(computeScrollFade(40, 300, 500), { top: true, bottom: true })
  assert.deepEqual(computeScrollFade(200, 300, 500), { top: true, bottom: false })
  assert.deepEqual(computeScrollFade(199.5, 300, 500), { top: true, bottom: false })

  assert.equal(buildScrollFadeMask({ top: false, bottom: false }), 'none')
  assert.equal(
    buildScrollFadeMask({ top: false, bottom: true }),
    'linear-gradient(to bottom, #000 0, #000 calc(100% - 16px), transparent 100%)'
  )
  assert.equal(
    buildScrollFadeMask({ top: true, bottom: false }),
    'linear-gradient(to bottom, transparent 0, #000 16px, #000 100%)'
  )
  assert.equal(
    buildScrollFadeMask({ top: true, bottom: true }),
    'linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%)'
  )
})

test('quadrantRowWeights 每行取较多的条数并夹在 [3, 8]', () => {
  assert.deepEqual(quadrantRowWeights({}), [3, 3])
  assert.deepEqual(quadrantRowWeights({
    urgent_important: [1, 2],
    not_urgent_important: [1, 2],
    urgent_not_important: [1],
    not_urgent_not_important: Array.from({ length: 17 }),
  }), [3, 8])
  assert.deepEqual(quadrantRowWeights({
    urgent_important: Array.from({ length: 5 }),
    not_urgent_important: [1],
    urgent_not_important: Array.from({ length: 4 }),
    not_urgent_not_important: Array.from({ length: 6 }),
  }), [5, 6])
  assert.deepEqual(quadrantRowWeights({
    urgent_important: Array.from({ length: 20 }),
    not_urgent_important: [],
    urgent_not_important: [],
    not_urgent_not_important: [],
  }), [8, 3])
})

test('侧栏插件图标去重与首字/Tooltip 生成', () => {
  assert.equal(getPluginInitial('读书清单'), '读')
  assert.equal(getPluginInitial('reading list'), 'R')
  assert.equal(getPluginInitial('  flota-kanban'), 'F')
  assert.equal(getPluginInitial('📚 书单'), '书')
  assert.equal(getPluginInitial(''), '')

  assert.equal(buildPluginTooltip('读书清单', ''), '读书清单')
  assert.equal(buildPluginTooltip('读书清单', '读书清单'), '读书清单')
  assert.equal(buildPluginTooltip('知识图谱', '查看笔记关联'), '知识图谱 · 查看笔记关联')
  assert.equal(buildPluginTooltip('知识图谱', '知识图谱视图'), '知识图谱视图')

  const BookIcon = () => null
  const GraphIcon = () => null
  const dupes = findDuplicatePluginIconIds([
    { id: 'notes', iconKey: BookIcon, isPluginItem: false },
    { id: 'w1', iconKey: BookIcon, isPluginItem: true },
    { id: 'p1', iconKey: GraphIcon, isPluginItem: true },
    { id: 'w2', iconKey: BookIcon, isPluginItem: true },
    { id: 'w3', iconKey: BookIcon, isPluginItem: true },
  ])
  assert.deepEqual([...dupes], ['w2', 'w3'])
})
