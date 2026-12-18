import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Hono } from 'hono';
import { ProjectStore } from '../server/projects/store.ts';
import type { ProviderService } from '../server/providers/store.ts';
import { AdaptService } from '../server/remake/adapt.ts';
import { registerRemakeRoutes } from '../server/remake/routes.ts';
import type { RemakeService } from '../server/remake/service.ts';
import { OpenTvTracker } from '../server/tracking.ts';
import { WorkflowExecutor, type ProviderGatewayLike } from '../server/workflows/executor.ts';
import { GenerationTrace } from '../server/generation-tracking.ts';
import { nodeContext } from '../server/workflows/product-tracking.ts';
import { artifactKey, creationKeys, toolPurpose } from '../shared/creation-tracking.ts';
import type { CanvasNode } from '../shared/types.ts';
import { startMockCollector } from './helpers/tracking-collector.ts';

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'otv-creation-'));
  const collector = await startMockCollector();
  const tracker = new OpenTvTracker({
    configFilePath: path.join(root, 'test.json'), spmA: 99, endpoint: collector.url, environment: 'test', forceAllowInTests: true,
  });
  t.after(async () => {
    await tracker.shutdown();
    await collector.close();
    await rm(root, { force: true, recursive: true });
  });
  const rows = (name: string) => collector.events.filter(e => e.event === name).map(e => e.properties!);
  return { tracker, root, collector, rows };
}

test('concurrent analyses, reuse, build retry, fork and persisted project join across separate API requests', async t => {
  const { tracker, root, collector, rows } = await fixture(t);
  const store = new ProjectStore(root);
  const providers = { listModels: async () => [] } as unknown as ProviderService;
  const service = new AdaptService(store, providers, { capabilities: async () => ({}) } as RemakeService, {
    tracker, async generate() {
      const sequence = Array.from({ length: 4 }, (_, i) => ({
        title: 'secretCanary' + i, durationSec: 4, summary: 'secretCanary', stage: i === 3 ? 'resolution' : 'setup',
      }));
      return { modelUsed: 'mock', data: { beats: sequence, shots: sequence } };
    },
  });
  const app = new Hono();
  registerRemakeRoutes(app, { store, providers, adaptService: service, tracker });
  const post = async (route: string, body: unknown, status = 201, dnt = false) => {
    const response = await app.request('/api/remake/adapt/' + route, {
      method: 'POST', headers: {
        host: '127.0.0.1', 'Content-Type': 'application/json', 'X-OpenTV-Action-Id': randomUUID(),
        'X-OpenTV-Surface': 'desktop', ...(dnt ? { DNT: '1' } : {}),
      }, body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result).slice(0, 180));
    return result;
  };
  const story = (i: number) => ({ storyText: 'A secretCanary returns to a lighthouse and finds a letter ' + i });
  const [one, two] = await Promise.all([post('analyze', story(1)), post('analyze', story(2))]);
  const analysisId = one.analysis.id;
  assert.notEqual(analysisId, two.analysis.id);
  assert.ok((await post('analyze', story(1), 200)).reused);
  await post('analyze', story(1), 200, true);
  const { draft } = await post('draft-script', { analysisId, shotCount: 4 });
  const duplicate = await post(analysisId + '/runs/' + draft.runId + '/duplicate', {});
  const runId = duplicate.draft.runId;
  await post('build-workflow', { analysisId, runId: 'missing-run' }, 404);
  const { workflow } = await post('build-workflow', { analysisId, runId });
  await tracker.flush();
  const starts = rows('creation_step_started');
  const ends = rows('creation_step_finished');
  assert.equal(starts.length, 7);
  assert.equal(ends.length, 7);
  assert.equal(new Set(starts.map(e => e.action_id)).size, 7);
  for (const start of starts) {
    const end = ends.find(e => e.step_id === start.step_id)!;
    assert.ok(start.creation_id && start.step_id && start.action_id);
    assert.equal(start.creation_id, end.submitted_creation_id ?? end.creation_id);
    assert.equal(start.action_id, end.action_id);
    assert.equal(end.surface, 'desktop');
    assert.equal(end.outcome, start.script_id === creationKeys(analysisId, 'missing-run').script_id ? 'failure' : 'success');
  }
  const keys = creationKeys(analysisId, runId);
  const original = creationKeys(analysisId, draft.runId);
  assert.notEqual(keys.script_id, original.script_id);
  assert.equal(ends.find(e => e.reused)?.creation_id, keys.creation_id);
  assert.partialDeepStrictEqual(ends.find(e => e.stage === 'duplicate'), { ...keys, source_script_id: original.script_id });
  const build = ends.find(e => e.stage === 'build' && e.outcome === 'success')!;
  assert.equal(rows('work_created').length, 1);
  assert.ok(build.work_id && workflow.projectId);
  assert.partialDeepStrictEqual(rows('work_created')[0], { ...keys, work_id: build.work_id, step_id: build.step_id });
  assert.doesNotMatch(JSON.stringify(collector.batches), /secretCanary|lighthouse|adapt-[a-f0-9]{8}-/);
});

