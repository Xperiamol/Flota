/**
 * Flota MCP Server（stdio）。由 Claude Desktop 等客户端拉起：
 * 用 Flota 自己的可执行文件加 ELECTRON_RUN_AS_NODE 运行，命令由 services/mcpLaunch 生成。
 */

import fs = require('fs');
import path = require('path');

// stdout 只能走 MCP 协议，各服务的日志一律改到 stderr
console.log = console.info = console.debug = console.error;

const userData = process.env.FLOTA_USER_DATA;
const databasePath = userData && path.join(userData, 'database', 'flota.db');
if (!databasePath || !fs.existsSync(databasePath)) {
  console.error('[MCP] 找不到 Flota 数据库。请先打开一次 Flota，再从“设置 → MCP 服务”重新复制配置。');
  process.exit(1);
}

// 这个进程没有 Electron 的主进程模块，服务里只用到下面这些
const electronStub = {
  ipcMain: { handle() {}, on() {}, removeHandler() {} },
  app: {
    isPackaged: __dirname.includes('app.asar'),
    getPath: () => userData,
    getLocale: () => Intl.DateTimeFormat().resolvedOptions().locale,
  },
};
const Module = require('module');
const load = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  return request === 'electron' ? electronStub : load.call(this, request, ...rest);
};

import DatabaseManager = require('./dao/DatabaseManager');
import SettingDAO = require('./dao/SettingDAO');
import NoteService = require('./services/NoteService');
import TodoService = require('./services/TodoService');
import TagService = require('./services/TagService');
import AIService = require('./services/AIService');
import Mem0Service = require('./services/Mem0Service');
import MCPServer = require('./services/MCPServer');

async function start() {
  await DatabaseManager.getInstance().initialize();

  const aiService = new AIService(new SettingDAO());
  await aiService.initialize();

  // 记忆要加载向量模型，放到后台，不耽误客户端连上来
  const services = {
    noteService: new NoteService(),
    todoService: new TodoService(),
    tagService: new TagService(),
    aiService,
    mem0Service: null,
  };
  const mcpServer = new MCPServer(services);
  await mcpServer.start();

  const mem0Service = new Mem0Service(databasePath, userData);
  void mem0Service.initialize().then((result) => {
    if (result.success) services.mem0Service = mem0Service;
  });

  const stop = async () => {
    await mcpServer.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // 客户端退出时会关掉标准输入，跟着退出，不留后台进程
  process.stdin.on('end', stop);
}

start().catch((error) => {
  console.error('[MCP] 启动失败:', error);
  process.exit(1);
});
