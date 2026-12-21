import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compatibleCatalog, readCompatibleCatalog } from '../shared/compatible-capabilities.ts';
import { modelMatchesMediaMode } from '../shared/model-capabilities.ts';
import { explicitFrameIssue, resolveFirstLastFrameEntries, validateCanvasNodeInputs } from '../shared/node-validation.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { generateCompatibleVideo } from '../server/providers/compatible-video.ts';
import { createWorkflowProviderAdapter, ProviderService } from '../server/providers/store.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';
import { makeValidPng, VALID_MP4_BUFFER } from './fixtures/media.ts';

const model = 'veo3.1';
const channel = { providerId: 'custom-runway', baseUrl: 'https://api.dev.runwayml.com/v1/' };
const mode = 'first-last-frame';
const [descriptor] = compatibleCatalog(channel, readCompatibleCatalog([{ id: model }]));
const first = makeValidPng(10, 20, 30);
const last = makeValidPng(30, 20, 10);
const options = { ...channel, model, descriptor, apiKey: 'fixture', mode, prompt: 'Ocean',
  duration: 8, aspectRatio: '9:16', resolution: '720p', image: first, lastImage: last };

test('only the exact Runway host and dual-frame models get the positioned image contract', () => {
  for (const id of [model, 'veo3.1_fast']) {
    const [entry] = compatibleCatalog(channel, readCompatibleCatalog([{ id }]));
    assert.equal(entry.compatible?.protocol, 'runway-video');
    assert.deepEqual(entry.supportedModes, [mode]);
    assert.equal(modelMatchesMediaMode(entry, 'video', mode), true);
    assert.equal(modelMatchesMediaMode(entry, 'video', 'reference-to-video'), false);
  }
  for (const row of [
    { id: 'gen4_turbo', modality: 'video', capabilities: { first_last_frame: true } },
    { id: model, capabilities: { first_frame: false } },
    { id: model, capabilities: { first_last_frame: false } },
    { id: model, capabilities: { max_input_images: 1 } },
    { id: model, supported_modes: ['image-to-video'] },
    { id: model, protocol: 'openai-videos' },
    { id: model, enabled: false },
  ]) {
    const [entry] = compatibleCatalog(channel, readCompatibleCatalog([row]));
    assert.equal(entry.available, false);
    assert.equal(modelMatchesMediaMode(entry, 'video', mode), false);
  }
  for (const baseUrl of ['https://relay.example/v1', 'https://api.dev.runwayml.com.example/v1',
    'https://api.dev.runwayml.com/v2', 'http://api.dev.runwayml.com/v1']) {
    const [entry] = compatibleCatalog({ ...channel, baseUrl }, readCompatibleCatalog([
      { id: model, type: 'video', capabilities: { protocol: 'runway-video', first_last_frame: true } },
    ]));
    assert.equal(entry.available, false);
  }
});

test('semantic frame ports take precedence over asset roles and reference ports never count', () => {
  const entries = [
    { key: 'b', targetHandle: 'last_frame', role: 'first_frame' as const },
    { key: 'a', targetHandle: 'first_frame', role: 'reference' as const },
  ];
  assert.equal(explicitFrameIssue(entries), undefined);
  assert.deepEqual(resolveFirstLastFrameEntries(entries), { firstFrame: entries[1], lastFrame: entries[0] });
  assert.equal(explicitFrameIssue([{ ...entries[0], targetHandle: 'ref_image' }, entries[1]]), 'video_flf_missing_last_frame');
  assert.equal(explicitFrameIssue([{ role: 'first_frame' }, { role: 'first_frame' }]), 'video_flf_missing_last_frame');
});