test('a timed out shot, retry, regeneration and cancellation share a node but never share attempt IDs', async t => {
  const { tracker, collector, rows } = await fixture(t);
  const project = { id: 'privateCanary', adaptationMeta: { sourceAnalysisId: 'privateCanary', runId: 'r1', sourceTitle: 'secret' } };
  const node = { type: 'video', id: 'adapt-shot-2-vid', data: { status: 'idle' } } as CanvasNode;
  const start = () => new GenerationTrace(tracker, { workId: project.id, ctx: nodeContext({}, project, 'privateCanary', node), nodeType: 'video' });
  start().finish({ outcome: 'failure', error: new Error('timeout: privateCanary') });
  node.data.status = 'error';
  start().finish({ outcome: 'success', artifactId: 'privateCanary' });
  node.data.status = 'completed';
  node.data.outputAssets = [{ id: 'privateCanary', name: 'secret', kind: 'video', relativePath: 'secret', createdAt: new Date().toISOString() }];
  start().finish({ outcome: 'cancelled' });
  for (const status of [401, 402]) start().finish({ outcome: 'failure', error: { status } });
  await tracker.flush();
  const attempts = rows('generation_finished');
  assert.equal(new Set(attempts.map(e => e.generation_id)).size, 5);
  assert.equal(new Set(attempts.map(e => e.node_key)).size, 1);
  assert.ok(attempts.every(e => e.shot_no === 2 && e.creation_id && e.script_id && e.node_key));
  assert.deepEqual(attempts.map(e => e.disposition), ['failed', undefined, 'cancelled', 'blocked', 'blocked']);
  assert.deepEqual(attempts.map(e => e.error_category), ['timeout', undefined, 'cancelled', 'auth_expired', 'insufficient_balance']);
  assert.deepEqual(attempts.slice(0, 3).map(e => e.intent), ['initial', 'retry', 'regenerate']);
  assert.equal(attempts[1].artifact_id, artifactKey(project.id, 'privateCanary'));
  assert.equal(attempts[1].artifact_id, attempts[2].previous_artifact_id);
  assert.doesNotMatch(JSON.stringify(collector.batches), /privateCanary|secret/);
  for (const tool of ['opentv_get_job', 'opentv_list_jobs', 'opentv_read_tool_result']) assert.equal(toolPurpose(tool), 'status_read');
});

test('credential and balance checks can stop a real node request before any provider generation', async t => {
  const { tracker, root, rows } = await fixture(t);
  const store = new ProjectStore(root);
  const { project, canvas } = await store.createProject({ name: 'preflight' });
  for (const status of [401, 402]) {
    const executor = new WorkflowExecutor(store, {
      async withWorkflowAccount() { throw Object.assign(new Error('privateCanary'), { status }); },
    } as unknown as ProviderGatewayLike, {}, tracker);
    await assert.rejects(executor.runNode(project.id, canvas.id, 'adapt-shot-7-vid', {
      tracking: { caller: 'ui', ctx: { surface: 'web', actionId: randomUUID() } },
    }), /privateCanary/);
  }
  await tracker.flush();
  const blocks = rows('creation_blocked');
  assert.deepEqual(blocks.map(e => e.error_category), ['auth_expired', 'insufficient_balance']);
  assert.ok(blocks.every(e => e.shot_no === 7 && e.action_id && e.disposition === 'blocked'));
  assert.equal(rows('generation_started').length, 0);
  assert.equal(rows('generation_finished').length, 0);
});
