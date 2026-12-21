import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { compatibleCatalog, readCompatibleCatalog } from '../shared/compatible-capabilities.ts';
import { syncDestination, syncEndpoint } from '../shared/sync-lipsync.ts';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { videoChannelHash } from '../server/providers/video-submission.ts';
import { generateSyncVideo, lookupSyncVideo } from '../server/providers/lipsync.ts';
import { configureCompatibleProxy, listCompatibleModels, testCompatibleConnection } from '../server/providers/compatible.ts';
import { createWorkflowProviderAdapter, ProviderService } from '../server/providers/store.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';
import { lipsyncModel } from '../web/src/components/canvas/nodeModeSelection.ts';
import { makeValidWav } from './fixtures/media.ts';

const providerId = 'studio';
const model = 'sync-3';
const protocol = 'sync-lipsync';
const baseUrl = 'https://studio.invalid/team/v2/';
const apiKey = 'fixture';
const manual = { id: model, providerId, providerKind: 'openai-compatible', modality: 'video', name: model,
  displayName: model, categories: [], costTier: 'standard', compatible: { source: 'manual', protocol, declared: { protocol } } } as const;
const channel = { providerId, baseUrl, customModels: [{ ...manual, categories: [] }] };
const [descriptor] = compatibleCatalog(channel, new Map());
const { ffmpeg } = await resolveMediaBinaries();
assert.ok(ffmpeg);
const video = execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=128x128:d=2',
  '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
const output = execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=128x128:d=1',
  '-f', 'lavfi', '-i', 'sine=d=1', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
const audio = makeValidWav(1);
const outputUrl = 'https://8.8.8.8/result?signature=private';

test('Sync requires an explicit gateway declaration, exact endpoint and compatible limits', () => {
  assert.deepEqual(descriptor.supportedModes, ['lipsync']);
  assert.equal(syncEndpoint('https://studio.invalid/team'), baseUrl.slice(0, -1));
  for (const url of ['https://user@studio.invalid', 'https://studio.invalid/?', 'http://studio.invalid',
    'https://studio.invalid/v1', 'https://studio.invalid/#', 'https://api.sync.so/proxy']) assert.equal(syncEndpoint(url), undefined);
  const rows = (props: object) => readCompatibleCatalog([{ id: model, modality: 'video', ...props }]);
  const [plain] = compatibleCatalog({ providerId, baseUrl }, rows({ supported_modes: ['lipsync'], capabilities: { audio_output: true } }));
  assert.equal(plain.available, false);
  assert.deepEqual(compatibleCatalog({ providerId, baseUrl }, rows({ protocol }))[0].supportedModes, ['lipsync']);
  for (const claim of [{ enabled: false }, { protocol: 'openai-videos' }, { modality: 'audio' },
    { supported_modes: ['text-to-video'] }, { capabilities: { max_input_videos: 0 } }, { capabilities: { max_input_audios: 0 } }]) {
    assert.equal(compatibleCatalog(channel, rows(claim))[0].available, false);
  }
  const other = { ...descriptor, id: 'second' };
  const provider = { id: providerId, kind: 'openai-compatible', name: 'Studio', enabled: true, hasApiKey: true, baseUrl } as const;
  const data = { label: 'Clip', takeHistory: [{ id: 'take', createdAt: '', modelId: other.id, mode: 'lipsync', providerId, prompt: '' }] };
  assert.equal(lipsyncModel(provider, data, [descriptor, other]), other);
  assert.equal(lipsyncModel(provider, data, [descriptor, { ...other, available: false }]), descriptor);
  assert.equal(lipsyncModel({ ...provider, id: 'another' }, data, [descriptor]), undefined);
});

