import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { ProviderService } from '../server/providers/store.ts';
import { runwayInput, runwayOrder } from '../server/providers/runway.ts';
import { runwayModel, runwayUrl } from '../shared/runway.ts';
import type { RunReview } from '../shared/run-review.ts';
import { createServer } from './fixtures/server.ts';
import { makeValidPng } from './fixtures/media.ts';

const image = makeValidPng(60, 112, 210, 480, 320);
const result = makeValidPng(60, 112, 210, 960, 640);
const nodeData = { model: runwayModel.id, providerId: 'runway', mode: 'upscale', outscale: 2 };
const output = 'https://cdn.example.org/output.png?signature=private';
const channel = { id: 'runway', enabled: true, apiKey: 'offline', name: 'Runway Studio' };

async function fixture(t: TestContext) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'otv-upscale-'));
  t.after(() => rm(home, { force: true, recursive: true, maxRetries: 3 }));
  const env = t.mock.property(process, 'env');
  env.env = { PATH: env.env.PATH, SystemRoot: env.env.SystemRoot, NODE_TEST_CONTEXT: env.env.NODE_TEST_CONTEXT,
    TMPDIR: os.tmpdir(), HOME: home, USERPROFILE: home, AMR_HOME: path.join(home, '.amr'),
    OPENTV_HOME: home, OPENTV_TELEMETRY: '0', OPENTV_PRISM_ENV: 'off' };
  const configPath = path.join(home, 'config.json');
  const service = new ProviderService(configPath);
  await service.upsertProvider({ id: 'opendesign-account', enabled: false });
  await service.upsertProvider({ id: 'atlascloud', enabled: false });
  const provider = await service.upsertProvider(channel);
  const file = path.join(home, 'in.png');
  await writeFile(file, image);
  const { review, source } = await runwayInput(provider, [file]);
  const events: string[] = [];
  const request = { ...nodeData, prompt: 'never send', referenceImages: [file],
    upscaleReview: { ...review, order: runwayOrder(['one'], source, 2) },
    beforeDispatch: async () => { events.push('check'); } };
  const calls: RequestInit[] = [];
  let failure: 'submit' | 'poll' | 'download' | undefined;
  let status = 500;
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = String(input);
    const phase = url === output ? 'download' : url === runwayUrl + '/image_upscale' ? 'submit'
      : url === runwayUrl + '/tasks/task-1' ? 'poll' : 'unexpected';
    events.push(phase);
    calls.push(init);
    if (failure === phase) {
      if (!status) throw new Error('timeout ' + output);
      return new Response(output, { status });
    }
    if (phase === 'submit') return Response.json({ id: 'task-1' });
    if (phase === 'poll') return Response.json({ id: 'task-1', status: 'SUCCEEDED', output: [output] });
    if (phase === 'download') return new Response(new Uint8Array(result));
    throw new Error('Unexpected fetch');
  });
  return { home, configPath, service, file, request, events, calls, provider,
    fail: (phase?: typeof failure, code = 500) => { failure = phase; status = code; } };
}

test('Runway only sends one unchanged data URI and the selected scale, then reads the task without sharing credentials with the CDN', async t => {
  const { service, request, events, calls } = await fixture(t);
  const response = await service.generateImage(request);
  assert.deepEqual(events, ['check', 'submit', 'poll', 'download']);
  assert.deepEqual(calls.map(c => c.method ?? 'GET'), ['POST', 'GET', 'GET']);
  for (const call of calls.slice(0, 2)) {
    assert.equal(call.redirect, 'error');
    assert.equal(new Headers(call.headers).get('X-Runway-Version'), '2024-11-06');
    assert.ok(new Headers(call.headers).has('Authorization'));
  }
  assert.equal(calls[2].headers, undefined);
  assert.deepEqual(JSON.parse(String(calls[0].body)), {
    imageUri: 'data:image/png;base64,' + image.toString('base64'), model: 'magnific_precision_upscaler_v2', scaleFactor: 2,
  });
  assert.deepEqual(response.outputs, [{ buffer: result, mimeType: 'image/png' }]);
});

for (const phase of ['submit', 'poll', 'download'] as const) {
  for (const status of [404, 503, 307, 0]) {
    test('Runway ' + phase + ' failure ' + status + ' never resubmits, including after restart', async t => {
      const { service, request, events, fail, configPath } = await fixture(t);
      fail(phase, status);
      await assert.rejects(service.generateImage(request), error => { assert.doesNotMatch(String(error), /private/); return true; });
      fail();
      const restarted = new ProviderService(configPath);
      if (phase === 'submit') await assert.rejects(restarted.generateImage(request), /unconfirmed/);
      else await restarted.generateImage(request);
      assert.deepEqual(events.filter(e => e !== 'poll' && e !== 'download'), ['check', 'submit']);
      if (phase !== 'submit') assert.deepEqual(events.slice(-2), ['poll', 'download']);
    });
  }
}

