// 在工作线程里执行剪藏网页的 DOM 解析、Readability 提取和 Turndown 转换，避免阻塞 Electron 主线程
const { parentPort } = require('worker_threads');
const { runClipHtmlTask } = require('./clipHtml');

parentPort.on('message', ({ id, task }) => {
  try {
    parentPort.postMessage({ id, result: runClipHtmlTask(task) });
  } catch (error) {
    parentPort.postMessage({ id, error: { code: error?.code || '', message: error?.message || String(error) } });
  }
});