test('direct discovery and connection probe use only the Sync model list and its dedicated header', async t => {
  const opts = { providerId, baseUrl: 'https://api.sync.so', apiKey };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('x-api-key'), apiKey);
    assert.equal(new Headers(init.headers).has('authorization'), false);
    return Response.json([{ name: model }, { name: 'react-1' }]);
  });
  assert.equal((await testCompatibleConnection(opts)).ok, true);
  const models = await listCompatibleModels(opts);
  assert.deepEqual(models.filter(m => m.available !== false).map(m => m.id), [model]);
  assert.equal(models[0].compatible?.protocol, protocol);
  assert.deepEqual(calls, ['https://api.sync.so/v2/models', 'https://api.sync.so/v2/models']);
  assert.equal((await listCompatibleModels({ ...channel, ...opts, apiKey: undefined }))[0].available, false);
  assert.equal(calls.length, 2);
});

async function setup(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'sync-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const service = new ProviderService(path.join(dir, 'config.json'));
  await service.upsertProvider({ id: 'opendesign-account', enabled: false });
  const provider = await service.upsertProvider({ id: providerId, baseUrl, apiKey, customModels: channel.customModels });
  const syncBinding = syncDestination(provider, descriptor)!.binding;
  const file = path.join(dir, 'clip.mp4');
  const voice = path.join(dir, 'voice.wav');
  await writeFile(file, video);
  await writeFile(voice, audio);
  const calls: string[] = [];
  const state = { status: 'COMPLETED', outputUrl, id: 'job_1', http: 200, dispatches: 0, downloads: 0, output };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/models')) return Response.json({ data: [] });
    calls.push(init.method + ' ' + url);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('x-api-key'), apiKey);
    assert.equal(headers.has('authorization'), false);
    assert.equal(init.redirect, 'error');
    if (init.method === 'POST') {
      const body = init.body as FormData;
      assert.deepEqual([...body.keys()], ['model', 'options', 'video', 'audio']);
      assert.equal(body.get('model'), model);
      assert.deepEqual(JSON.parse(String(body.get('options'))), { sync_mode: 'trim' });
      assert.equal((body.get('audio') as File).size, audio.length);
      assert.equal((body.get('video') as File).name, 'video.mp4');
      assert.match(headers.get('Idempotency-Key')!, /^[0-9a-f]{64}$/);
      return Response.json({ id: state.id, status: 'PENDING' }, { status: state.http });
    }
    return Response.json({ id: 'job_1', status: state.status, outputUrl: state.outputUrl });
  });
  t.mock.method(https, 'get', (url: URL, options: https.RequestOptions, send: (response: unknown) => void) => {
    state.downloads++;
    assert.equal(url.href, outputUrl);
    assert.equal(options.headers, undefined);
    assert.equal(options.auth, undefined);
    send(Object.assign(Readable.from([state.output]), { statusCode: 200, headers: {} }));
    return new Readable();
  });
  const req = { model, providerId, mode: 'lipsync', syncBinding, prompt: '', video: file, audio: voice, idempotencyKey: 'one',
    beforeDispatch: async () => { state.dispatches++; } };
  return { dir, service, state, calls, req };
}

test('workflow persists one confirmed order with actual shorter duration and both input roles', async t => {
  const { dir, service, state, calls, req } = await setup(t);
  const store = new ProjectStore(dir);
  const { project, canvas } = await store.createProject({ name: 'Clip' });
  const inputAssets = [
    await store.saveAssetBuffer(project.id, { buffer: video, kind: 'video', filename: 'clip.mp4' }),
    await store.saveAssetBuffer(project.id, { buffer: audio, kind: 'audio', filename: 'voice.wav' }),
  ];
  const { node } = await store.addNode(project.id, canvas.id, { type: 'video', data: { model, providerId, mode: 'lipsync', inputAssets } });
  const executor = new WorkflowExecutor(store, createWorkflowProviderAdapter(service));
  await assert.rejects(executor.runNode(project.id, canvas.id, node.id), /Confirm/);
  assert.equal(calls.length, 0);
  await executor.runNode(project.id, canvas.id, node.id, {
    expectedVideoSpecs: { [node.id]: { durationSec: 5, resolution: '720p', syncBinding: req.syncBinding } },
  });
  assert.deepEqual(calls, ['POST ' + baseUrl + 'generate', 'GET ' + baseUrl + 'generate/job_1']);
  const order = (await store.getProject(project.id)).videoOrders!.at(-1)!;
  assert.deepEqual(order.compatible, { protocol, providerId });
  assert.equal(order.take.durationSec, 1);
  assert.equal(order.status, 'saved');
  assert.match(order.inputKey!, /audio/);
  assert.match(order.inputKey!, /video/);
  assert.equal(state.downloads, 1);
  for (const status of ['PENDING', 'PROCESSING']) {
    state.status = status;
    assert.equal(await service.recoverVideo({ ...order, status: 'pending' }, async () => {}), undefined);
  }
  assert.equal(calls.filter(c => c.startsWith('POST')).length, 1);
  await service.upsertProvider({ id: providerId, baseUrl: 'https://new.invalid/v2', apiKey: 'other' });
  await assert.rejects(service.recoverVideo(order, async () => {}));
  assert.equal(calls.length, 4);
});