test('manual video model runs reversed local frames in position order and rejects implicit pairs', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'runway-frames-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const service = new ProviderService(path.join(root, 'config.json'));
  const { providerId, baseUrl } = channel;
  await service.upsertProvider({ id: 'opendesign-account', enabled: false });
  await service.upsertProvider({ id: providerId, kind: 'openai-compatible', baseUrl, apiKey: options.apiKey,
    customModels: [{ id: model, name: model, displayName: model, modality: 'video', providerId,
      providerKind: 'openai-compatible', categories: ['FIRST-LAST-FRAME'], costTier: 'standard', supportedModes: [mode] }] });
  const calls: string[] = [];
  const output = 'https://cdn.example/movie.mp4';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/models')) return new Response(null, { status: 404 });
    calls.push(url);
    const headers = new Headers(init.headers);
    assert.equal(init.redirect, 'error');
    if (url === output) {
      assert.equal(headers.has('Authorization'), false);
      return new Response(VALID_MP4_BUFFER);
    }
    assert.equal(headers.get('Authorization'), 'Bearer ' + options.apiKey);
    assert.equal(headers.get('X-Runway-Version'), '2024-11-06');
    if (url === baseUrl + 'tasks/task-1') return Response.json({ id: 'task-1', status: 'SUCCEEDED', output: [output] });
    assert.equal(url, baseUrl + 'image_to_video');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(String(init.body)), {
      model, duration: 8, ratio: '720:1280', audio: false, promptText: 'Ocean',
      promptImage: [
        { position: 'first', uri: 'data:image/png;base64,' + first.toString('base64') },
        { position: 'last', uri: 'data:image/png;base64,' + last.toString('base64') },
      ],
    });
    return Response.json({ id: 'task-1' });
  });
  const store = new ProjectStore(root);
  const { project, canvas } = await store.createProject({ name: 'Frames' });
  const executor = new WorkflowExecutor(store, createWorkflowProviderAdapter(service));
  const start = await store.saveAssetBuffer(project.id, { buffer: first, filename: 'a.png', kind: 'image', role: 'first_frame' });
  const end = await store.saveAssetBuffer(project.id, { buffer: last, filename: 'b.png', kind: 'image', role: 'end_frame' });
  const refA = { ...start, role: 'reference' as const };
  const refB = { ...end, role: 'reference' as const };
  const data = { providerId, model, mode, prompt: 'Ocean', aspectRatio: '9:16' as const, durationSec: 8, resolution: '720p', generateAudio: true };
  for (const [inputAssets, code] of [
    [[start], 'video_flf_missing_last_frame'], [[end], 'video_flf_missing_first_frame'],
    [[refA, refB], 'video_flf_missing_frames'], [[start, refB], 'video_flf_missing_last_frame'],
    [[refA, end], 'video_flf_missing_first_frame'], [[start, end, refA], 'video_frame_reference_conflict'],
  ] as const) {
    const { node } = await store.addNode(project.id, canvas.id, { type: 'video', data: { ...data, inputAssets: [...inputAssets] } });
    assert.equal(validateCanvasNodeInputs(canvas, node, { models: [descriptor] })?.code, code);
    await assert.rejects(executor.runNode(project.id, canvas.id, node.id, { requiredProviderId: providerId }), { code });
  }
  assert.deepEqual(calls, []);
  const { node } = await store.addNode(project.id, canvas.id, { type: 'video', data: { ...data, inputAssets: [end, start] } });
  await executor.runNode(project.id, canvas.id, node.id, { requiredProviderId: providerId });
  assert.deepEqual(calls, [baseUrl + 'image_to_video', baseUrl + 'tasks/task-1', output]);
  const saved = (await store.getCanvas(project.id, canvas.id)).nodes.find(n => n.id === node.id)!;
  assert.equal(saved.data.status, 'completed');
  assert.equal(saved.data.outputAssets?.[0].kind, 'video');
});

test('unsupported specs, extra images and first-frame-only APIs never dispatch', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  let dispatched = 0;
  const relay = { ...channel, baseUrl: 'https://gateway.example/v1' };
  const [generic] = compatibleCatalog(relay, readCompatibleCatalog([{ id: model, type: 'video',
    capabilities: { first_frame: true, first_last_frame: true, max_reference_images: 3 } }]));
  assert.equal(modelMatchesMediaMode(generic, 'video', mode), false);
  for (const invalid of [
    { ...relay, descriptor: generic }, { descriptor: { ...descriptor, supportsFirstLastFrame: false } },
    { descriptor: { ...descriptor, providerId: 'other' } }, { frameIssue: 'video_flf_missing_frames' as const }, { mode: 'image-to-video' }, { image: undefined }, { lastImage: undefined },
    { image: undefined, lastImage: undefined, referenceImages: [first, last] }, { referenceImages: [makeValidPng(1, 2, 3)] },
    { duration: 5 }, { resolution: '2K' }, { aspectRatio: '1:1' }, { video: first }, { apiKey: '' },
    { lastImage: 'http://example.org/image' }, { lastImage: Buffer.concat([last, Buffer.alloc(4 * 1024 * 1024)]) },
  ]) {
    await assert.rejects(generateCompatibleVideo({ ...options, ...invalid, beforeDispatch: async () => { dispatched++; } }, new Map()));
  }
  assert.equal(dispatched, 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test('uncertain POST and poll failures never replay a paid submission', async t => {
  let posts = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      if (++posts === 1) throw new DOMException('Timeout', 'TimeoutError');
      return Response.json({ id: 'job' });
    }
    return Response.json({ id: 'job', status: 'UNKNOWN' });
  });
  const tasks = new Map();
  const run = (idempotencyKey: string) => generateCompatibleVideo({ ...options, idempotencyKey }, tasks);
  await assert.rejects(run('first'), /Timeout/);
  await assert.rejects(run('first'), /outcome unknown/);
  await assert.rejects(run('second'), /Unknown Runway/);
  await assert.rejects(run('second'), /Unknown Runway/);
  assert.equal(posts, 2);
});
