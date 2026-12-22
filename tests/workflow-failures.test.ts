import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { NodeValidationError } from '../shared/node-validation.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { WorkflowExecutor, type ProviderGatewayLike } from '../server/workflows/executor.ts';
import { OpenDesignMediaError, VideoSubmissionUnknownError } from '../server/providers/opendesign.ts';
import { VALID_MP4_BUFFER, VALID_PNG_BUFFER } from './fixtures/media.ts';

async function fixture(t: TestContext, type: 'image' | 'video', batchCount = 1) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'workflow-failures-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ProjectStore(root);
  const { project, canvas } = await store.createProject({ name: 'Station' });
  const ids = [project.id, canvas.id] as const;
  await store.addNode(...ids, { type, id: 'shot', data: {
    batchCount, prompt: 'Train', mode: type === 'video' ? 'text-to-video' : 'text-to-image',
  } });
  const unexpected = async () => { throw new Error('Unexpected generation'); };
  const providers: ProviderGatewayLike = {
    generateVideo: unexpected, generateImage: unexpected, generateText: unexpected, generateAudio: unexpected,
  };
  const executor = new WorkflowExecutor(store, providers);
  const run = async () => {
    await assert.rejects(executor.runWorkflow(...ids, { all: true }));
    return executor.listJobs().find(j => j.kind === 'workflow')!;
  };
  return { root, store, ids, providers, run, executor };
}

for (const type of ['image', 'video'] as const) {
  for (const [count, failAt] of [[2, 2], [2, 1], [1, 1]]) {
    test(type + ' batch of ' + count + ' rejected at item ' + failAt, async t => {
      const { root, store, ids, providers, run, executor } = await fixture(t, type, count);
      let calls = 0;
      providers.generateImage = providers.generateVideo = async () => {
        if (++calls === failAt) throw new OpenDesignMediaError(type, 402, 'insufficient_balance');
        const output = type === 'video' ? { buffer: VALID_MP4_BUFFER, mimeType: 'video/mp4' }
          : { buffer: VALID_PNG_BUFFER, mimeType: 'image/png' };
        return { outputs: [output], model: 'mock' };
      };
      const job = await run();
      assert.equal(calls, failAt);
      const node = (await store.getCanvas(...ids)).nodes[0];
      assert.equal(node.data.status, 'error');
      const assets = await store.listAssets(ids[0]);
      assert.equal(assets.filter(a => a.source === 'generated' && a.nodeId === 'shot').length, failAt - 1);
      const expected = failAt === 2 ? 2 : 0;
      assert.equal(executor.getJob(node.data.lastJobId!)?.batchWarning, expected);
      assert.equal(job.nodeFailures?.[0].batchWarning, expected);
      assert.equal(job.nodeFailures?.[0].reason, 'balance');
      const reopened = new ProjectStore(root);
      const saved = (await reopened.getCanvas(...ids)).nodes[0].data;
      assert.equal(saved.batchWarning ?? 0, expected);
    });
  }
}

for (const outcome of ['failed', 'rejected', 'timeout'] as const) test('video order ' + outcome, async t => {
  const { store, ids, providers, run } = await fixture(t, 'video');
  await store.addProjectCost(ids[0], 0, { id: 'order', jobId: 'old', taskId: 'task', canvasId: ids[1], nodeId: 'shot',
    accountHash: 'fixture', status: outcome === 'timeout' ? 'failed' : 'pending', waitTimedOut: outcome === 'timeout',
    imageInputs: { key: 'original-image' }, take: { id: 'take', createdAt: 'now', prompt: 'Train', mode: 'text-to-video' } });
  providers.recoverVideo = async (_order, update) => {
    await update('failed', 0, undefined, outcome === 'rejected' ? 'input_image_rejected' : undefined);
    return undefined;
  };
  const job = await run();
  const node = (await store.getCanvas(...ids)).nodes[0];
  if (outcome === 'rejected') assert.equal(node.data.errorCode, 'input_image_rejected');
  assert.equal(job.nodeFailures?.[0].reason, 'order');
  assert.equal(job.nodeFailures?.[0].taskId, 'task');
});

for (const [label, error, reason] of [
  ['timeout', new Error('Network timeout'), 'network'],
  ['unknown charge', new VideoSubmissionUnknownError(), 'order'],
  ['unconfirmed submission', new OpenDesignMediaError('video', 409, 'request_state_unknown'), 'order'],
] as const) {
  test('a saved first video cannot hide a later ' + label, async t => {
    const { store, ids, providers, run } = await fixture(t, 'video', 2);
    let calls = 0;
    providers.generateVideo = async input => {
      if (++calls === 2) throw error;
      await input.onReceipt!({ taskId: 'first', status: 'succeeded', modelId: 'video', accountHash: 'fixture' });
      return { outputs: [{ buffer: VALID_MP4_BUFFER, mimeType: 'video/mp4' }], model: 'video' };
    };
    const job = await run();
    assert.equal(calls, 2);
    assert.equal((await store.getProject(ids[0])).videoOrders?.[0].status, 'saved');
    assert.equal((await store.getCanvas(...ids)).nodes[0].data.takeHistory?.length, 1);
    assert.equal(job.nodeFailures?.[0].reason, reason);
    assert.equal(job.nodeFailures?.[0].batchWarning, 2);
  });
}

