import assert from 'node:assert/strict'
import test from 'node:test'
import { parseHTML } from 'linkedom'
import { createMarkdownRenderer } from '../../src/markdown/index.ts'
import { sanitizeMarkdownHtml } from '../../src/markdown/sanitizeHtml.ts'
import {
  cacheHighlight, deferPreviewMath, fillPreviewMath, isReplacedContent, patchPreviewBlocks, previewRenderDelay, transferPreviewBlock,
} from '../../src/utils/previewRender.ts'
import { detailPopoverModifiers, placeDetailPopover } from '../../src/utils/detailPopoverPlacement.ts'
import { linkScroll, mapScrollTop } from '../../src/utils/previewScrollSync.ts'

const { document } = parseHTML('<!doctype html><html><body></body></html>')
globalThis.document = document

const render = (md, source) => sanitizeMarkdownHtml(md.render(source))

test('增量更新：只换改过的段落，其余节点原样保留', () => {
  const md = createMarkdownRenderer({ html: true })
  const container = document.createElement('div')
  const doc = ['# 标题', '第一段', '![图](app://images/a.png)', '```js\nconst a = 1\n```', '最后一段']
  const update = () => patchPreviewBlocks(container, render(md, doc.join('\n\n')))
  const elements = () => [...container.childNodes].filter((node) => node.nodeType === 1)

  update()
  const before = elements()
  doc[1] = '第一段改了'
  const changed = update()
  const after = elements()
  assert.equal(changed.inserted.filter((node) => node.nodeType === 1).length, 1)
  after.forEach((node, index) => assert.equal(node === before[index], index !== 1, `第 ${index} 块`))

  // 开头插入、中间删除、清空
  doc.unshift('新开头')
  assert.equal(update().removed, 0)
  assert.equal(elements()[1], after[0])
  doc.splice(2, 1)
  update()
  const fresh = document.createElement('div')
  patchPreviewBlocks(fresh, render(md, doc.join('\n\n')))
  assert.equal(container.innerHTML, fresh.innerHTML)
  patchPreviewBlocks(container, '')
  assert.equal(container.childNodes.length, 0)
})

test('增量更新：后处理改过或替换过的节点，下次仍认得', () => {
  const container = document.createElement('div')
  const html = '<p>a</p><img src="x.m4a"><p>b</p>'
  patchPreviewBlocks(container, html)
  const player = document.createElement('div')
  transferPreviewBlock(container.childNodes[1], player)
  container.childNodes[1].replaceWith(player)
  ;(container.childNodes[0] as Element).setAttribute('data-mutated', '')
  const result = patchPreviewBlocks(container, html.replace('<p>b</p>', '<p>bb</p>'))
  assert.equal(container.childNodes[1], player)
  assert.equal(result.removed, 1)
  assert.equal(result.inserted.length, 1)
})

// 按 useEffect 里的方式模拟连续打字：每次击键清掉上一个计时器再排新的
const simulateTyping = (delayFor, { interval, keys }) => {
  let pendingSince = null
  let timer = null
  const renders = []
  for (let now = 0; now <= interval * keys; now += 1) {
    if (now % interval === 0 && now < interval * keys) {
      pendingSince ??= now
      timer = now + delayFor(now - pendingSince)
    }
    if (timer !== null && now >= timer) {
      renders.push(now)
      timer = null
      pendingSince = null
    }
  }
  return renders
}
const maxGap = (renders, end) => Math.max(...[...renders, end].map((t, i, all) => t - (all[i - 1] ?? 0)))

test('长文连续打字时预览不会一直停住', () => {
  const typing = { interval: 60, keys: 50 } // 3 秒，每 60ms 一个字
  // 旧逻辑：固定 80ms 防抖，打字不停就一次都不更新
  assert.ok(maxGap(simulateTyping(() => 80, typing), 3000) >= 3000)
  const renders = simulateTyping((waited) => previewRenderDelay({ length: 20000, lastCost: 30, waited }), typing)
  assert.ok(renders.length >= 5)
  assert.ok(maxGap(renders, 3000) <= 620, String(maxGap(renders, 3000)))
  assert.equal(previewRenderDelay({ length: 300, lastCost: 2, waited: 0 }), 0)
  assert.equal(previewRenderDelay({ length: 200000, lastCost: 400, waited: 0 }), 300)
  // 切换笔记不等防抖；在开头或结尾打字不算换了整篇
  const long = '甲乙丙丁'.repeat(5000)
  assert.equal(isReplacedContent(long, `新${long}`), false)
  assert.equal(isReplacedContent(long, `${long}新`), false)
  assert.equal(isReplacedContent(long, '另一篇笔记'), true)
  assert.equal(previewRenderDelay({ length: 20000, lastCost: 100, waited: 0, replaced: true }), 0)
})

test('没改过的代码块不重新高亮', () => {
  let calls = 0
  const highlight: any = cacheHighlight((code) => { calls += 1; return `<b>${code}</b>` })
  highlight('a', 'js')
  highlight('a', 'js')
  highlight('a', 'py')
  assert.equal(calls, 2)
})

