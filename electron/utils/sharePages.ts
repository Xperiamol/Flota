// 长图分页，规则同手机版：整段整段地放；单段比一张还高时才从段内切，且只落在两行之间。

/**
 * @param {number} total 正文总高
 * @param {number} capacity 一张图能放的正文高度
 * @param {[number, number][]} blocks 段落的上下边
 * @param {[number, number][]} solids 不能切开的区域：每一行字、图片
 * @returns {[number, number][]} 每张图对应的正文区间
 */
const sharePages = (total: number, capacity: number, blocks, solids) => {
  const pages = []
  let start = 0
  while (total - start > capacity) {
    const limit = start + capacity
    const block = blocks.find(([top, bottom]) => top < limit && bottom > limit)
    let end = block && block[0] > start && block[1] - block[0] <= capacity ? Math.floor(block[0]) : limit
    for (let hit; (hit = solids.find(([top, bottom]) => top < end && bottom > end));) end = Math.floor(hit[0])
    // 比整张图还高的图片只能切开
    if (end <= start) end = limit
    pages.push([start, end])
    start = end
  }
  pages.push([start, total])
  return pages
}

// 下面两个函数序列化后在离屏页面里执行，不能引用外部变量

const measureShareCard = () => {
  const root = document.querySelector('.export-root')
  const style = getComputedStyle(root)
  const box = root.getBoundingClientRect()
  const origin = box.top + parseFloat(style.paddingTop)
  const span = (rect) => [rect.top - origin, rect.bottom - origin]
  const blocks = [...(root.children as unknown as Element[])]
    .flatMap((child) => child.classList.contains('export-body') ? [...(child.children as unknown as Element[])] : [child])
    .map((element) => span(element.getBoundingClientRect()))
  const solids = [...(root.querySelectorAll('img, svg, video, canvas, input, .export-attachment-card') as unknown as Element[])]
    .map((element) => span(element.getBoundingClientRect()))
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node; (node = walker.nextNode());) {
    if (!node.textContent.trim()) continue
    range.selectNodeContents(node)
    for (const rect of range.getClientRects() as unknown as DOMRect[]) solids.push(span(rect))
  }
  const total = box.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  // 卡片外边距和内边距占掉的高度
  const chrome = 2 * parseFloat(style.marginTop) + box.height - total
  return { total, chrome, blocks, solids }
}

/** 只露出正文的 [start, end)，卡片的边距和圆角每张都完整 */
const showSharePage = ([start, end]) => {
  const root = document.querySelector('.export-root')
  let view = root.querySelector<HTMLElement>(':scope > [data-share-view]')
  if (!view) {
    view = document.createElement('div')
    view.dataset.shareView = ''
    view.style.overflow = 'hidden'
    const inner = document.createElement('div')
    inner.style.display = 'flow-root'
    inner.append(...(root.childNodes as unknown as ChildNode[]))
    view.append(inner)
    root.append(view)
  }
  view.style.height = `${end - start}px`
  ;(view.firstChild as HTMLElement).style.marginTop = `${-start}px`
}

export = { sharePages, measureShareCard, showSharePage }
