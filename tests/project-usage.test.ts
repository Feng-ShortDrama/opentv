import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { computeUsageAnalytics } from '../server/projects/analytics.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';

async function setup(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-usage-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ProjectStore(root);
  const { project, canvas } = await store.createProject({ name: 'Local usage' });
  const usage = () => computeUsageAnalytics(new ProjectStore(root));
  return { root, store, ids: [project.id, canvas.id] as const, usage };
}

test('OPEND-7242: copies, take selection, deletion and undo preserve historical usage', async t => {
  const { store, ids, usage } = await setup(t);
  const modelId = 'opendesign:happywan';
  const takeHistory = [0.0375, 0.015].map((costUsd, i) => ({
    id: `take-${i}`, createdAt: new Date(i).toISOString(), modelId, costUsd, prompt: 'private prompt',
    durationSec: i ? 10 : 5,
  }));
  const { node } = await store.addNode(...ids, {
    type: 'video', data: { model: modelId, takeHistory, activeTakeIndex: 1, status: 'completed' },
  });
  for (const take of takeHistory) await store.addProjectCost(ids[0], take.costUsd);
  const expected = await usage();
  assert.equal(expected.totalGenerations, 2);
  assert.equal(expected.totalCostUsd, 0.0525);
  assert.deepEqual(expected.byModel, [{ modelId, count: 2, costUsd: 0.0525 }]);
  node.data.activeTakeIndex = 0;
  await store.updateCanvas(...ids, { nodes: [node, { ...node, id: 'copy' }] });
  assert.deepEqual(await usage(), expected);
  await store.deleteNode(...ids, 'copy');
  const duplicate = await store.duplicateCanvas(...ids);
  assert.deepEqual(await usage(), expected);
  await store.deleteCanvas(ids[0], duplicate.id);
  await store.deleteNode(...ids, node.id);
  assert.deepEqual(await usage(), expected);
  assert.doesNotMatch(JSON.stringify(await store.getProject(ids[0])), /private prompt/);
  await store.updateCanvas(...ids, { nodes: [node] });
  assert.deepEqual(await usage(), expected);
});

test('OPEND-7242: deleting the only canvas with history retains even zero-cost takes', async t => {
  const { store, ids, usage } = await setup(t);
  await store.addNode(...ids, { type: 'video', data: {
    takeHistory: [{ id: 'take-free', createdAt: new Date().toISOString(), costUsd: 0, prompt: '' }],
  } });
  await store.createCanvas(ids[0], { name: 'Empty' });
  await store.deleteCanvas(...ids);
  assert.equal((await usage()).totalGenerations, 1);
});

test('OPEND-7250: concurrent project cost increments cannot overwrite one another', async t => {
  const { store, ids } = await setup(t);
  await Promise.all([0.0002, 0.0006, 0.0002, 0.0006].map(cost => store.addProjectCost(ids[0], cost)));
  assert.equal((await store.getProject(ids[0])).totalCostUsd, 0.0016);
});

test('OPEND-7250: independent server and MCP stores serialize accounting and canvas changes', async t => {
  const { root, store, ids, usage } = await setup(t);
  const mcp = new ProjectStore(root);
  const { node } = await store.addNode(...ids, { type: 'audio', data: {
    takeHistory: [{ id: 'take-1', createdAt: new Date().toISOString(), costUsd: 0.0002, prompt: '' }],
  } });
  await Promise.all([
    store.addProjectCost(ids[0], 0.0002),
    mcp.addProjectCost(ids[0], 0.0006),
    store.deleteNode(...ids, node.id),
    mcp.updateProject(ids[0], { name: 'Renamed' }),
  ]);
  const project = await mcp.getProject(ids[0]);
  assert.equal(project.totalCostUsd, 0.0008);
  assert.equal(project.name, 'Renamed');
  assert.equal(project.archivedTakeUsage?.length, 1);
  assert.equal((await usage()).totalGenerations, 1);
});

for (const parallel of [true, false]) {
  test(`OPEND-7250: two ${parallel ? 'parallel' : 'serial'} rounds of speech survive node deletion`, async t => {
    const { store, ids, usage } = await setup(t);
    const byte = 'opendesign:byteplus-tts-2';
    const eleven = 'opendesign:elevenlabs/v4-turbo/text-to-speech';
    const calls: string[] = [];
    const executor = new WorkflowExecutor(store, {
      async generateText() { throw new Error('unexpected text'); },
      async generateImage() { throw new Error('unexpected image'); },
      async generateVideo() { throw new Error('unexpected video'); },
      async generateAudio({ model, text }) {
        assert.equal(text, '列车即将进站');
        assert.ok(model === byte || model === eleven);
        calls.push(model);
        return { outputs: [], model, costUsd: model === byte ? 0.0002 : 0.0006 };
      },
    });
    const nodes = ['a', 'b', 'c', 'd'];
    for (const [i, id] of nodes.entries()) {
      await store.addNode(...ids, {
        id, type: 'audio', data: { model: i % 2 ? eleven : byte, dialogueText: '列车即将进站' },
      });
    }
    for (let round = 0; round < 2; round++) {
      if (parallel) await executor.runWorkflow(...ids, { all: true, guarded: true, concurrency: 4 });
      else for (const id of nodes) await executor.runNode(...ids, id, { guarded: true });
    }
    assert.equal(calls.length, 8);
    assert.equal((await store.getProject(ids[0])).totalCostUsd, 0.0032);
    const expected = await usage();
    assert.equal(expected.totalGenerations, 8);
    assert.equal(expected.totalCostUsd, 0.0032);
    assert.deepEqual(expected.byModel, [
      { modelId: eleven, count: 4, costUsd: 0.0024 },
      { modelId: byte, count: 4, costUsd: 0.0008 },
    ]);
    await store.updateCanvas(...ids, { nodes: [] });
    assert.deepEqual(await usage(), expected);
  });
}

test('project deletion waits for accounting and leaves no partial project', async t => {
  const { store, ids, root } = await setup(t);
  const mcp = new ProjectStore(root);
  const [updated] = await Promise.all([
    store.addProjectCost(ids[0], 0.0006),
    store.deleteProject(ids[0]),
  ]);
  assert.equal(updated.totalCostUsd, 0.0006);
  assert.deepEqual(await mcp.listProjects(), []);
  await assert.rejects(mcp.addProjectCost(ids[0], 0.0002), /Project not found/);
});

test('independent stores preserve concurrent folder registrations and unlinks', async t => {
  const { root, store } = await setup(t);
  const mcp = new ProjectStore(root);
  const external = await mkdtemp(path.join(os.tmpdir(), 'opentv-linked-'));
  t.after(() => rm(external, { recursive: true, force: true }));
  const [a, b] = await Promise.all([
    store.linkFolder(path.join(external, 'a')),
    mcp.linkFolder(path.join(external, 'b')),
  ]);
  assert.equal(await store.resolveProjectRoot(a.project.id), a.project.rootDir);
  assert.equal(await store.resolveProjectRoot(b.project.id), b.project.rootDir);
  const [, c] = await Promise.all([
    store.deleteProject(a.project.id),
    mcp.linkFolder(path.join(external, 'c')),
  ]);
  await assert.rejects(store.resolveProjectRoot(a.project.id), /Project not found/);
  assert.equal(await store.resolveProjectRoot(b.project.id), b.project.rootDir);
  assert.equal(await store.resolveProjectRoot(c.project.id), c.project.rootDir);
});
