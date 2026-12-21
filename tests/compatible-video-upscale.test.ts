import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compatibleCatalog, readCompatibleCatalog } from '../shared/compatible-capabilities.ts';
import { validUpscaleSpec } from '../shared/model-presets.ts';

const flux = 'black-forest-labs/flux-video-upscale';
const magnific = 'magnific_video_upscaler_creative';
const channel = { providerId: 'studio', baseUrl: 'https://studio.example/relay/v1/' };
const runway = 'runway-video-upscale';
const router = 'openrouter-video-upscale';
function entry(id: string, protocol?: string, extra = {}) {
  return compatibleCatalog(channel, readCompatibleCatalog([{ id, protocol, modality: 'video', ...extra }]))[0];
}

test('video upscale requires the dedicated protocol, supported model and a single permitted input', () => {
  const model = entry(magnific, runway);
  assert.deepEqual(model.supportedModes, ['upscale']);
  assert.equal(validUpscaleSpec(model, '4k'), true);
  assert.equal(validUpscaleSpec(model, '4k', 2), false);
  assert.equal(validUpscaleSpec(model, '1080p'), false);
  for (const disabled of [entry(magnific), entry(flux, runway), entry(magnific, router),
    entry(magnific, runway, { max_input_videos: 0 }), entry(magnific, runway, { enabled: false }),
    entry(magnific, runway, { supported_modes: ['text-to-video'] }), entry('interpolation', runway),
    entry(flux, router)]) assert.equal(disabled.available, false, JSON.stringify(disabled));
});

import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { createWorkflowProviderAdapter, ProviderService } from '../server/providers/store.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';
import { reviewRun, confirmRun } from '../server/workflows/run-review.ts';
import { videoOrderInputsChanged } from '../shared/video-order-inputs.ts';
import { validateCanvasNodeInputs } from '../shared/node-validation.ts';
import { videoUpscaleBase } from '../shared/video-upscale.ts';
import { externalVideo } from '../server/providers/upscale-media.ts';
import type { ModelDescriptor } from '../shared/types.ts';

const ffmpeg = (await resolveMediaBinaries()).ffmpeg!;
function clip(size = '64x36', seconds = 1) {
  return execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=' + size + ':r=10:d=' + seconds,
    '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-']);
}
const original = clip();
const source = 'https://media.example/file.mp4?signature=private';
const output = 'https://cdn.example/video?signature=private';

async function fixture(t: TestContext, remote: boolean, input = original) {
  const root = await mkdtemp(join(tmpdir(), 'otv-upscale-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const store = new ProjectStore(root);
  const service = new ProviderService(join(root, 'config.json'));
  const { project, canvas } = await store.createProject({ name: 'Upscale' });
  const protocol = remote ? router : runway;
  const model = remote ? flux : magnific;
  const { providerId } = channel;
  const base = remote ? 'https://studio.example/proxy/api/v1' : 'https://studio.example/proxy/v1';
  const custom: ModelDescriptor = { ...entry(model, protocol), available: true, supportedModes: ['upscale'],
    compatible: { source: 'manual', protocol, declared: { protocol } }, capabilities: undefined };
  await service.upsertProvider({ id: 'opendesign-account', enabled: false });
  await service.upsertProvider({ id: 'atlascloud', enabled: false });
  await service.upsertProvider({ id: providerId, name: 'Studio', kind: 'openai-compatible', enabled: true,
    baseUrl: base + '/', apiKey: 'fixture', customModels: [custom] });
  const asset = await store.saveAssetBuffer(project.id, { buffer: input, filename: 'source.mp4', kind: 'video', role: 'clip' });
  const { node } = await store.addNode(project.id, canvas.id, { type: 'video', data: {
    model, providerId, mode: 'upscale', prompt: 'never send this', durationSec: 5,
    ...(remote ? { outscale: 2, videoUpscaleUrl: source } : { resolution: '720p', inputAssets: [asset] }),
  } });
  const calls: string[] = [];
  const responses: Response[] = [];
  const catalog = { id: flux, input_modalities: [{ type: 'video' }], upscale_factor: { min: 1.5, max: 3 } };
  const payloads: unknown[] = [];
  const headers: [string, string | null, string | null, unknown][] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit) => {
    const url = String(input);
    if (url === base + '/models') return Response.json({ data: [] });
    if (url === base + '/videos/models') return Response.json({ data: [catalog] });
    const h = new Headers(init.headers);
    headers.push([url, h.get('authorization'), h.get('x-runway-version'), init.redirect]);
    calls.push(url);
    if (init.method === 'POST') payloads.push(JSON.parse(String(init.body)));
    if (url === source) return new Response(original);
    const result = responses.shift();
    assert.ok(result);
    return result;
  });
  const models = await service.listModels();
  const current = await store.getCanvas(project.id, canvas.id);
  const review = () => reviewRun(store, project.id, canvas.id, { nodeIds: [node.id] }, current.revision!, models, () => true, service);
  const checked = async () => {
    const result = await review();
    assert.doesNotMatch(JSON.stringify(result), /signature=private|fixture|base64/);
    return confirmRun(result, { signature: result.signature, selections: {} }, current, models, project).upscales;
  };
  const run = async (upscales?: Awaited<ReturnType<typeof checked>>) =>
    new WorkflowExecutor(store, createWorkflowProviderAdapter(service)).runNode(project.id, canvas.id, node.id, { upscales });
  const order = async () => (await store.getProject(project.id)).videoOrders![0];
  return { base, node, models, project, current, calls, headers, responses, payloads, checked, run, order, service, asset, store };
}