test('公式延后绘制，最终 DOM 与原来一致', () => {
  const source = '行内 $a^2+b^2$ 公式\n\n$$\n\\int_0^1 x\\,dx\n$$\n\n- 列表里 $\\frac{1}{2}$\n\n![图 $x$](app://images/a.png)'
  const snapshot = (root) => [...root.querySelectorAll('*')].map((element) => [
    element.tagName,
    [...element.attributes].map((attr) => `${attr.name}=${attr.value}`).sort(),
    element.childElementCount ? '' : element.textContent,
  ])
  const original = document.createElement('div')
  original.innerHTML = render(createMarkdownRenderer({ html: true }), source)
  const patched = document.createElement('div')
  const html = render(deferPreviewMath(createMarkdownRenderer({ html: true })), source)
  assert.ok(!html.includes('<math'), '占位阶段不应该已经画过公式')
  patchPreviewBlocks(patched, html).inserted.forEach(fillPreviewMath)
  assert.equal(patched.querySelectorAll('math').length, 3)
  assert.deepEqual(snapshot(patched), snapshot(original))
})

test('时间轴详情放在气泡旁边，不盖住气泡', () => {
  const rectOf = ({ placement, width, maxHeight }, anchor, viewport) => {
    const clampX = (left) => Math.max(12, Math.min(left, viewport.width - 12 - width))
    if (placement === 'left-start') return { left: anchor.left - 8 - width, right: anchor.left - 8, top: anchor.top, bottom: anchor.top + maxHeight }
    const left = clampX(anchor.right - width)
    const top = placement === 'bottom-end' ? anchor.bottom + 8 : anchor.top - 8 - maxHeight
    return { left, right: left + width, top, bottom: top + maxHeight }
  }
  let checked = 0
  for (const width of [480, 640, 800, 1024, 1440, 1920]) {
    for (const height of [480, 700, 1000]) {
      for (const cardHeight of [44, 120, 260]) {
        for (let top = 40; top + cardHeight <= height - 90; top += 37) {
          const viewport = { width, height }
          const cardWidth = Math.min(660, width * 0.7)
          const anchor = { left: width - 24 - cardWidth, right: width - 24, top, bottom: top + cardHeight }
          const result = placeDetailPopover({ anchor, viewport })
          if (result.overlap) continue
          const box = rectOf(result, anchor, viewport)
          const covers = box.left < anchor.right && box.right > anchor.left && box.top < anchor.bottom && box.bottom > anchor.top
          assert.ok(!covers, JSON.stringify({ viewport, anchor, result, box }))
          if (result.placement !== 'left-start') assert.ok(box.top >= 40 && box.bottom <= height - 12)
          checked += 1
        }
      }
    }
  }
  assert.ok(checked > 500)
  // 窄窗口最新一条靠近底部：放到上方
  assert.equal(placeDetailPopover({ anchor: { left: 120, right: 576, top: 500, bottom: 600 }, viewport: { width: 600, height: 700 } }).placement, 'top-end')
  assert.equal(detailPopoverModifiers(false).find((m) => m.name === 'flip').enabled, false)
})

const fakeScroller = (scrollHeight, clientHeight, scrollTop = 0) => {
  const listeners: Record<string, Set<any>> = {}
  return {
    scrollHeight, clientHeight, scrollTop,
    addEventListener: (type, fn) => (listeners[type] ||= new Set()).add(fn),
    removeEventListener: (type, fn) => listeners[type]?.delete(fn),
    fire: (type) => listeners[type]?.forEach((fn) => fn()),
    count: () => Object.values(listeners).reduce((sum, set) => sum + set.size, 0),
  }
}

test('分屏同步滚动：按比例、只由正在操作的一侧带动', () => {
  assert.equal(mapScrollTop(fakeScroller(1100, 100, 500), fakeScroller(2100, 100)), 1000)
  assert.equal(mapScrollTop(fakeScroller(100, 100, 0), fakeScroller(2100, 100)), 0)

  const editor = fakeScroller(1100, 100)
  const preview = fakeScroller(2100, 100, 400)
  let mutate
  const dispose = linkScroll(editor, preview, {
    schedule: (fn) => { fn(); return 1 },
    cancel: () => {},
    Observer: class { constructor(fn) { mutate = fn } observe() {} disconnect() {} } as any,
  })
  // 从预览切到分屏：保留预览的位置，编辑框跟过去
  assert.equal(editor.scrollTop, 200)

  editor.fire('wheel')
  editor.scrollTop = 1000
  editor.fire('scroll')
  assert.equal(preview.scrollTop, 2000)
  preview.fire('scroll') // 被带动的一侧不反向带动
  assert.equal(editor.scrollTop, 1000)

  preview.scrollHeight = 2600
  mutate() // 预览内容变高后重新对齐
  assert.equal(preview.scrollTop, 2500)

  preview.fire('pointerdown')
  preview.scrollTop = 1250
  preview.fire('scroll')
  assert.equal(editor.scrollTop, 500)
  mutate() // 用户在看预览时，内容更新不抢位置
  assert.equal(preview.scrollTop, 1250)

  dispose()
  assert.equal(editor.count() + preview.count(), 0)
})