test('no dispatch for invalid input, stale confirmation, missing consent or cancellation', async t => {
  const { service, state, calls, req } = await setup(t);
  for (const patch of [{ syncBinding: undefined }, { syncBinding: 'stale' }, { audio: undefined }, { video: undefined },
    { video: 'https://studio.invalid/video' }, { audio: req.video }, { video: req.audio }, { signal: AbortSignal.abort() }]) {
    await assert.rejects(service.generateVideo({ ...req, ...patch }));
  }
  assert.equal(state.dispatches, 0);
  assert.equal(calls.length, 0);
});

test('accepted orders only poll after failed downloads or invalid output and NO_OP never returns the original', async t => {
  const { service, state, calls, req } = await setup(t);
  state.outputUrl = 'https://127.0.0.1/clip';
  await assert.rejects(service.generateVideo(req), /output unavailable/);
  assert.equal(state.downloads, 0);
  state.outputUrl = outputUrl;
  state.output = video;
  await assert.rejects(service.generateVideo(req), /output unavailable/);
  state.status = 'NO_OP';
  await assert.rejects(service.generateVideo(req), /NO_OP/);
  assert.equal(state.downloads, 1);
  assert.equal(state.dispatches, 1);
  assert.equal(calls.filter(c => c.startsWith('POST')).length, 1);
});

test('a service change during local validation invalidates the confirmation before POST', async t => {
  const { service, state, calls, req } = await setup(t);
  const providers = await service.listProviders();
  t.mock.method(service, 'listProviders', async () => providers.map(p => ({ ...p, updatedAt: 'changed' })));
  await assert.rejects(service.generateVideo(req), /Confirm/);
  assert.equal(state.dispatches, 0);
  assert.equal(calls.length, 0);
});

test('ambiguous submission or malformed ID never replays the paid POST', async t => {
  const { service, state, calls, req } = await setup(t);
  for (const http of [404, 503, 200]) {
    state.http = http;
    state.id = '../other';
    const run = () => service.generateVideo({ ...req, idempotencyKey: 'retry-' + http });
    await assert.rejects(run(), /not confirmed/);
    await assert.rejects(run(), /outcome unknown/);
  }
  assert.equal(calls.length, 3);
  assert.equal(state.dispatches, 3);
});

for (const prefix of ['/team/v1', '/team']) test('manual Sync model preserves gateway discovery at ' + prefix, async t => {
  const baseUrl = 'https://gateway.invalid' + prefix;
  const opts = { ...channel, baseUrl, apiKey, forceRefresh: true };
  const requests: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    requests.push([url, init.method, headers.get('authorization'), headers.get('x-api-key'), init.redirect]);
    return Response.json({ data: [{ id: 'chat-a', modality: 'text' }] });
  });
  const probe = await testCompatibleConnection(opts);
  const models = await listCompatibleModels(opts);
  const expected = [baseUrl + '/models', 'GET', 'Bearer ' + apiKey, null, 'error'];
  assert.deepEqual(requests, [expected, expected]);
  assert.ok(probe.ok);
  assert.ok(models.some(m => m.id === 'chat-a' && m.available !== false));
});

