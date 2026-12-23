import assert from 'node:assert/strict';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { createQuotaFixture } from './opendesign-quota.ts';
import { createWorkflowProviderAdapter } from '../../server/providers/store.ts';
import { ProjectStore } from '../../server/projects/store.ts';
import { WorkflowExecutor } from '../../server/workflows/executor.ts';
import type { MediaChoice, MediaRetry } from '../../shared/media-retry.ts';

export async function setup(t: TestContext, kind: 'video' | 'image', batchCount = 3, enabled = true) {
  const { studio, state, createVideoNode } = await createQuotaFixture(t, { mediaBatches: enabled, videoQuota: 4 });
  const { store, app } = studio;
  const { project, canvas } = await store.createProject({ name: 'retry' });
  const node = createVideoNode('shot', 'Shot', 'original', { batchCount });
  if (kind === 'image') {
    node.type = kind;
    node.data = { label: 'Shot', status: 'idle', nodeType: kind, model: 'opendesign:nano-banana-3',
      providerId: 'opendesign-account', prompt: 'original', mode: 'text-to-image', batchCount };
  }
  await store.updateCanvas(project.id, canvas.id, { nodes: [node] });
  const args = [project.id, canvas.id, node.id] as const;
  const url = '/api/projects/' + project.id + '/canvases/' + canvas.id + '/nodes/' + node.id;
  const view = async () => {
    const response = await app.request(url + '/media-retry');
    assert.equal(response.status, 200);
    const result = await response.json() as { retry: MediaRetry | null };
    if (result.retry) assert.deepEqual(Object.keys(result.retry).sort(), ['remaining', 'state', 'total', 'version']);
    return result.retry;
  };
  const choose = async (action: MediaChoice['action'] = 'fill') => {
    const current = await view();
    assert.ok(current);
    return { action, version: current.version };
  };
  const submit = (mediaChoice?: MediaChoice) => app.request(url + (mediaChoice ? '/run-media' : '/run') + '?wait=1', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mediaChoice }),
  });
  const reopen = () => new WorkflowExecutor(new ProjectStore(path.dirname(project.rootDir), {},
    { OPENTV_MEDIA_BATCHES: '1' }), createWorkflowProviderAdapter(studio.providers));
  const keys = () => state.requests.map(r => r.key);
  const fault = (index: number, unknown = false) => {
    const error = unknown ? { status: 409, body: { code: 'request_state_unknown' } }
      : { status: 400, body: { error: 'rejected' } };
    state.faultHandler = () => state.requests.length === index + 1 ? error : undefined;
    state.imageFault = index === 0 ? error : undefined;
    state.onImageSubmitted = () => { if (state.imageTasks === index) state.imageFault = error; };
  };
  const clear = () => { state.faultHandler = state.imageFault = state.onImageSubmitted = undefined; };
  return { args, state, store, studio, project, app, url, view, submit, choose, reopen, keys, fault, clear };
}
