import path = require('path');
import loadPipelineModule = require('./loadPipeline')
const { loadPipeline } = loadPipelineModule;

const WORKER_PATH = path.join(__dirname, 'embedderWorker.js');
const REQUEST_TIMEOUT_MS = 120_000;

function createEmbedder(options, deps: Record<string, any> = {}) {
  const fork = deps.fork ?? (process.type === 'browser' ? require('electron').utilityProcess?.fork : undefined);
  const idleMs = deps.idleMs ?? 3 * 60 * 1000;
  // 启动时只是确认模型能加载，没人接着用就很快退出，不让它白占内存
  const loadIdleMs = deps.loadIdleMs ?? 10 * 1000;
  const pending = new Map();
  let child;
  let idleTimer;
  let localPipeline;
  let nextId = 0;
  let shortIdle;
  let disposed = false;

  function settle(id, error, data?) {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timeout);
    if (error) request.reject(error);
    else request.resolve(data);
  }

  function stop(error, kill = true) {
    clearTimeout(idleTimer);
    const stoppedChild = child;
    child = undefined;
    for (const id of pending.keys()) settle(id, error);
    if (kill) stoppedChild?.kill();
  }

  function start() {
    const worker = fork(WORKER_PATH, [], { serviceName: 'flota-embedder' });
    child = worker;
    worker.on('message', ({ id, ok, data, error }) => {
      if (child !== worker || !pending.has(id)) return;
      settle(id, ok ? null : new Error(error), data);
      if (pending.size === 0) {
        idleTimer = setTimeout(() => stop(new Error('Embedding worker became idle')), shortIdle ? Math.min(loadIdleMs, idleMs) : idleMs);
        idleTimer.unref();
      }
    });
    worker.on('error', (type, location) => {
      if (child === worker) stop(new Error(`Embedding worker error: ${type} at ${location}`));
    });
    worker.once('exit', code => {
      if (child === worker) stop(new Error(`Embedding worker exited (code ${code})`), false);
    });
    return worker;
  }

  async function runLocally(type, text, pipelineOptions) {
    localPipeline ??= loadPipeline(options);
    const pipeline = await localPipeline;
    if (!disposed && type === 'embed') {
      const { data } = await pipeline(text, pipelineOptions);
      return data;
    }
  }

  function request(type, text?, pipelineOptions?, { background = false }: { background?: boolean } = {}) {
    return new Promise((resolve, reject) => {
      if (disposed) {
        reject(new Error('Embedder disposed'));
        return;
      }
      const id = ++nextId;
      if (!fork) {
        pending.set(id, { resolve, reject });
        runLocally(type, text, pipelineOptions).then(
          data => settle(id, null, data),
          error => settle(id, error instanceof Error ? error : new Error(String(error))),
        );
        return;
      }

      clearTimeout(idleTimer);
      shortIdle = type === 'load' || background;
      const worker = child ?? start();
      const timeout = setTimeout(() => stop(new Error('Embedding worker request timed out')), REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timeout });
      try {
        const message = { id, type, options };
        if (type === 'embed') Object.assign(message, { text, pipelineOptions });
        worker.postMessage(message);
      } catch (error) {
        stop(error);
      }
    });
  }

  const embed = async (text, pipelineOptions, requestOptions) => ({
    data: await request('embed', text, pipelineOptions, requestOptions)
  });
  embed.ready = () => request('load');
  embed.dispose = () => {
    disposed = true;
    localPipeline = undefined;
    stop(new Error('Embedder disposed'));
  };
  return embed;
}

export = { createEmbedder };