test('a manual Sync entry cannot suppress an unauthenticated gateway text catalog', async t => {
  const calls: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    calls.push([url, headers.has('authorization'), headers.has('x-api-key')]);
    return Response.json({ data: [{ id: 'free-chat', modality: 'text' }] });
  });
  const models = await listCompatibleModels({ ...channel, apiKey: undefined });
  assert.equal(models.find(m => m.id === model)?.available, false);
  assert.ok(models.some(m => m.id === 'free-chat' && m.available !== false));
  assert.deepEqual(calls, [[baseUrl + 'models', false, false]]);
});

test('a gateway returning a Sync array cannot enable undeclared video senders', async t => {
  const calls: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    calls.push([url, headers.get('authorization'), headers.has('x-api-key')]);
    return Response.json([{ name: 'undeclared' }, { name: model }]);
  });
  const models = await listCompatibleModels({ ...channel, apiKey, forceRefresh: true });
  assert.equal(models.some(m => m.compatible?.protocol === 'openai-videos'), false);
  assert.deepEqual(calls, [[baseUrl + 'models', 'Bearer ' + apiKey, false]]);
  assert.equal(models.find(m => m.id === model)?.compatible?.protocol, protocol);
});

for (const status of ['FAILED', 'REJECTED', 'NO_OP']) test('recovery records a node error for Sync ' + status, async t => {
  const { dir, service, state, calls } = await setup(t);
  state.status = status;
  const store = new ProjectStore(dir);
  const { project, canvas } = await store.createProject({ name: 'Recovery' });
  const { node } = await store.addNode(project.id, canvas.id, { type: 'video', data: { model, providerId, mode: 'lipsync' } });
  await store.addProjectCost(project.id, 0, {
    id: 'order', taskId: state.id, canvasId: canvas.id, nodeId: node.id, compatible: { providerId, protocol },
    accountHash: videoChannelHash(providerId, protocol, baseUrl, apiKey), status: 'pending',
    take: { id: 'take', createdAt: '', modelId: model, mode: 'lipsync', providerId, prompt: '' },
  });
  const executor = new WorkflowExecutor(store, createWorkflowProviderAdapter(service));
  const result = await executor.recoverVideoOrder(project.id, 'order');
  assert.equal(result.status, 'failed');
  assert.equal((await store.getProject(project.id)).videoOrders?.[0].status, 'failed');
  const data = (await store.getCanvas(project.id, canvas.id)).nodes.find(n => n.id === node.id)!.data;
  assert.equal(data.status, 'error');
  assert.match(data.errorMessage!, status === 'NO_OP' ? /NO_OP/ : /failed|rejected/i);
  assert.deepEqual(calls, ['GET ' + baseUrl + 'generate/job_1']);
  assert.equal(state.downloads, 0);
});

test('Sync downloads use the configured proxy with no credentials and block private targets', async t => {
  configureCompatibleProxy({ NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: 'http://proxy.invalid' });
  t.after(() => configureCompatibleProxy({}));
  const publicUrl = 'https://cdn.invalid/result?signature=private';
  let target = publicUrl;
  let downloads = 0;
  t.mock.method(https, 'get', () => assert.fail('bypassed proxy'));
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit & { dispatcher?: unknown }) => {
    if (url === baseUrl + 'generate/job') return Response.json({ id: 'job', status: 'COMPLETED', outputUrl: target });
    downloads++;
    assert.equal(String(url), publicUrl);
    assert.ok(init.dispatcher);
    assert.equal(init.redirect, 'error');
    assert.deepEqual([...new Headers(init.headers).keys()], []);
    return new Response(new Uint8Array(output));
  });
  const run = () => lookupSyncVideo({ baseUrl, apiKey, model, signal: new AbortController().signal,
    once: true, update: async () => {} }, 'job', ffmpeg!, 1);
  assert.deepEqual(await run(), output);
  for (target of ['http://8.8.8.8/clip', 'https://localhost/', 'https://10.0.0.1/', 'https://[::1]/',
    'https://[fc00::1]/', 'https://user@8.8.8.8/', 'https://127.1/']) await assert.rejects(run(), /output unavailable/);
  assert.equal(downloads, 1);
  configureCompatibleProxy({ NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: 'http://proxy.invalid', NO_PROXY: '8.8.8.8:443' });
  target = outputUrl;
  let direct = 0;
  t.mock.method(https, 'get', (_url: URL, options: https.RequestOptions, send: (response: unknown) => void) => {
    direct++;
    assert.equal(options.agent, false);
    assert.equal(options.headers, undefined);
    send(Object.assign(Readable.from([output]), { statusCode: 200, headers: {} }));
    return new Readable();
  });
  assert.deepEqual(await run(), output);
  assert.equal(direct, 1);
  assert.equal(downloads, 1);
});

