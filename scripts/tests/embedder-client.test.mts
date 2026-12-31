import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import embedderClient from '../../electron/services/embedding/embedderClient.js';

const { createEmbedder } = embedderClient;

const options = { modelId: 'test/model', root: '/models', allowRemote: false };
const pipelineOptions = { pooling: 'mean', normalize: true };

class FakeChild extends EventEmitter {
  messages = [];
  killed = false;

  postMessage(message) {
    this.messages.push(message);
  }

  kill() {
    this.killed = true;
    this.emit('killed');
  }

  reply(index, reply) {
    this.emit('message', { id: this.messages[index].id, ok: true, ...reply });
  }
}

function setup(t, idleMs?, loadIdleMs?) {
  const children = [];
  const embed: any = createEmbedder(options, {
    fork(_path, args, forkOptions) {
      assert.deepEqual(args, []);
      assert.equal(forkOptions.serviceName, 'flota-embedder');
      const child = new FakeChild();
      children.push(child);
      return child;
    },
    idleMs,
    loadIdleMs,
  });
  t.after(() => embed.dispose());
  return { children, embed };
}

test('spawns lazily and loads the model before use', async t => {
  const { children, embed } = setup(t);
  assert.equal(children.length, 0);

  const ready = embed.ready();
  assert.equal(children.length, 1);
  const [child] = children;
  assert.deepEqual(child.messages[0], { id: child.messages[0].id, type: 'load', options });
  child.reply(0);
  await ready;

  const result = embed('hello', pipelineOptions);
  assert.deepEqual(child.messages[1], {
    id: child.messages[1].id, type: 'embed', options, text: 'hello', pipelineOptions,
  });
  const data = Float32Array.of(1, 2);
  child.reply(1, { data });
  assert.deepEqual(await result, { data });
  assert.equal(children.length, 1);
});

test('matches out-of-order replies to concurrent embedding requests', async t => {
  const { children, embed } = setup(t);
  const first = embed('first', pipelineOptions);
  const second = embed('second', pipelineOptions);
  const firstData = Float32Array.of(1);
  const secondData = Float32Array.of(2);

  children[0].reply(1, { data: secondData });
  children[0].reply(0, { data: firstData });
  assert.deepEqual(await Promise.all([first, second]), [{ data: firstData }, { data: secondData }]);
});

test('kills the idle child and spawns another for the next request', { timeout: 1000 }, async t => {
  const { children, embed } = setup(t, 30);
  const result = embed('first', pipelineOptions);
  const [oldChild] = children;
  const killed = once(oldChild, 'killed');
  oldChild.reply(0, { data: Float32Array.of(1) });
  await result;
  await killed;
  assert.equal(oldChild.killed, true);

  const freshResult = embed('second', pipelineOptions);
  assert.equal(children.length, 2);
  oldChild.emit('exit', 0);
  const data = Float32Array.of(2);
  children[1].reply(0, { data });
  assert.deepEqual(await freshResult, { data });
});

test('releases a child that was only asked to load much sooner than a used one', { timeout: 1000 }, async t => {
  const { children, embed } = setup(t, 60_000, 30);
  const ready = embed.ready();
  const killed = once(children[0], 'killed');
  children[0].reply(0);
  await ready;
  await killed;

  const result = embed('used', pipelineOptions);
  children[1].reply(0, { data: Float32Array.of(1) });
  await result;
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(children[1].killed, false);
});

test('rejects all pending requests on unexpected exit and starts a fresh child', async t => {
  const { children, embed } = setup(t);
  const first = assert.rejects(embed('first', pipelineOptions), /exited \(code 1\)/);
  const second = assert.rejects(embed('second', pipelineOptions), /exited \(code 1\)/);
  const [oldChild] = children;
  oldChild.emit('exit', 1);
  await Promise.all([first, second]);

  const result = embed('retry', pipelineOptions);
  assert.equal(children.length, 2);
  const data = Float32Array.of(3);
  children[1].reply(0, { data });
  assert.deepEqual(await result, { data });
});

test('reports a model load failure from ready()', async t => {
  const { children, embed } = setup(t);
  const ready = assert.rejects(embed.ready(), /model missing/);
  children[0].reply(0, { ok: false, error: 'model missing' });
  await ready;
});

test('dispose kills the child and rejects pending requests', async t => {
  const { children, embed } = setup(t);
  const result = assert.rejects(embed('pending', pipelineOptions), /disposed/);
  embed.dispose();
  assert.equal(children[0].killed, true);
  await result;
  await assert.rejects(embed('after dispose', pipelineOptions), /disposed/);
  assert.equal(children.length, 1);
});
