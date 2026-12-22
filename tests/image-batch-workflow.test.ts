import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { ProjectStore } from '../server/projects/store.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';
import { imageLedger, readImageBatches } from '../server/workflows/image-batches.ts';
import { makeValidPng } from './fixtures/media.ts';

async function interrupted(t: TestContext, reason: string, workflow: boolean) {
  const dir = await mkdtemp(path.join(tmpdir(), 'image-batch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new ProjectStore(dir, {}, { OPENTV_MEDIA_BATCHES: '1' });
  const { project, canvas } = await store.createProject({ name: 'partial' });
  const args = [project.id, canvas.id, 'shot'] as const;
  await store.addNode(project.id, canvas.id, { id: 'shot', type: 'image',
    data: { label: 'shot', prompt: 'original', model: 'fixture', providerId: 'opendesign-account', batchCount: 4 } });
  if (workflow) {
    await store.addNode(project.id, canvas.id, { id: 'next', type: 'image',
      data: { label: 'next', prompt: 'downstream', model: 'fixture', mode: 'image-to-image', providerId: 'custom' } });
    await store.updateCanvas(project.id, canvas.id, { edges: [{ id: 'link', source: 'shot', target: 'next' }] });
  }
  const file = imageLedger(project.rootDir, canvas.id, 'shot');
  const keys: string[] = [];
  const downstream: string[][] = [];
  const controller = new AbortController();
  const unexpected = async (): Promise<never> => { throw new Error('Unexpected provider'); };
  let interrupt = true;
  const executor = new WorkflowExecutor(store, {
    checksDispatch: true,
    generateText: unexpected, generateVideo: unexpected, generateAudio: unexpected,
    async generateImage({ batchItem, beforeDispatch, prompt, imagePaths, idempotencyKey }) {
      if (prompt === 'downstream') {
        assert.equal(batchItem, undefined);
        assert.ok(idempotencyKey?.endsWith(':next'));
        downstream.push(imagePaths!);
      } else {
        assert.ok(batchItem);
        const key = batchItem.prepare({ accountHash: 'member' }, 'fixture');
        if (interrupt && keys.length === 1) {
          interrupt = false;
          if (reason === 'cancel') controller.abort();
          else if (reason !== 'accepted') throw new Error(reason);
        }
        await beforeDispatch?.();
        if (!batchItem.taskId) {
          batchItem.dispatch('generate', JSON.stringify({ prompt }), []);
          keys.push(key);
          batchItem.accepted('task-' + keys.length);
          if (reason === 'accepted' && keys.length === 2) throw new Error(reason);
        }
      }
      return { model: 'fixture', costUsd: 0.25, outputs: [{ buffer: makeValidPng(keys.length), mimeType: 'image/png' }] };
    },
  });
  await assert.rejects(executor.runNode(...args, { signal: controller.signal }));
  const [first] = readImageBatches(file);
  assert.equal(first.items[0].status, 'saved');
  assert.equal(first.items[1].status, reason === 'accepted' ? 'submitted' : 'unsubmitted');
  const read = async () => (await store.getCanvas(project.id, canvas.id)).nodes.find(n => n.id === 'shot')!.data;
  const runWorkflow = () => executor.runWorkflow(project.id, canvas.id, { all: true });
  return { keys, first, downstream, read, runWorkflow, run: () => executor.runNode(...args),
    edit: () => store.updateNode(...args, { data: { prompt: 'changed' } }) };
}

for (const reason of ['cancel', 'upload failed', 'authentication failed']) {
  for (const edited of [false, true]) {
    test('before image two ' + reason + ' never consumes the next ' + (edited ? 'edited' : 'unchanged') + ' run', async t => {
      const { keys, first, read, run, edit } = await interrupted(t, reason, false);
      if (edited) await edit();
      await run();
      const data = await read();
      assert.equal(data.status, 'completed');
      assert.equal(data.outputAssets?.length, 4);
      assert.equal(data.batchWarning, undefined);
      assert.equal(keys.length, edited ? 5 : 4);
      assert.equal(new Set(keys).size, keys.length);
      if (edited) assert.ok(!keys[1].startsWith(first.id));
      else assert.deepEqual(keys, first.items.map(i => i.key));
      assert.equal(data.takeHistory?.[0].outputAssets?.[0].id, first.items[0].outputs?.[0].id);
    });
  }
}

for (const reason of ['upload failed', 'accepted']) {
  test('workflow after ' + reason + ' only passes a full current batch downstream', async t => {
    const { keys, downstream, read, runWorkflow } = await interrupted(t, reason, true);
    if (reason === 'accepted') {
      await assert.rejects(runWorkflow(), /restored/);
      assert.deepEqual(downstream, []);
      assert.equal(keys.length, 2);
    }
    await runWorkflow();
    assert.equal(keys.length, 4);
    assert.equal((await read()).outputAssets?.length, 4);
    assert.equal(downstream.length, 1);
    assert.equal(downstream[0].length, 4);
  });
}