test('Runway blocks changed bytes, invalid dimensions, unsupported scale, multiple inputs, stale provider and encoded overflow before dispatch', async t => {
  const { service, request, file, events, provider } = await fixture(t);
  for (const patch of [{ referenceImages: [] }, { referenceImages: [file, file] }, { referenceImages: [output] },
    { outscale: 3 }, { outscale: 4 }, { outscale: 16 }, { consistencyImagePaths: [file] }, { providerId: 'atlascloud' },
    { model: 'another' }, { upscaleReview: undefined }]) {
    await assert.rejects(service.generateImage({ ...request, ...patch }));
  }
  await writeFile(file, makeValidPng(61, 112, 210, 480, 320));
  await assert.rejects(service.generateImage(request), /Review/);
  await writeFile(file, makeValidPng());
  await assert.rejects(runwayInput(provider, [file]), /300/);
  await writeFile(file, Buffer.concat([image], 5 * 1024 * 1024 * 3 / 4));
  await assert.rejects(service.generateImage(request), /5 MiB/);
  await writeFile(file, image);
  await assert.rejects(service.upsertProvider({ ...channel, baseUrl: 'https://other.example/v1' }), /endpoint/);
  await service.upsertProvider({ ...channel, name: 'Other' });
  await assert.rejects(service.generateImage(request), /Review/);
  await service.upsertProvider({ ...channel, apiKey: '' });
  await assert.rejects(service.generateImage(request), /Runway/);
  assert.deepEqual(events, []);
});

test('Runway reserves one paid request across concurrent callers and releases a failed pre-dispatch check', async t => {
  const { service, request, events } = await fixture(t);
  await assert.rejects(service.generateImage({ ...request, beforeDispatch: async () => { throw new Error('stale'); } }), /stale/);
  const results = await Promise.allSettled([service.generateImage(request), service.generateImage(request)]);
  assert.ok(results.some(r => r.status === 'fulfilled'));
  assert.deepEqual(events.filter(e => e !== 'poll' && e !== 'download'), ['check', 'submit']);
});

async function studioFixture(t: TestContext) {
  const f = await fixture(t);
  const { home, configPath } = f;
  const studio = await createServer({ projectsDir: path.join(home, 'projects'), configPath,
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, writeRuntimeState: false });
  t.after(() => studio.close());
  const { store, app } = studio;
  const { project, canvas } = await store.createProject({ name: 'Studio' });
  const asset = await store.saveAssetBuffer(project.id, { filename: 'source.png', kind: 'image', buffer: image,
    source: 'uploaded', role: 'reference', mimeType: 'image/png' });
  const { node } = await store.addNode(project.id, canvas.id, { type: 'image',
    data: { ...nodeData, label: 'Magnific', inputAssets: [asset] } });
  const read = () => store.getCanvas(project.id, canvas.id);
  const post = (route: string, body: object) => app.request('/api/projects/' + project.id + '/canvases/' + canvas.id + '/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { ...f, studio, project, canvas, node, read, post, asset };
}

for (const all of [false, true]) {
  test('Runway review binds channel, dimensions and bytes before ' + (all ? 'workflow' : 'node') + ' execution', async t => {
    const { studio, read, post, node, events, project, asset } = await studioFixture(t);
    const scope = all ? { all } : { nodeIds: [node.id] };
    const expectedRevision = (await read()).revision;
    const route = all ? 'run?wait=1' : 'nodes/' + node.id + '/run?wait=1';
    const run = (signature?: string) => post(route, { ...(all ? scope : {}), expectedRevision,
      ...(signature ? { confirmation: { signature, selections: {} } } : {}) });
    const response = await post('run-review', { ...scope, expectedRevision });
    const review = await response.json() as RunReview;
    assert.equal(response.status, 200, JSON.stringify(review));
    const details = review.rows[0]?.upscale;
    assert.ok(details);
    assert.deepEqual([details.channel, details.host, details.scale, details.width, details.height],
      [channel.name, 'api.dev.runwayml.com', 2, 960, 640]);
    assert.doesNotMatch(JSON.stringify(review), /base64|offline/);
    assert.notEqual((await run()).status, 200);
    const original = await studio.store.resolveAssetAbsolutePath(project.id, asset.relativePath);
    await writeFile(original, makeValidPng(2, 3, 4, 480, 320));
    assert.notEqual((await run(review.signature)).status, 200);
    await writeFile(original, image);
    assert.deepEqual(events, []);
    const completed = await run(review.signature);
    assert.equal(completed.status, 200, await completed.text());
    assert.deepEqual(events, ['submit', 'poll', 'download']);
    assert.equal((await read()).nodes[0].data.outputAssets?.[0].width, 960);
  });
}

test('Runway is opt-in for Upscale and never a default for ordinary image generation', async () => {
  const { selectMediaModel } = await import('../shared/model-capabilities.ts');
  const { defaultModelChoices, modelDefaults } = await import('../web/src/platform/models.ts');
  const { resolveNodeModeSwitchPatch } = await import('../web/src/components/canvas/nodeModeSelection.ts');
  const providers = [{ ...channel, kind: 'runway' as const, hasApiKey: true }];
  const models = [runwayModel];
  assert.equal(modelDefaults(models, {}).image, undefined);
  assert.deepEqual(defaultModelChoices(models).image, []);
  assert.equal(selectMediaModel(models, providers, false, 'image', undefined, 'text-to-image'), undefined);
  const patch = resolveNodeModeSwitchPatch({ models, providers, modeId: 'upscale', accountStatus: null,
    nodeType: 'image', nodeData: { nodeType: 'image', status: 'idle', label: 'Image', mode: 'text-to-image' } });
  assert.equal(patch.model, runwayModel.id);
  assert.equal(patch.providerId, 'runway');
});

test('Runway cancellation during an accepted task can only resume with a status read', async t => {
  const { service, request, events } = await fixture(t);
  const controller = new AbortController();
  const original = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (String(url).includes('/tasks/') && !controller.signal.aborted) return Response.json({ id: 'task-1', status: 'RUNNING' });
    return original(url, init);
  });
  await assert.rejects(service.generateImage({ ...request, signal: controller.signal, onProgress: () => controller.abort() }),
    { name: 'AbortError' });
  await service.generateImage(request);
  assert.deepEqual(events, ['check', 'submit', 'poll', 'download']);
});
