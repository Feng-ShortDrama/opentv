import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { AssetRef } from '../shared/types.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { imageLedger, readImageBatches, reserveImage } from '../server/workflows/image-batches.ts';

async function setup(t: TestContext, batchCount = 4, route = 'node') {
  const root = await mkdtemp(path.join(tmpdir(), 'image-process-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ProjectStore(root);
  const { project, canvas } = await store.createProject({ name: 'run', tags: route === 'adaptation' ? ['adaptation'] : [] });
  const { node } = await store.addNode(project.id, canvas.id, { type: 'image', data: {
    model: 'fixture', providerId: 'opendesign-account', prompt: 'run', batchCount,
  } });
  const file = imageLedger(project.rootDir, canvas.id, node.id);
  const child = (phase: string, entry = route) => fork(new URL('./fixtures/image-process.ts', import.meta.url),
    [root, project.id, canvas.id, node.id, phase, entry], { execArgv: ['--experimental-strip-types'], signal: t.signal });
  const reopen = async () => {
    reserveImage(file)();
    const [batch] = readImageBatches(file);
    const posts = (await readFile(path.join(root, 'posts'), 'utf8')).split('\n').filter(Boolean);
    const result = (await store.getCanvas(project.id, canvas.id)).nodes.find(n => n.id === node.id)!;
    return { batch, posts, result };
  };
  return { child, reopen, project };
}

for (const route of ['node', 'workflow', 'adaptation', 'mcp', 'guarded-workflow']) {
  for (const phase of ['posted', 'accepted', 'remote', 'file', 'canvas', 'ledger']) {
    test(route + ' restart after ' + phase + ' on image two keeps all four results and four unique keys', async t => {
      const { child, reopen, project } = await setup(t, 4, route);
      assert.deepEqual(await once(child(phase), 'exit'), [42, null]);
      const initial = await reopen();
      const keys = Array.from({ length: 4 }, (_, i) => initial.batch.id + '-b' + i + '-r0');
      assert.deepEqual(initial.posts, keys.slice(0, 2));
      const attached = phase === 'canvas' || phase === 'ledger';
      assert.equal(initial.result.data.takeHistory?.length, attached ? 2 : 1);
      assert.equal(initial.batch.items[1].status, phase === 'posted' ? 'unknown' : phase === 'ledger' ? 'saved' : 'submitted');
      const manual = phase === 'posted' && route !== 'node';
      if (manual) {
        assert.deepEqual(await once(child('blocked'), 'exit'), [44, null]);
        assert.deepEqual((await reopen()).posts, initial.posts);
      }
      const lookupOnly = !attached && phase !== 'posted';
      const workflow = route !== 'node' && route !== 'mcp';
      assert.deepEqual(await once(child('resume', manual ? 'node' : route), 'exit'), [lookupOnly && workflow ? 45 : 0, null]);
      if (lookupOnly) {
        const lookup = await reopen();
        assert.deepEqual(lookup.posts, initial.posts);
        assert.equal(lookup.result.data.stale, true);
        assert.deepEqual(await once(child('continue'), 'exit'), [0, null]);
      }
      const { batch, posts, result } = await reopen();
      assert.equal(batch.id, initial.batch.id);
      assert.deepEqual(posts, phase === 'posted' ? [keys[0], keys[1], ...keys.slice(1)] : keys);
      assert.equal(result.data.status, 'completed');
      assert.equal(result.data.takeHistory?.length, 4);
      assert.equal(result.data.outputAssets?.length, 4);
      for (const item of batch.items) {
        assert.equal(item.taskId, 'task-' + item.index);
        assert.equal(item.status, 'saved');
        const asset: AssetRef = result.data.outputAssets![item.index];
        assert.equal(item.outputs?.[0]?.id, asset.id);
        assert.ok((await readFile(path.join(project.rootDir, asset.relativePath))).length);
      }
    });
  }
}

test('two processes submit the same image node once', async t => {
  const { child, reopen } = await setup(t, 1);
  const first = child('hold');
  const exit = once(first, 'exit');
  assert.equal((await Promise.race([once(first, 'message'), exit]))[0], 'submitted');
  try { assert.deepEqual(await once(child('contender'), 'exit'), [43, null]); }
  finally { first.send('release'); }
  assert.deepEqual(await exit, [0, null]);
  const { batch, posts } = await reopen();
  assert.deepEqual(posts, [batch.id + '-b0-r0']);
});
