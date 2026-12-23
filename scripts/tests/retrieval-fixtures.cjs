const cards = require('./retrieval-cards.json')

const SEED = 0x46_4c_4f_54
const TYPES = ['short', 'paraphrase', 'identifier', 'late', 'joint', 'alias']
const HEADINGS = ['常用事项', '工作便笺', '编号登记', '服务安排', '变更记录', '联系提示']
const DISTRACTOR_HEADINGS = ['原计划', '现场记录', '相关通知']

function fixtureSet() {
  let state = SEED
  function random(max) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) % max
  }
  function shuffled(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = random(i + 1)
      ;[items[i], items[j]] = [items[j], items[i]]
    }
    return items
  }
  const development = new Set(shuffled(cards.map(([id]) => id)).slice(0, 3))
  const notes = []
  const cases = []
  const administrative = [
    '纸档案按边框颜色分盒，标签朝外。',
    '核对完页数，再用铅笔在目录右侧标记。',
    '如遇空白页，在检查表上划一道细线。',
    '封面写批次，不需要把页码抄到封面。'
  ]

  for (const [theme, name, rows] of cards) {
    rows.forEach(([query, answer, ...distractors], i) => {
      const type = TYPES[i]
      const id = theme + '-' + type
      const relevant = answer.split('|').map((evidence, part, parts) => {
        const noteId = parts.length === 1 ? id : id + '-' + (part + 1)
        const title = name + ' · ' + HEADINGS[i] + (parts.length > 1 ? ' ' + (part + 1) : '')
        const heading = '## ' + HEADINGS[i]
        const preface = type === 'late'
          ? heading + '\n\n' + Array.from({ length: 130 + random(17) }, (_, j) =>
            (j + 1) + '. ' + administrative[random(administrative.length)]).join('\n') + '\n\n' + heading + '\n\n'
          : heading + '\n\n' + (random(2) ? administrative[random(administrative.length)] + '\n\n' : '')
        const content = preface + evidence + '\n\n' + administrative[random(administrative.length)]
        notes.push({ id: noteId, title, content })
        return {
          id: noteId, grade: parts.length === 1 ? 2 : 1,
          evidence: { text: evidence, startByte: Buffer.byteLength(preface), endByte: Buffer.byteLength(preface + evidence) }
        }
      })
      const excluded = distractors.map((text, index) => {
        const distractorId = id + '-d' + (index + 1)
        notes.push({
          id: distractorId,
          title: name + ' · ' + DISTRACTOR_HEADINGS[index],
          content: '## ' + HEADINGS[i] + '\n\n' + (random(2) ? '> ' : '- ') + text
        })
        return { id: distractorId, grade: 0 }
      })
      cases.push({ id, theme, split: development.has(theme) ? 'development' : 'frozen', type, query, relevant, excluded })
    })
  }

  notes.push(
    { id: 'deleted-lure', title: '回声泊位', content: '回声泊位的入口在一号门。', isDeleted: 1 },
    { id: 'locked-lure', title: '锁影货箱', content: 'FLOTA-LOCK-1:锁影货箱' },
    { id: 'audio-only', title: '雨天交接', content: '![录音](audio/synthetic-cue.mp3)',
      transcripts: [{
        audio: 'audio/synthetic-cue.mp3',
        revision: '1735689600000-00000000-0000-4000-8000-000000000001',
        text: '银匙柜的备用卡贴在柜门。',
        segments: [{ startMs: 2300, endMs: 4100, text: '银匙柜的备用卡贴在柜门。' }]
      }] },
    { id: 'whiteboard-only', title: '黄纸示意图', noteType: 'whiteboard',
      content: JSON.stringify({ elements: [{ id: 'fictitious-el', type: 'text', text: '松蜥通道' }] }) }
  )
  const negatives = [
    { id: 'absent-identifier', query: 'ZXQ-89673', excluded: [] },
    { id: 'absent-paraphrase', query: '砂灯旅行的月球电梯几点发车？', excluded: [] },
    { id: 'deleted-title', query: '回声泊位', excluded: ['deleted-lure'] },
    { id: 'locked-title', query: '锁影货箱', excluded: ['locked-lure'] }
  ]
  const edges = [
    { id: 'transcript-only', query: '银匙柜', expected: 'audio-only', startMs: 2300 },
    { id: 'whiteboard-body', query: '松蜥通道', expected: 'whiteboard-only', elementId: 'fictitious-el' }
  ]
  const lifecycle = [
    { id: 'out-of-order-sync', query: '石砾门', snapshots: [
      { revision: 1, content: '石砾门的门栓在东侧。', hit: true },
      { revision: 3, content: 'FLOTA-LOCK-1:石砾门', hit: false },
      { revision: 2, content: '石砾门临时启用。', hit: false }
    ] },
    { id: 'history-restore', query: '灰釉柜', snapshots: [
      { revision: 1, content: '空柜待安装。', history: '灰釉柜仍需装锁。', hit: false },
      { revision: 2, content: '灰釉柜仍需装锁。', hit: true }
    ] },
    { id: 'same-id-reused', query: '靛纹盘', snapshots: [
      { revision: 1, content: '靛纹盘须用软布包。', syncId: 'first', hit: true },
      { revision: 2, content: '靛纹盘须用软布包。', syncId: 'first', isDeleted: 1, hit: false },
      { revision: 3, content: '青瓷瓶须在柜中直立。', syncId: 'replacement', hit: false }
    ] }
  ]
  return { seed: SEED, notes: shuffled(notes), cases, negatives, edges, lifecycle }
}

module.exports = { fixtureSet, TYPES }
