import workerThreadsModule = require('worker_threads')
const { Worker } = workerThreadsModule;
import path = require('path');
import fs = require('fs');
import userDataPathModule = require('../../utils/userDataPath')
const { getUserDataPath } = userDataPathModule;
import mainTrModule = require('../../utils/mainTr')
const { tr } = mainTrModule;

// 工作线程内抛出中文错误，主进程收到后再翻译
const translateWorkerError = (message) => {
  if (typeof message !== 'string') return message;
  const missing = message.match(/^模型文件缺失或校验失败 · ([\s\S]*)$/);
  if (missing) return tr('模型文件缺失或校验失败 · {0}', missing[1]);
  return tr(message);
};

class OfflineSpeech {
  cacheDir: string
  worker: any

  constructor() {
    this.cacheDir = path.join(getUserDataPath(), 'models', 'speech');
    this.worker = null;
  }
  status() {
    return { ready: fs.existsSync(path.join(this.cacheDir, 'ready.json')) && require('../modelDownload').installed(this.cacheDir, 'Xenova/whisper-tiny'), busy: Boolean(this.worker) };
  }
  run(mode, audio, language, onProgress: (data?: any) => void = () => {}, sourceDir = null) {
    if (this.worker) return Promise.reject(new Error(tr('语音模型正在处理，请稍后再试')));
    if (mode === 'transcribe' && !this.status().ready) return Promise.reject(new Error(tr('请先到语音转文字设置下载离线模型')));
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'offlineWorker.js'), { workerData: { mode, cacheDir: this.cacheDir, audio, language, sourceDir } });
      this.worker = worker;
      const finish = (error, data?) => {
        this.worker = null;
        worker.removeAllListeners();
        worker.terminate();
        error ? reject(error) : resolve(data);
      };
      worker.on('message', message => {
        if (message.type === 'progress') onProgress(message.data);
        if (message.type === 'result') finish(null, message.data);
        if (message.type === 'error') finish(new Error(translateWorkerError(message.error)));
      });
      worker.on('error', error => finish(error));
      worker.on('exit', code => finish(new Error(tr('语音处理已中断 ({0})', code))));
    });
  }
}
export = OfflineSpeech;
