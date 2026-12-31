import Module = require('module');

/**
 * @xenova/transformers 在顶层 import 了 sharp（只用于图片处理）。sharp 的原生模块
 * 一旦缺失或架构不符，整个 transformers 都加载失败，记忆功能也就整体不可用——
 * 而我们只用文本向量化。这里预先试加载 sharp，失败就放一个占位模块进 require 缓存，
 * ESM 加载器会复用已缓存的 CommonJS 模块。
 */
const makeSharpOptional = () => {
  try {
    const transformersEntry = require.resolve('@xenova/transformers');
    const sharpPath = Module.createRequire(transformersEntry).resolve('sharp');
    try {
      require(sharpPath);
    } catch (error) {
      const stub = new Module(sharpPath);
      stub.filename = sharpPath;
      stub.loaded = true;
      stub.exports = function sharpUnavailable() {
        throw new Error('sharp 不可用：当前环境不支持图片处理');
      };
      (Module as unknown as { _cache: Record<string, unknown> })._cache[sharpPath] = stub;
      console.warn('[Mem0] sharp 加载失败，已替换为占位模块（不影响文本向量化）:', (error.message || '').split('\n')[0]);
    }
  } catch (_) {
    // 找不到 transformers / sharp 时交给后面的 import 报错
  }
};

async function loadPipeline({ modelId, root, allowRemote }) {
  makeSharpOptional();
  const { pipeline, env } = await import('@xenova/transformers');
  env.localModelPath = root;
  env.cacheDir = root;
  env.allowRemoteModels = allowRemote;
  env.allowLocalModels = true;
  return await pipeline('feature-extraction', modelId, {
    quantized: true,
    local_files_only: !allowRemote,
  });
}

export = { loadPipeline };
