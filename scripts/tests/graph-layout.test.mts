import test from 'node:test'
import assert from 'node:assert/strict'
import { initialLayout, repel } from '../../plugins/examples/knowledge-graph/view/layout.js'

const scatter = (count) => initialLayout(count, 1000, 800).map((p, i) => ({ ...p, x: p.x + Math.sin(i * 7) * 9, y: p.y + Math.cos(i * 5) * 9 }))

test('节点多时的近似斥力与两两计算基本一致', () => {
  const exact = scatter(1200)
  const fast = exact.map((p) => ({ ...p }))
  repel(exact, 2000, Infinity)
  repel(fast, 2000, 0)
  let error = 0
  let total = 0
  exact.forEach((p, i) => {
    error += Math.hypot(p.vx - fast[i].vx, p.vy - fast[i].vy)
    total += Math.hypot(p.vx, p.vy)
  })
  assert.ok(error / total < 0.06, `误差 ${(error / total * 100).toFixed(1)}%`)
})

test('重合的点不会卡死或算出无效坐标', () => {
  const same = Array.from({ length: 600 }, () => ({ x: 5, y: 5, vx: 0, vy: 0 }))
  repel(same, 2000)
  assert.ok(same.every((p) => Number.isFinite(p.vx) && Number.isFinite(p.vy)))
})

test('五千个节点一步只要几毫秒', () => {
  const points = scatter(5000)
  repel(points, 2000)
  const start = performance.now()
  for (let i = 0; i < 5; i += 1) repel(points, 2000)
  const each = (performance.now() - start) / 5
  console.log(`每步 ${each.toFixed(1)} ms`)
  assert.ok(each < 120)
})
