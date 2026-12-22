import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { GenerationTrace } from '../server/generation-tracking.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { ModelUnavailableError } from '../server/providers/errors.ts';
import { generateOpenDesignVideo } from '../server/providers/opendesign.ts';
import { OpenTvTracker } from '../server/tracking.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';
import { VALID_PNG_BUFFER } from './fixtures/media.ts';
import { createTv104Fixture } from './helpers/opendesign-workspace-fixture.ts';

function recording(t: TestContext) {
  const tracker = new OpenTvTracker({ spmA: null });
  const capture = t.mock.method(tracker, 'capture');
  return { tracker, events: () => capture.mock.calls.map(call => call.arguments) };
}

for (const scope of ['single_node', 'workflow', 'resolved']) {
  test('video preflight reports exactly once for ' + scope, async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'video-failure-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const store = new ProjectStore(dir);
    const { project, canvas } = await store.createProject({ name: 'preflight' });
    const model = 'private-model';
    await store.updateCanvas(project.id, canvas.id, {
      nodes: [{ id: 'clip', type: 'video', position: { x: 0, y: 0 }, data: {
        nodeType: 'video', label: 'clip', prompt: 'private-prompt', status: 'idle', model,
        ...(scope === 'resolved' ? { mode: 'text-to-video' } : {}),
      } }], edges: [],
    });
    const { tracker, events } = recording(t);
    const unavailable = async (): Promise<never> => { throw new ModelUnavailableError(model, 'unavailable'); };
    const unexpected = async (): Promise<never> => assert.fail('unexpected generation');
    const executor = new WorkflowExecutor(store, {
      implicitVideoModel: unavailable, validateMediaBindings: unavailable,
      generateText: unexpected, generateImage: unexpected, generateVideo: unexpected, generateAudio: unexpected,
    }, {}, tracker);
    const workflow = scope === 'workflow';
    await assert.rejects(workflow ? executor.runWorkflow(project.id, canvas.id, { all: true }) :
      executor.runNode(project.id, canvas.id, 'clip'), ModelUnavailableError);
    const terminal = events().filter(([name]) => name.endsWith('_finished'));
    assert.deepEqual(terminal.map(([name]) => name), [workflow ? 'workflow_run_finished' : 'generation_finished']);
    const props = terminal[0][1]!;
    assert.equal(props.outcome, 'failure');
    assert.equal(props.failure_stage, workflow ? 'preflight' : 'prepare');
    if (workflow) assert.equal(props.executed_nodes, 0);
    else assert.equal(props.attempt_no, 1);
    for (const key of ['has_first_frame', 'has_last_frame']) {
      if (scope === 'resolved') assert.equal(props[key], false);
      else assert.equal(key in props, false);
    }
  });
}

const secret = 'https://private.example.com/image /users/private/file.png private-prompt';
for (const scenario of ['first', 'both', 'reference', 'none', 'read', 'upload', 'submit', 'download']) {
  test('platform video telemetry follows the wire request and failure in ' + scenario, async t => {
    const { state, home } = await createTv104Fixture(t);
    const { tracker, events } = recording(t);
    const trace = new GenerationTrace(tracker, { nodeType: 'video', runScope: 'single_node' });
    const model = 'opendesign:magi-2';
    trace.resolved(model, 'opendesign-account');
    const first = ['first', 'both', 'read', 'upload'].includes(scenario);
    const last = scenario === 'both';
    const code = scenario === 'first' ? 'plan_required' : secret;
    if (['first', 'both', 'none'].includes(scenario)) {
      state.terminalStatus = 'failed';
      state.taskError = { code, message: secret };
    }
    if (scenario === 'upload') state.rejectUpload = true;
    if (scenario === 'submit') state.rejectSubmit = true;
    if (scenario === 'download') state.contentStatus = 403;
    const result = trace.run(() => generateOpenDesignVideo({
      model, prompt: secret, workspaceId: 'ws_plus',
      image: scenario === 'read' ? path.join(home, 'missing.png') : first ? VALID_PNG_BUFFER : undefined,
      lastImage: last ? VALID_PNG_BUFFER : undefined,
      referenceImages: scenario === 'reference' ? [VALID_PNG_BUFFER] : undefined,
    }));
    if (scenario === 'reference') {
      await result;
      trace.finish({ outcome: 'success' });
    } else {
      await assert.rejects(result, error => {
        trace.finish({ outcome: 'failure', error, attemptNo: 1 });
        return true;
      });
    }
    const props = events().find(([name]) => name === 'generation_finished')![1]!;
    assert.doesNotMatch(JSON.stringify(props), /private|file\.png|missing\.png|https?:\/\//);
    const roles = (state.videoSubmissions[0]?.body.images as { role: string }[] | undefined)?.map(i => i.role) ?? [];
    if (state.videoSubmissions.length) {
      assert.equal(roles.includes('first_frame'), first);
      assert.equal(roles.includes('last_frame'), last);
    }
    const stage = state.terminalStatus ? 'poll' : scenario === 'reference' ? undefined : scenario;
    assert.deepEqual([props.has_first_frame, props.has_last_frame, props.failure_stage, props.upstream_error_code],
      [first, last, stage, state.terminalStatus ? (scenario === 'first' ? code : 'other') : undefined]);
  });
}
