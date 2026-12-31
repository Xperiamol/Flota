/**
 * 工具 dispatcher：聚合 handler registry，按 name 路由。
 * 所有 handler 签名统一为：(args, runtime, services) => Promise<string JSON>
 *   - args: 模型生成的工具参数
 *   - runtime: { onChunk, abortSignal }
 *   - services: AIChatService 注入的依赖容器（DAO / aiService / 等）
 */

import notes = require('./handlers/notes');
import todos = require('./handlers/todos');
import memories = require('./handlers/memories');
import webSearch = require('./handlers/webSearch');
import documents = require('./handlers/documents');
import settings = require('./handlers/settings');
import widgets = require('./handlers/widgets');
import canvas = require('./handlers/canvas');
import automation = require('./handlers/automation');

const HANDLERS = Object.freeze({
  ...notes,
  ...todos,
  ...memories,
  ...webSearch,
  ...documents,
  ...widgets,
  ...canvas,
  ...automation,
  ...settings
});

const dispatchTool = async (name, args, runtime, services) => {
  const handler = HANDLERS[name];
  if (!handler) return JSON.stringify({ error: `未知工具: ${name}` });
  return handler(args || {}, runtime || {}, services);
};

export = { HANDLERS, dispatchTool };
