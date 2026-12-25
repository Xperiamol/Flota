// 页面提速用的索引必须和逐条比较的结果一致
import test from 'node:test'
import assert from 'node:assert/strict'
import { extractFollowUps, normalizeText } from '../../src/utils/followUps.mjs'
import { countWords } from '../../src/utils/topWords.mjs'

const now = new Date(2026, 11, 24, 10, 0)

test('待跟进的查重和逐条比较一致', () => {
  const words = ['交', '周报', '买菜', '取快递', '给妈妈', '打电话', '整理', '发票', '开会', 'a', 'ab', 'abc']
  let seed = 7
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n
  const phrase = () => Array.from({ length: 1 + pick(4) }, () => words[pick(words.length)]).join('')
  for (let round = 0; round < 300; round++) {
    const todos = Array.from({ length: pick(12) }, () => ({ content: phrase() }))
    const text = phrase()
    const sentence = normalizeText(text)
    const covered = todos.map((todo) => normalizeText(todo.content)).some((todo) => todo === sentence
      || (todo.length >= 3 && sentence.includes(todo)) || (sentence.length >= 4 && todo.includes(sentence)))
    const at = new Date(2026, 11, 24, 9).toISOString()
    const found = extractFollowUps([{ id: round, sync_id: `r${round}`, title: 't', content: `- [ ] ${text}`, created_at: at, updated_at: at }], { todos, now })
    assert.equal(found.length === 0, covered || sentence.length < 2, `${text} / ${todos.map((todo) => todo.content)}`)
  }
})

test('高频词按词切分，跳过虚词、代码、链接地址、画布和上锁笔记', () => {
  const run = (notes) => { const work = countWords(notes); let step; do step = work.next(); while (!step.done); return step.value }
  const words = run([
    { content: '项目进度需要同步，项目预算也要更新。\n```\n变量 变量 变量\n```\n[看这里](https://a.com/地址/地址)', updated_at: '2' },
    { content: '项目复盘：预算超了', updated_at: '1' },
    { content: '{"text":"画布画布"}', note_type: 'whiteboard' },
    { content: 'FLOTA-LOCK-1:密文密文' },
    { content: '删除删除', is_deleted: 1 },
  ])
  assert.deepEqual(words.map(({ word, count }) => [word, count]), [['项目', 3], ['预算', 2]])
})
