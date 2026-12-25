// 首页「高频词」：最近写的笔记里反复出现的词。分词较慢，分成小片在空闲时做。

const RECENT_NOTES = 200
const CHARS_PER_NOTE = 2000
const STOP_WORDS = new Set([
  '一个', '一些', '一下', '一点', '没有', '自己', '这个', '那个', '这些', '那些', '这里', '那里', '这样', '那样', '什么', '怎么',
  '可以', '可能', '需要', '应该', '因为', '所以', '如果', '然后', '但是', '而且', '或者', '还是', '以及', '已经', '已有', '不是', '就是', '还有',
  '我们', '你们', '他们', '它们', '时候', '现在', '之后', '之前', '进行', '通过', '使用', '其他', '对于', '关于', '非常', '比较', '以上', '以下',
  '复制', '链接', '广告', '联系',
  // 网页剪藏在每篇笔记开头写的来源行
  '来源', '剪藏', '原文',
])
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })

/** 逐篇统计；每处理完一篇 yield 一次，最后返回 [{ word, count }] */
export function* countWords(notes) {
  const recent = notes
    .filter((note) => !note.is_deleted && note.content && note.note_type !== 'whiteboard' && !note.content.startsWith('FLOTA-LOCK-1:'))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))
    .slice(0, RECENT_NOTES)
  const counts = new Map()
  for (const note of recent) {
    const text = note.content.slice(0, CHARS_PER_NOTE).replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/\]\([^)]*\)/g, ' ')
    for (const { segment, isWordLike } of segmenter.segment(text)) {
      if (isWordLike && /^[一-龥]{2,}$/.test(segment) && !STOP_WORDS.has(segment)) counts.set(segment, (counts.get(segment) || 0) + 1)
    }
    yield
  }
  return [...counts].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([word, count]) => ({ word, count }))
}

// 笔记没变就沿用上次的结果，离开首页再回来不重算
let last = { notes: null, words: [] }
export const lastTopWords = () => last.words

/** 在空闲时间统计，算完回调。返回取消函数 */
export function scheduleTopWords(notes, onReady) {
  if (last.notes === notes) return () => {}
  const work = countWords(notes)
  let idle = 0
  const step = (deadline) => {
    let result
    do result = work.next()
    while (!result.done && deadline.timeRemaining() > 2)
    if (!result.done) {
      idle = requestIdleCallback(step)
      return
    }
    last = { notes, words: result.value }
    onReady(result.value)
  }
  idle = requestIdleCallback(step)
  return () => cancelIdleCallback(idle)
}