test('Sync validates extensions before file access and hides missing input paths', async t => {
  const { req, dir, calls } = await setup(t);
  for (const ext of ['.txt', '.mp4']) {
    await assert.rejects(generateSyncVideo({ ...req, baseUrl, descriptor, apiKey, video: path.join(dir, 'private' + ext) },
      new Map()), (error: Error) => {
      assert.doesNotMatch(error.message, /private|ENOENT/);
      assert.ok(!error.message.includes(dir));
      if (ext === '.txt') assert.match(error.message, /MP4/);
      return true;
    });
  }
  assert.equal(calls.length, 0);
});

test('Sync reports definite HTTP rejections without exposing response bodies', async t => {
  const { service, state, req } = await setup(t);
  let rejected = 0;
  for (const http of [400, 401, 402, 403, 413, 415, 422, 429]) {
    state.http = http;
    state.id = 'private-response';
    await assert.rejects(service.generateVideo({ ...req, onDispatchRejected: () => rejected++ }), (error: Error) => {
      assert.match(error.message, new RegExp('HTTP ' + http));
      assert.doesNotMatch(error.message, /private-response|not confirmed/);
      return true;
    });
  }
  assert.equal(rejected, 8);
});

for (const ext of ['mp3', 'm4a']) test('Sync accepts attached cover art in ' + ext, async t => {
  const { dir, req } = await setup(t);
  const file = path.join(dir, 'voice.' + ext);
  execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', '-f', 'lavfi', '-i', 'color=s=32x32:d=0.04',
    '-map', '0:a', '-map', '1:v', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic', file]);
  let sent = false;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    sent = init.method === 'POST';
    return Response.json({ id: 'job', status: 'COMPLETED', outputUrl });
  });
  await generateSyncVideo({ ...req, baseUrl, descriptor, apiKey, audio: file }, new Map());
  assert.equal(sent, true);
});

test('transport errors do not expose details or release the submission for retry', async t => {
  const { req } = await setup(t);
  let posts = 0;
  let rejected = 0;
  const tasks = new Map();
  t.mock.method(globalThis, 'fetch', async () => {
    posts++;
    throw new DOMException('private transport details', posts === 1 ? 'TimeoutError' : 'NetworkError');
  });
  for (const idempotencyKey of ['timeout', 'network']) {
    const send = () => generateSyncVideo({ ...req, baseUrl, apiKey, descriptor, idempotencyKey,
      onDispatchRejected: () => rejected++ }, tasks);
    await assert.rejects(send(), (error: Error) => {
      assert.match(error.message, /not confirmed/);
      assert.doesNotMatch(error.message, /private/);
      return true;
    });
    await assert.rejects(send(), /outcome unknown/);
  }
  assert.equal(rejected, 0);
  assert.equal(posts, 2);
});