test('Runway reviews the local bytes, sends one video, and recovers a bad download without another paid request', async t => {
  const f = await fixture(t, false);
  const { base, node, project, store, responses, calls } = f;
  const issue = (inputAssets: typeof node.data.inputAssets) => validateCanvasNodeInputs(f.current,
    { ...node, data: { ...node.data, inputAssets } }, { models: f.models })?.code;
  assert.equal(issue([]), 'video_upscale_missing_video');
  assert.equal(issue([f.asset, f.asset]), 'video_upscale_single');
  assert.equal(issue([f.asset, { ...f.asset, kind: 'audio' }]), 'video_upscale_single');
  await assert.rejects(f.run(), /Review/);
  const reviews = await f.checked();
  const path = await store.resolveAssetAbsolutePath(project.id, f.asset.relativePath);
  await writeFile(path, clip('128x72'));
  await assert.rejects(f.run(reviews), /changed/);
  assert.deepEqual(calls, []);
  await writeFile(path, original);
  const id = 'task_1';
  const success = () => Response.json({ id, status: 'SUCCEEDED', output: [output] });
  responses.push(Response.json({ id }), success(), new Response('not a movie'));
  await assert.rejects(f.run(reviews));
  assert.deepEqual(calls, [base + '/video_upscale', base + '/tasks/' + id, output]);
  assert.deepEqual(f.payloads, [{ model: magnific, resolution: '720p', videoUri: 'data:video/mp4;base64,' + original.toString('base64') }]);
  assert.deepEqual(f.headers.map(row => row.slice(1)), [
    ['Bearer fixture', '2024-11-06', 'error'], ['Bearer fixture', '2024-11-06', 'error'], [null, null, 'error'],
  ]);
  const order = await f.order();
  assert.equal(order.compatible?.protocol, runway);
  assert.equal(order.take.durationSec, 1);
  assert.equal(order.status, 'succeeded');
  const resume = () => new ProviderService(f.service.configPath).recoverVideo(order, async () => {});
  responses.push(success(), new Response(original));
  await assert.rejects(resume(), /size or duration/);
  responses.push(success(), new Response(clip('1280x720', 2)));
  await assert.rejects(resume(), /size or duration/);
  responses.push(success(), new Response(clip('1280x720')));
  assert.ok(await resume());
  await f.service.upsertProvider({ id: channel.providerId, baseUrl: 'https://other.example/v1', apiKey: 'other' });
  await assert.rejects(resume());
  assert.equal(f.payloads.length, 1);
});

test('OpenRouter preserves the configured prefix, accepts a URL only, and keeps a mismatched regional receipt', async t => {
  const f = await fixture(t, true);
  const { base, node, calls, responses } = f;
  const issue = (videoUpscaleUrl: string, extra = {}) => validateCanvasNodeInputs(f.current,
    { ...node, data: { ...node.data, videoUpscaleUrl, ...extra } }, { models: f.models })?.code;
  for (const value of ['', 'file:///video.mp4', 'http://media.example/video', 'https://x@y.example/path']) assert.equal(issue(value), 'video_upscale_url');
  assert.equal(issue(source, { resolution: '720p' }), 'upscale_invalid_spec');
  for (const outscale of [1, 3.5, 0, null]) assert.equal(issue(source, { outscale }), 'upscale_invalid_spec');
  assert.equal(issue(source, { inputAssets: [f.asset] }), 'video_upscale_url');
  const id = 'gen-vid-123';
  const reviews = await f.checked();
  assert.deepEqual(calls, []);
  responses.push(Response.json({ id, polling_url: 'https://region.example/videos/' + id }, { status: 202 }));
  await assert.rejects(f.run(reviews));
  assert.deepEqual(calls, [source, base + '/videos']);
  assert.deepEqual(f.payloads, [{ model: flux, input_references: [{ type: 'video_url', video_url: { url: source } }], upscale_factor: 2 }]);
  assert.deepEqual(f.headers.map(row => row.slice(1)), [[null, null, 'error'], ['Bearer fixture', null, 'error']]);
  const order = await f.order();
  assert.equal(order.taskId, id);
  assert.equal(order.take.outscale, 2);
  assert.equal(order.take.durationSec, 1);
  assert.equal(order.take.resolution, undefined);
  assert.doesNotMatch(JSON.stringify(order), /signature=private/);
  assert.equal(videoOrderInputsChanged(order, f.project, f.current, node), false);
  assert.equal(videoOrderInputsChanged(order, f.project, f.current, { ...node, data: { ...node.data, outscale: 3 } }), true);
  const resume = () => f.service.recoverVideo(order, async () => {});
  responses.push(Response.json({ id, status: 'completed', unsigned_urls: ['https://other.example/stolen'] }));
  await assert.rejects(resume(), /content URL/);
  const task = base + '/videos/' + id;
  responses.push(Response.json({ id, status: 'completed', unsigned_urls: [task + '/content?index=0'] }), new Response(clip('128x72')));
  assert.ok(await resume());
  assert.deepEqual(calls.slice(2), [task, task, task + '/content']);
  assert.equal(f.payloads.length, 1);
});

test('Runway rejects more than 30 seconds before submission', async t => {
  const f = await fixture(t, false, clip('64x36', 31));
  await assert.rejects(f.run(await f.checked()), /30 seconds/);
  assert.deepEqual(f.calls, []);
});

test('upscale channels reject alternate URL components and untrusted external assets', async () => {
  for (const base of ['https://x:y@g.example', 'https://g.example/v1#', 'https://g.example/v1?x', 'http://g.example/v1']) {
    assert.equal(videoUpscaleBase(base, router), undefined);
  }
  for (const url of ['https://127.0.0.1/a', 'https://[::1]/a', 'https://localhost/a', 'file:///a', 'https://cdn.example:123/a']) {
    await assert.rejects(externalVideo(url, new AbortController().signal), /public HTTPS/);
  }
});
