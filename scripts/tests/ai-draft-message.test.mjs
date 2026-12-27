import test from 'node:test'
import assert from 'node:assert/strict'
import { withDraft, isDraftMessage } from '../../src/utils/aiCore/draftMessage.mjs'

test('没有草稿：未在生成时原样返回历史消息', () => {
  const history = [
    { role: 'user', content: '你好' },
    { role: 'assistant', content: '你好，有什么可以帮你' },
  ]
  const result = withDraft(history, { streamContent: '残留草稿', toolCalls: [], steps: [] }, false)
  assert.equal(result, history)
  assert.equal(result.length, 2)
  assert.equal(result.some(isDraftMessage), false)
})

test('正在生成：把草稿拼到末尾，与最终回复占用同一数组下标', () => {
  const history = [{ role: 'user', content: '总结一下周会' }]
  const draft = {
    streamContent: '先做最小的一步',
    toolCalls: [{ name: 'search_notes', done: true }],
    steps: [{ id: 's1', title: '规划', status: 'done' }],
  }
  const result = withDraft(history, draft, true)
  assert.equal(history.length, 1, '不修改原消息数组')
  assert.equal(result.length, 2)
  assert.equal(result[0], history[0])
  assert.equal(result[1].role, 'assistant')
  assert.equal(result[1].content, '先做最小的一步')
  assert.deepEqual(result[1].toolCalls, draft.toolCalls)
  assert.deepEqual(result[1].steps, draft.steps)
  assert.equal(isDraftMessage(result[1]), true)
})

test('最后一条已是助手：主进程先广播最终回复、再清草稿的间隙不重复拼接草稿', () => {
  const history = [
    { role: 'user', content: '总结一下周会' },
    { role: 'assistant', content: '这是最终回复' },
  ]
  const draft = { streamContent: '这是最终回复', toolCalls: [], steps: [] }
  const result = withDraft(history, draft, true)
  assert.equal(result, history)
  assert.equal(result.length, 2)
  assert.equal(isDraftMessage(result[1]), false)
})

test('只有工具没有文字：仍然拼出草稿条目以显示思考或工具状态', () => {
  const history = [{ role: 'user', content: '看看今天的待办' }]
  const toolOnlyDraft = {
    streamContent: '',
    toolCalls: [{ name: 'get_today_todos', done: false }],
    steps: [],
  }
  const withTool = withDraft(history, toolOnlyDraft, true)
  assert.equal(withTool.length, 2)
  assert.equal(withTool[1].role, 'assistant')
  assert.equal(withTool[1].content, '')
  assert.equal(withTool[1].toolCalls.length, 1)
  assert.equal(withTool[1].toolCalls[0].name, 'get_today_todos')
  assert.equal(isDraftMessage(withTool[1]), true)

  const emptyThinking = withDraft(history, { streamContent: '', toolCalls: [], steps: [] }, true)
  assert.equal(emptyThinking.length, 2)
  assert.equal(emptyThinking[1].content, '')
  assert.equal(isDraftMessage(emptyThinking[1]), true)
})

test('重新生成：旧回复移除前不出现双回复，移除后新草稿落回原下标', () => {
  const user = { role: 'user', content: '换个说法' }
  const oldReply = { role: 'assistant', content: '第一版回答' }

  // 刚触发重试、主进程尚未裁掉旧回复：末尾仍是助手，不叠出第二条
  const beforeTrim = withDraft([user, oldReply], { streamContent: '', toolCalls: [], steps: [] }, true)
  assert.equal(beforeTrim.length, 2)
  assert.equal(beforeTrim[1], oldReply)

  // 主进程裁掉旧回复后开始流式生成：新草稿位于下标 1
  const streaming = withDraft([user], { streamContent: '第二版', toolCalls: [], steps: [] }, true)
  assert.equal(streaming.length, 2)
  assert.equal(streaming[1].content, '第二版')
  assert.equal(isDraftMessage(streaming[1]), true)

  // 新回复落盘广播，草稿尚未清空：仍保持 2 条、下标 1
  const newReply = { role: 'assistant', content: '第二版回答' }
  const finished = withDraft([user, newReply], { streamContent: '第二版', toolCalls: [], steps: [] }, true)
  assert.equal(finished.length, 2)
  assert.equal(finished[1], newReply)
  assert.equal(isDraftMessage(finished[1]), false)
})

test('生成途中多出一条卡片执行结果：草稿继续显示', () => {
  const history = [{ role: 'user', content: '再想想' }, { role: 'assistant', content: '已创建待办', actionResultFor: 'a1' }]
  const result = withDraft(history, { streamContent: '接着说', toolCalls: [], steps: [] }, true)
  assert.equal(result.length, 3)
  assert.equal(result[2].content, '接着说')
})