test('missing input keeps the original idle status, generic validation is not missing input', async t => {
  const { store, ids, providers, executor } = await fixture(t, 'image');
  await store.addNode(...ids, { id: 'missing', type: 'image', data: { mode: 'image-to-image', prompt: 'No source' } });
  providers.generateImage = async () => { throw new NodeValidationError('Unrecognized option'); };
  const { canvas, job } = await executor.runWorkflow(...ids, { all: true, stopOnError: false });
  assert.equal(canvas.nodes.find(n => n.id === 'missing')!.data.status, 'idle');
  assert.deepEqual(Object.fromEntries(job.nodeFailures!.map(f => [f.nodeId, f.reason])), { missing: 'input', shot: 'other' });
});

test('an ambiguous first dispatch still warns and does not invent a cause', async t => {
  const { run, providers } = await fixture(t, 'image', 4);
  providers.generateImage = async () => { throw new Error('Unexpected response'); };
  const job = await run();
  assert.equal(job.nodeFailures?.[0].reason, 'other');
  assert.equal(job.nodeFailures?.[0].batchWarning, 4);
});

test('a later single-node failure replaces a prior skip without consulting job history', async t => {
  const { ids, store, providers, executor } = await fixture(t, 'image', 2);
  await store.updateNode(...ids, 'shot', { data: { status: 'error', batchWarning: 0 } });
  providers.generateImage = async () => { throw new Error('Network timeout'); };
  await assert.rejects(executor.runNode(...ids, 'shot'), /Network timeout/);
  assert.equal((await store.getCanvas(...ids)).nodes[0].data.batchWarning, 2);
});

for (const status of ['saved', 'failed'] as const) test(status + ' historical timeout does not explain unrelated validation', async t => {
  const { ids, store, run, executor } = await fixture(t, 'video');
  await store.addProjectCost(ids[0], 0, { id: 'old', taskId: 'stale', canvasId: ids[1], nodeId: 'shot',
    accountHash: 'fixture', status, waitTimedOut: true,
    take: { id: 'old', createdAt: 'now', prompt: 'Train', mode: 'image-to-video' } });
  t.mock.method(executor, 'runNode', async () => { throw new NodeValidationError('Node busy'); });
  const job = await run();
  assert.equal(job.nodeFailures?.[0].reason, 'other');
  assert.equal(job.nodeFailures?.[0].taskId, undefined);
});

test('a skipped batch with an earlier job has no charge warning after jobs expire', async t => {
  const { ids, store, providers, executor } = await fixture(t, 'image', 2);
  await store.addNode(...ids, { id: 'next', type: 'image', data: {
    lastJobId: 'older', batchCount: 3, prompt: 'Next', mode: 'image-to-image',
  } });
  await store.updateCanvas(...ids, { edges: [{ id: 'e', source: 'shot', target: 'next' }] });
  providers.generateImage = async () => { throw new Error('Timeout'); };
  const { job } = await executor.runWorkflow(...ids, { all: true, stopOnError: false });
  assert.equal(job.nodeFailures?.find(f => f.nodeId === 'next')?.reason, 'skipped');
  const data = (await store.getCanvas(...ids)).nodes.find(n => n.id === 'next')!.data;
  assert.equal(data.batchWarning, 0);
});

test('local rejection before taking ownership cannot inherit a previous batch warning', async t => {
  const { ids, store, providers, executor } = await fixture(t, 'video', 2);
  const frame = await store.saveAssetBuffer(ids[0], {
    filename: 'frame.png', kind: 'image', role: 'first_frame', buffer: VALID_PNG_BUFFER,
  });
  await store.updateNode(...ids, 'shot', { data: {
    mode: 'image-to-video', inputAssets: [frame], lastJobId: 'older',
    rejectedImage: { key: JSON.stringify([JSON.stringify([null, frame.relativePath])]) },
  } });
  let calls = 0;
  providers.generateVideo = async () => { calls++; throw new Error('Unexpected generation'); };
  await assert.rejects(executor.runNode(...ids, 'shot'), { code: 'input_image_rejected' });
  assert.equal(calls, 0);
  const data = (await store.getCanvas(...ids)).nodes[0].data;
  assert.equal(data.lastJobId, 'older');
  assert.equal(data.batchWarning, 0);
});

test('late running saves retain the server charge decision after the job expires', async t => {
  const { ids, store, providers, executor, run } = await fixture(t, 'image', 2);
  providers.generateImage = async () => { throw new OpenDesignMediaError('image', 402, 'insufficient_balance'); };
  await run();
  const current = await store.getCanvas(...ids);
  const incoming = structuredClone(current.nodes);
  incoming[0].data.status = 'running';
  incoming[0].data.batchWarning = 2;
  const [merged] = executor.mergeClientCanvasNodes(current, incoming);
  assert.equal(merged.data.status, 'error');
  assert.equal(merged.data.batchWarning, 0);
});
