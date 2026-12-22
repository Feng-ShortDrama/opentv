import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createQuotaFixture } from './fixtures/opendesign-quota.ts';
import { reserveMediaNode } from '../server/workflows/video-reservation.ts';

async function setup(t: TestContext, batchCount = 1) {
  const { studio, state, createVideoNode } = await createQuotaFixture(t, { mediaBatches: true, videoQuota: 4 });
  const { store, executor } = studio;
  const { project, canvas } = await store.createProject({ name: 'Video' });
  const node = createVideoNode('shot', 'Clip', 'shot', { batchCount });
  await store.updateCanvas(project.id, canvas.id, { nodes: [node] });
  const args = [project.id, canvas.id, node.id] as const;
  const child = (phase: string) => fork(new URL('./fixtures/video-batch-process.ts', import.meta.url),
    [...args, phase], { execArgv: ['--experimental-strip-types'], signal: t.signal });
  const run = async (phase: string, code: number) => assert.deepEqual(await once(child(phase), 'exit'), [code, null]);
  const orders = async () => (await store.getProject(project.id)).videoOrders ?? [];
  const current = async () => (await store.getCanvas(project.id, canvas.id)).nodes[0];
  const keys = () => state.requests.map(item => item.key);
  state.faultHandler = ({ idempotencyKey }) => {
    const original = state.videoAttempts.find(item => item.idempotencyKey === idempotencyKey);
    if (original) return { status: 200, body: { task_id: original.taskId } };
  };
  return { child, run, state, project, args, store, executor, orders, current, keys };
}

for (const phase of ['posted', 'accepted', 'succeeded', 'file', 'canvas', 'saved']) {
  test('video restart after ' + phase + ' preserves exactly one paid take', { timeout: 45_000 }, async t => {
    const { run, state, project, args, orders, current, keys } = await setup(t);
    await run(phase, 42);
    const [initial] = await orders();
    const key = initial.batch!.key;
    assert.deepEqual(keys(), [key]);
    const attached = (await current()).data.outputAssets?.[0];
    assert.equal(Boolean(attached), phase === 'canvas' || phase === 'saved');
    await run('resume', 0);
    const [order] = await orders();
    assert.deepEqual(keys(), phase === 'posted' ? [key, key] : [key]);
    if (phase === 'posted') assert.deepEqual(state.requests[1], state.requests[0]);
    assert.equal(state.videoAttempts.length, 1 + Number(phase === 'posted'));
    assert.equal(order.status, 'saved');
    assert.equal(order.batch?.awaitingDelivery, undefined);
    assert.equal(order.taskId, 'vwt_1');
    const { data } = await current();
    assert.equal(data.status, 'completed');
    assert.equal(data.takeHistory?.length, 1);
    const output = data.outputAssets![0];
    assert.equal(order.take.outputAssets?.[0].id, output.id);
    if (attached) assert.equal(output.id, attached.id);
    assert.ok((await readFile(path.join(project.rootDir, output.relativePath))).length);
    const release = reserveMediaNode(project.rootDir, args[1], args[2]);
    release();
    release();
    await run('fresh', 0);
    assert.notEqual(keys().at(-1), key);
    assert.equal(keys().length, 2 + Number(phase === 'posted'));
    assert.equal((await current()).data.takeHistory?.length, 2);
  });
}

test('saved first video and interruption before second POST do not short-circuit a new run', async t => {
  const { run, store, args, orders, current, keys } = await setup(t, 2);
  await run('before-second', 42);
  assert.equal((await orders())[0].status, 'saved');
  assert.equal(keys().length, 1);
  await store.updateNode(...args, { data: { prompt: 'edited' } });
  await run('fresh', 0);
  assert.equal(new Set(keys()).size, 3);
  const { data } = await current();
  assert.equal(data.takeHistory?.length, 3);
  assert.equal(data.takeHistory?.at(-1)?.prompt, 'edited');
  assert.equal(data.status, 'completed');
});

test('two processes cannot submit the same platform video', { timeout: 40_000 }, async t => {
  const { child, run, keys, orders } = await setup(t);
  const owner = child('hold');
  const finished = once(owner, 'exit');
  await Promise.race([once(owner, 'message'), finished.then(() => assert.fail('Owner exited before submission'))]);
  try {
    await run('contender', 43);
  } finally {
    owner.send('release');
  }
  assert.deepEqual(await finished, [0, null]);
  assert.deepEqual(keys(), [(await orders())[0].batch!.key]);
});
