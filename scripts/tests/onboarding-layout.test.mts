import test from 'node:test'
import assert from 'node:assert/strict'
import { TOUR_LAYOUT, computeTourLayout } from '../../src/utils/onboardingLayout.ts'

const { margin } = TOUR_LAYOUT
const sidebarButton = top => ({ left: 16, top, width: 36, height: 36 })

const assertInside = (layout, viewportWidth, viewportHeight) => {
  assert.ok(layout.left >= margin && layout.left + layout.width <= viewportWidth - margin, `横向越界 ${JSON.stringify(layout)}`)
  assert.ok(layout.top >= margin && layout.top + layout.height <= viewportHeight - margin, `纵向越界 ${JSON.stringify(layout)}`)
}

const overlapsHole = ({ left, top, width, height, hole }) => Boolean(hole)
  && left < hole.x + hole.width && left + width > hole.x && top < hole.y + hole.height && top + height > hole.y

test('900×600：侧栏目标的卡片放在右侧，含靠底部的设置按钮', () => {
  for (const top of [60, 180, 548]) {
    const layout = computeTourLayout({ viewportWidth: 900, viewportHeight: 600, rect: sidebarButton(top), cardHeight: 300 })
    assert.equal(layout.placement, 'right')
    assertInside(layout, 900, 600)
    assert.equal(overlapsHole(layout), false)
  }
})

test('右上角目标的卡片放在左侧', () => {
  const rect = { left: 840, top: 6, width: 28, height: 28 }
  const layout = computeTourLayout({ viewportWidth: 900, viewportHeight: 600, rect, cardHeight: 300 })
  assert.equal(layout.placement, 'left')
  assert.ok(layout.left + layout.width < rect.left)
  assertInside(layout, 900, 600)
})

test('目标缺失、隐藏或在窗口外时居中且不画高亮框', () => {
  for (const rect of [null, { left: 0, top: 0, width: 0, height: 0 }, sidebarButton(900), { left: -80, top: 40, width: 36, height: 36 }]) {
    const layout = computeTourLayout({ viewportWidth: 900, viewportHeight: 600, rect, cardHeight: 300 })
    assert.equal(layout.placement, 'center')
    assert.equal(layout.hole, null)
    assertInside(layout, 900, 600)
  }
})

test('内容比窗口高时限制卡片高度', () => {
  const layout = computeTourLayout({ viewportWidth: 500, viewportHeight: 400, rect: sidebarButton(300), cardHeight: 700 })
  assert.equal(layout.height, 400 - margin * 2)
  assertInside(layout, 500, 400)
})

test('两侧放不下时改放下方或上方，都放不下就居中', () => {
  const at = (top, viewportHeight) => computeTourLayout({ viewportWidth: 360, viewportHeight, rect: { left: 160, top, width: 40, height: 40 }, cardHeight: 260 })
  for (const [layout, placement] of [[at(20, 600), 'below'], [at(540, 600), 'above']] as const) {
    assert.equal(layout.placement, placement)
    assert.equal(overlapsHole(layout), false)
    assertInside(layout, 360, 600)
  }
  assert.equal(at(150, 360).placement, 'center')
  assert.equal(at(150, 360).hole, null)
})
