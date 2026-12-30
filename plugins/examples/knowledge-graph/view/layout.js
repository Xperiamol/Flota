// 力导向布局。纯函数，无外部依赖。
// 节点少时两两计算斥力；节点多时用四叉树把远处的一片当成一个点算（Barnes–Hut），
// 几千篇笔记也能一帧算完，不然每帧要算上千万对。

const EXACT_BELOW = 400
const THETA2 = 0.7 * 0.7
const MAX_DEPTH = 24

const repelExact = (positions, strength) => {
  const n = positions.length
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const dx = positions[j].x - positions[i].x
      const dy = positions[j].y - positions[i].y
      const d2 = Math.max(0.01, dx * dx + dy * dy)
      const d = Math.sqrt(d2)
      const f = strength / d2
      positions[i].vx -= (dx / d) * f
      positions[i].vy -= (dy / d) * f
      positions[j].vx += (dx / d) * f
      positions[j].vy += (dy / d) * f
    }
  }
}

const buildTree = (positions) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  positions.forEach(({ x, y }) => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  })
  const rootHalf = Math.max(maxX - minX, maxY - minY, 1) / 2 + 1
  const rootX = (minX + maxX) / 2
  const rootY = (minY + maxY) / 2
  // 每格：mass 点数，sx / sy 坐标和，leaf 只有一个点时是它的下标，kids 四个子格（0 表示没有）
  const tree = { mass: [0], sx: [0], sy: [0], leaf: [-1], width: [rootHalf * 2], kids: [0, 0, 0, 0] }
  const { mass, sx, sy, leaf, width, kids } = tree
  const childFor = (cell, quadrant, half) => {
    const slot = cell * 4 + quadrant
    if (!kids[slot]) {
      kids[slot] = mass.length
      mass.push(0); sx.push(0); sy.push(0); leaf.push(-1); width.push(half)
      kids.push(0, 0, 0, 0)
    }
    return kids[slot]
  }
  const add = (cell, { x, y }) => { mass[cell] += 1; sx[cell] += x; sy[cell] += y }

  positions.forEach((point, index) => {
    let cell = 0
    let x = rootX
    let y = rootY
    let half = rootHalf
    for (let depth = 0; ; depth += 1) {
      if (mass[cell] === 0) { add(cell, point); leaf[cell] = index; return }
      add(cell, point)
      if (depth >= MAX_DEPTH) { leaf[cell] = -1; return } // 几乎重合的点：当成一团
      if (leaf[cell] >= 0) {
        const old = leaf[cell]
        const moved = positions[old]
        leaf[cell] = -1
        const child = childFor(cell, (moved.x >= x ? 1 : 0) + (moved.y >= y ? 2 : 0), half)
        add(child, moved)
        leaf[child] = old
      }
      const right = point.x >= x
      const below = point.y >= y
      cell = childFor(cell, (right ? 1 : 0) + (below ? 2 : 0), half)
      half /= 2
      x += right ? half : -half
      y += below ? half : -half
    }
  })
  return tree
}

const repelTree = (positions, strength) => {
  const { mass, sx, sy, leaf, width, kids } = buildTree(positions)
  const stack = []
  positions.forEach((point, index) => {
    stack.push(0)
    while (stack.length) {
      const cell = stack.pop()
      if (leaf[cell] === index) continue
      const dx = sx[cell] / mass[cell] - point.x
      const dy = sy[cell] / mass[cell] - point.y
      const d2 = Math.max(0.01, dx * dx + dy * dy)
      const slot = cell * 4
      const solid = !(kids[slot] || kids[slot + 1] || kids[slot + 2] || kids[slot + 3])
      if (solid || width[cell] * width[cell] < THETA2 * d2) {
        const f = (strength * mass[cell]) / (d2 * Math.sqrt(d2))
        point.vx -= dx * f
        point.vy -= dy * f
      } else {
        for (let i = 0; i < 4; i += 1) if (kids[slot + i]) stack.push(kids[slot + i])
      }
    }
  })
}

export const repel = (positions, strength, exactBelow = EXACT_BELOW) => {
  if (positions.length <= exactBelow) repelExact(positions, strength)
  else repelTree(positions, strength)
}

/** 初始位置：向日葵排列。节点多时铺得大一些，不从一团里炸开 */
export const initialLayout = (count, w, h, previous) => {
  const golden = Math.PI * (3 - Math.sqrt(5))
  const radius = Math.max(Math.min(w, h) * 0.38, count > EXACT_BELOW ? Math.sqrt(count) * 26 : 0)
  return Array.from({ length: count }, (_, i) => {
    const kept = previous?.[i]
    if (kept) return { ...kept, vx: 0, vy: 0, fixed: false }
    const angle = i * golden
    const r = radius * Math.sqrt((i + 1) / count)
    return { x: w / 2 + Math.cos(angle) * r, y: h / 2 + Math.sin(angle) * r, vx: 0, vy: 0, fixed: false }
  })
}
