import test from 'node:test'
import assert from 'node:assert/strict'
import { eveningRequest, findingRequest, noteRequest, parseInsight } from '../../src/utils/proactiveAI.ts'

const now = new Date(2026, 11, 23, 20, 30)
const note = (id, content, day = 23, title = '') => ({ id, sync_id: `n${id}`, content, title, created_at: new Date(2026, 11, day, 9).toISOString() })
const locked = note(9, 'FLOTA-LOCK-1:密文')

test('只发刚记的那一条，除非允许结合以前的记录', () => {
  const only = noteRequest({ text: '还是用 Notion', noteRef: 'n1', pace: 'normal', now })
  assert.equal(only.messages[1].content, '现在：2026-12-23 周三 20:30\n刚记下：还是用 Notion')
  assert.deepEqual([only.sources, only.seen], [[], ['n1']])
  const less = noteRequest({ text: 'x', noteRef: 'n1', pace: 'less', now })
  assert.match(less.messages[0].content, /其余一律 none/)
  assert.doesNotMatch(only.messages[0].content, /其余一律 none/)
  assert.equal([...noteRequest({ text: '𠮷'.repeat(2001), pace: 'normal', now } as any).messages[1].content.split('刚记下：')[1]].length, 2000)

  const full = noteRequest({
    text: '还是用 Notion', noteRef: 'n1', pace: 'normal', now,
    related: [note(1, '自己'), locked, note(2, '- 试了两周 **Notion** 很慢', 3, '工具')],
    todos: [
      { id: 1, content: '牙科复诊', due_date: new Date(2026, 11, 24, 15).toISOString() },
      { id: 2, content: '交总结', due_date: '2026-12-25' },
      { id: 3, content: '明年的事', due_date: '2027-03-01' },
      { id: 4, content: 'FLOTA-LOCK-1:密', due_date: '2026-12-24' },
    ],
  })
  const sent = full.messages[1].content
  assert.match(sent, /\n- 2026-12-24 周四 15:00 牙科复诊\n- 2026-12-25 周五 交总结/)
  assert.match(sent, /\n\[1\] 2026-12-03《工具》 试了两周 Notion 很慢$/)
  assert.doesNotMatch(sent, /明年|FLOTA-LOCK|自己/)
  assert.deepEqual([full.sources, full.seen], [['n2'], ['n1', 'n2']])
})

test('记得太少就不聊，锁定的不算', () => {
  const few = [note(1, '一'), note(2, '二'), note(3, '昨天', 22), locked]
  assert.equal(eveningRequest({ notes: few, todos: [], now }), null)
  assert.equal(findingRequest({ notes: few, now }), null)
  assert.deepEqual(eveningRequest({ notes: [...few, note(4, '三')], todos: [], now }).seen, ['n1', 'n2', 'n4'])
  assert.equal(findingRequest({ notes: Array.from({ length: 6 }, (_, i) => note(i + 1, `第 ${i} 条`)), now }).sources.length, 6)
})

const request = { sources: ['a', 'b'], seen: ['n', 'a', 'b'] }
const parse = (raw) => parseInsight(raw, request, now)

test('读得懂代码块里的回答，丢掉不合法的编号和日期', () => {
  const insight = parse('```json\n' + JSON.stringify({
    kind: 'link', text: ' 改主意了[1]、[2] ', refs: [2, 9, 0, 2],
    todos: [{ text: '问大家', due: '2026-12-25 09:30' }, { text: '旧', due: '2026-01-01' }, { text: '乱', due: '2026-13-40' }, { text: '' }, { text: '问大家' }],
  }) + '\n```')
  assert.deepEqual(insight, {
    text: '改主意了', kind: 'link', refs: ['b'], seen: ['n', 'a', 'b'],
    todos: [{ text: '问大家', due: '2026-12-25 09:30:00' }, { text: '旧', due: null }, { text: '乱', due: null }],
  })
  assert.equal(parse(JSON.stringify({ kind: 'constructor', text: 'x' })).kind, null)
  assert.equal([...parse(JSON.stringify({ text: '测'.repeat(300) })).text].length, 221)
})

test('没话说或格式坏了都不出声', () => {
  for (const raw of [null, '', '无。', '「无」', '{"kind":"none","text":"没什么"}', '{"kind":"view","text":""}', '{"kind":"view","text":null}', '{"kind":"view","text":"半截']) {
    assert.equal(parse(raw), null, String(raw))
  }
  assert.equal(parse('“先问问大家”').text, '先问问大家')
})
