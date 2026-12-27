// 把生成中的草稿拼成消息列表末尾的一条，让流式阶段与最终消息共用同一个列表下标，
// 结束时不重新挂载；主进程先广播最终回复、再清草稿的间隙，末尾已是助手消息则不再拼草稿。

export const isDraftMessage = (msg) => Boolean(msg && msg._draft)

export function withDraft(messages, draft, loading) {
  const list = Array.isArray(messages) ? messages : []
  if (!loading) return list
  // 生成途中确认了一张卡，末尾会多一条执行结果，那不是这一轮的回复
  const last = list[list.length - 1]
  if (last?.role === 'assistant' && !last.actionResultFor) return list
  return [
    ...list,
    {
      role: 'assistant',
      content: draft?.streamContent || '',
      toolCalls: Array.isArray(draft?.toolCalls) ? draft.toolCalls : [],
      steps: Array.isArray(draft?.steps) ? draft.steps : [],
      _draft: true,
    },
  ]
}