for (const mode of ['lipsync', undefined]) test('a confirmed legacy node without a provider executes with mode ' + mode, async t => {
  const { dir, service, req, calls } = await setup(t);
  const store = new ProjectStore(dir);
  const { project, canvas } = await store.createProject({ name: 'Imported' });
  const other = await service.upsertProvider({ id: 'second', baseUrl: 'https://other.invalid', apiKey,
    customModels: [{ ...channel.customModels[0], providerId: 'second' }] });
  const otherBinding = syncDestination(other, { ...descriptor, providerId: other.id })!.binding;
  const inputAssets = [
    await store.saveAssetBuffer(project.id, { buffer: video, kind: 'video', filename: 'clip.mp4' }),
    await store.saveAssetBuffer(project.id, { buffer: audio, kind: 'audio', filename: 'voice.wav' }),
  ];
  const { node } = await store.addNode(project.id, canvas.id, { type: 'video', data: { model, mode, inputAssets } });
  const executor = new WorkflowExecutor(store, createWorkflowProviderAdapter(service));
  const run = (syncBinding: string) => executor.runNode(project.id, canvas.id, node.id, {
    expectedVideoSpecs: { [node.id]: { durationSec: 5, resolution: '720p', syncBinding } },
  });
  await assert.rejects(run('stale'), /Confirm the current Sync destination/);
  await assert.rejects(run(otherBinding.replace('other.invalid', 'changed.invalid')), /Confirm the current Sync destination/);
  assert.equal(calls.length, 0);
  const selected = mode ? baseUrl : 'https://other.invalid/v2/';
  await run(mode ? req.syncBinding : otherBinding);
  assert.deepEqual(calls, ['POST ' + selected + 'generate', 'GET ' + selected + 'generate/job_1']);
  const order = (await store.getProject(project.id)).videoOrders!.at(-1)!;
  assert.equal(order.status, 'saved');
  assert.equal(order.take.providerId, mode ? providerId : other.id);
});

test('a Sync download deadline offers recovery while an external cancellation keeps its reason', async t => {
  const { state } = await setup(t);
  const timeout = AbortSignal.timeout;
  const parent = new AbortController();
  const initial = { status: 'COMPLETED', outputUrl, id: state.id };
  const run = () => lookupSyncVideo({ baseUrl, model, apiKey, signal: parent.signal, once: true,
    update: async () => {} }, state.id, ffmpeg!, 1, initial);
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    if (ms !== 120_000) return timeout(ms);
    return AbortSignal.abort(new DOMException('internal timer', 'TimeoutError'));
  });
  await assert.rejects(run(), { message: 'Sync output unavailable or invalid. Check the existing task again.' });
  const cancelled = new Error('cancelled by user');
  parent.abort(cancelled);
  await assert.rejects(run(), reason => reason === cancelled);
});

test('first delivery and recovery retain a decodable Sync result with duration drift', async t => {
  const { service, req, state, calls } = await setup(t);
  const warnings = t.mock.method(console, 'warn', () => {});
  state.output = execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=64x64:d=2',
    '-f', 'lavfi', '-i', 'sine=d=2', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
  const result = await service.generateVideo(req);
  assert.deepEqual(result.outputs[0].buffer, state.output);
  const recovered = await service.recoverVideo({
    id: 'order', taskId: state.id, canvasId: 'canvas', nodeId: 'node', compatible: { providerId, protocol },
    accountHash: videoChannelHash(providerId, protocol, baseUrl, apiKey), status: 'succeeded',
    take: { id: 'take', createdAt: '', modelId: model, mode: 'lipsync', providerId, durationSec: 1, prompt: '' },
  }, async () => {});
  assert.deepEqual(recovered, state.output);
  assert.equal(calls.filter(call => call.startsWith('POST')).length, 1);
  assert.equal(state.downloads, 2);
  assert.ok(warnings.mock.callCount() >= 1);
  assert.doesNotMatch(JSON.stringify(warnings.mock.calls.map(c => c.arguments)), /signature|studio.invalid|private/);
});

test('a long completed Sync result is not rejected by the input duration cap', async t => {
  const { state, req, service } = await setup(t);
  // A single sparse video frame models the final timestamp without a large fixture.
  state.output = execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=32x32:r=1/3601:d=0.1',
    '-f', 'lavfi', '-i', 'sine=d=1', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
  assert.deepEqual((await service.generateVideo(req)).outputs[0].buffer, state.output);
});

test('small Sync timing offsets are accepted without warnings', async t => {
  const { state, req, service } = await setup(t);
  const warnings = t.mock.method(console, 'warn', () => {});
  state.output = execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=64x64:d=1.32',
    '-f', 'lavfi', '-i', 'sine=d=1.32', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
  assert.deepEqual((await service.generateVideo(req)).outputs[0].buffer, state.output);
  assert.equal(warnings.mock.callCount(), 0);
});
