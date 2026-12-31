import loadPipelineModule = require('./loadPipeline')
const { loadPipeline } = loadPipelineModule;

const { parentPort } = process;
let pipeline;
let pipelineKey;
let queue = Promise.resolve();

async function handleRequest({ id, type, options, text, pipelineOptions }) {
  try {
    const key = JSON.stringify(options);
    if (!pipeline || pipelineKey !== key) {
      pipeline = await loadPipeline(options);
      pipelineKey = key;
    }

    if (type === 'load') {
      parentPort.postMessage({ id, ok: true });
    } else if (type === 'embed') {
      const { data } = await pipeline(text, pipelineOptions);
      parentPort.postMessage({ id, ok: true, data });
    } else {
      throw new Error(`Unknown embedding request: ${type}`);
    }
  } catch (error) {
    parentPort.postMessage({ id, ok: false, error: error?.message || String(error) });
  }
}

parentPort.on('message', ({ data }) => {
  // Keep the queue usable if the port closes while sending a reply.
  queue = queue.then(() => handleRequest(data)).catch(() => {});
});
