import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { ProjectStore } from '../server/projects/store.ts';
import { createWorkflowProviderAdapter } from '../server/providers/store.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';
import { imageLedger, readImageBatches } from '../server/workflows/image-batches.ts';
import { createQuotaFixture } from './fixtures/opendesign-quota.ts';

async function fixture(t: TestContext, count = 1, enabled = true) {
  const { studio, state, createVideoNode } = await createQuotaFixture(t, { mediaBatches: enabled });
  const { project, canvas } = await studio.store.createProject({ name: 'images' });
  const node = createVideoNode('shot', 'Shot', 'test prompt');
  node.type = 'image';
  node.data = { label: 'Shot', status: 'idle', nodeType: 'image', model: 'opendesign:nano-banana-3',
    providerId: 'opendesign-account', prompt: 'test prompt', mode: 'text-to-image', batchCount: count };
  await studio.store.updateCanvas(project.id, canvas.id, { nodes: [node] });
  const args = [project.id, canvas.id, node.id] as const;
  const file = imageLedger(project.rootDir, canvas.id, node.id);
  const reopen = () => new WorkflowExecutor(new ProjectStore(path.dirname(project.rootDir), {},
    { OPENTV_MEDIA_BATCHES: enabled ? '1' : '0' }), createWorkflowProviderAdapter(studio.providers));
  const run = () => reopen().runNode(...args);
  const batches = () => readImageBatches(file);
  return { state, node, studio, project, canvas, file, args, batches, reopen, run };
}

test('four image orders record exact request bytes and only committed canvas takes', async t => {
  const { run, state, batches, project } = await fixture(t, 4);
  const result = await run();
  const [batch] = batches();
  assert.equal(batch.total, 4);
  assert.equal(batch.workspaceId, 'ws_team');
  assert.match(batch.accountHash, /^[a-f0-9]{64}$/);
  assert.match(batch.inputFingerprint, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(batch), /test prompt|creator@test/);
  assert.equal(state.requests.length, 4);
  for (let i = 0; i < 4; ++i) {
    const item = batch.items[i];
    const request = state.requests[i];
    assert.equal(item.index, i);
    assert.equal(item.status, 'saved');
    assert.equal(item.key, batch.id + '-b' + i + '-r0');
    assert.equal(request.key, item.key);
    assert.equal(item.requestFingerprint, createHash('sha256').update(request.body).digest('hex'));
    assert.ok(item.firstSubmittedAt);
    assert.equal(item.outputs?.length, 1);
    assert.ok((await readFile(path.join(project.rootDir, item.outputs![0].relativePath))).length);
    assert.equal(item.taskId, 'img-' + (i + 1));
    assert.equal(result.node.data.outputAssets?.[i].id, item.outputs![0].id);
  }
});

test('an expired login and a different draft recover the accepted task before validation', async t => {
  const { run, state, batches, args, studio } = await fixture(t);
  state.imagePollUnauthorized = true;
  await assert.rejects(run());
  assert.equal(batches()[0].items[0].taskId, 'img-1');
  await studio.store.updateNode(...args, { data: { prompt: 'edited', model: 'invalid', batchCount: 4 } });
  state.imagePollUnauthorized = false;
  const result = await run();
  assert.equal(result.node.data.stale, true);
  assert.equal(result.node.data.outputAssets?.length, 1);
  assert.equal(batches()[0].items[0].status, 'saved');
  assert.equal(state.requests.length, 1);
});

test('legacy AtlasCloud without a key falls back to an account image', async t => {
  const { studio, args, state, batches, run } = await fixture(t);
  await studio.store.updateNode(...args, { data: { providerId: 'atlascloud', model: ' nano-banana-3' } });
  await run();
  assert.equal(state.requests[0].key, batches()[0].id + '-b0-r0');
});
