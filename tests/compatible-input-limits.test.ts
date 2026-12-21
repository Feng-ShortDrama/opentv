import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkCompatibleLimits } from '../server/providers/provider-support.ts';
import { compatibleCatalog } from '../shared/compatible-capabilities.ts';
import { ModelUnavailableError } from '../server/providers/store.ts';
import { createServer } from './fixtures/server.ts';
import { makeValidPng } from './fixtures/media.ts';

test('frame references count once and the declared boundary is inclusive', () => {
  const [model] = compatibleCatalog({ providerId: 'studio', baseUrl: 'https://studio.invalid/v1' },
    new Map([['clip', { modality: 'video', maxInputImages: 2 }]]));
  const frames = { image: 'start.png', lastImage: 'end.png' };
  checkCompatibleLimits(model, { ...frames, referenceImages: ['start.png', 'end.png'] });
  assert.throws(() => checkCompatibleLimits(model, { ...frames, referenceImages: ['extra.png'] }),
    { name: 'ModelUnavailableError', modelId: 'clip', message: /at most 2 input images/ });
});

test('compatible reference limits return HTTP 400 model_unavailable before submission', async t => {
  const root = await mkdtemp(join(tmpdir(), 'opentv-compatible-limit-'));
  const studio = await createServer({
    configPath: join(root, 'config.json'), projectsDir: join(root, 'projects'), templatesPath: join(root, 'templates.json'),
    enableWatcher: false, tracking: { spmA: null }, prismCatalog: { env: 'off' },
  });
  t.after(async () => {
    await studio.close();
    await rm(root, { recursive: true, force: true });
  });
  const providerId = 'studio';
  const model = 'gpt-image-2';
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(String(url));
    return Response.json({ data: [{ id: model }] });
  });
  await studio.providers.upsertProvider({ id: 'opendesign-account', enabled: false });
  await studio.providers.upsertProvider({ id: providerId, baseUrl: 'https://studio.invalid/v1', apiKey: 'fixture',
    customModels: [{
      id: model, name: model, displayName: model, modality: 'image', providerId, providerKind: 'openai-compatible',
      costTier: 'standard', categories: [], compatible: { source: 'manual', protocol: 'openai-images-edit',
        declared: { protocol: 'openai-images-edit', maxInputImages: 1 } },
    }],
  });
  const { project, canvas } = await studio.store.createProject({ name: 'Reference limits' });
  const inputAssets = await Promise.all([1, 2].map(i => studio.store.saveAssetBuffer(project.id, {
    buffer: makeValidPng(i), filename: i + '.png', kind: 'image',
  })));
  const { node } = await studio.store.addNode(project.id, canvas.id, {
    type: 'image', data: { providerId, model, prompt: 'Rain', mode: 'image-to-image', inputAssets },
  });
  const response = await studio.app.request(`/api/projects/${project.id}/canvases/${canvas.id}/nodes/${node.id}/run?wait=1`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const body = await response.json() as { code: string; modelId: string; error: string };
  assert.equal(response.status, 400);
  assert.equal(body.code, 'model_unavailable');
  assert.equal(body.modelId, model);
  assert.match(body.error, /at most 1 input images/);
  await assert.rejects(studio.executor.runWorkflow(project.id, canvas.id, { all: true }), ModelUnavailableError);
  assert.ok(calls.every(url => url.endsWith('/models')));
});
