import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createServer } from '../server/index.ts';
import { ffmpegMedia } from '../server/media/ffmpeg.ts';
import { exportProjectZip, importProjectZip } from '../server/projects/archive.ts';
import { ProjectStore } from '../server/projects/store.ts';
import {
  clearOpenDesignCaches,
  generateOpenDesignImage,
  generateOpenDesignVideo,
  normalizeOpenDesignRow,
} from '../server/providers/opendesign.ts';
import { createWorkflowProviderAdapter, ModelUnavailableError, ProviderService } from '../server/providers/store.ts';
import {
  NodeValidationError,
  WorkflowExecutor,
  type ProviderGatewayLike,
} from '../server/workflows/executor.ts';
import { buildAssetUrl } from '../shared/asset-urls.ts';
import {
  getAllowedDurations,
  getAllowedResolutions,
  matchOpenDesignModel,
  reconcileNodeParamsForModel,
} from '../shared/model-capabilities.ts';
import type { CanvasNode } from '../shared/types.ts';

function makeMockProviders(overrides: Partial<ProviderGatewayLike> = {}): ProviderGatewayLike {
  return {
    generateText: async ({ prompt }) => ({
      text: `generated: ${prompt}`,
      model: 'mock/text',
      costUsd: 0.001,
    }),
    generateImage: async () => ({
      outputs: [{ buffer: Buffer.from('fake-png'), mimeType: 'image/png', filename: 'img.png' }],
      model: 'mock/image',
      costUsd: 0.01,
    }),
    generateVideo: async () => ({
      outputs: [{ buffer: Buffer.from('fake-mp4'), mimeType: 'video/mp4', filename: 'vid.mp4' }],
      model: 'mock/video',
      costUsd: 0.05,
    }),
    generateAudio: async () => ({
      outputs: [{ buffer: Buffer.from('fake-mp3'), mimeType: 'audio/mpeg', filename: 'aud.mp3' }],
      model: 'mock/audio',
      costUsd: 0.002,
    }),
    ...overrides,
  };
}

describe('Plane QA Regression Suite (#7055, #7056, #7062, #7069, #7073)', () => {
  it('#7055: aligns voiceover tracks to their mapped shot clips when first, middle, or multiple shots have no dialogue', async () => {
    const clips = [
      { path: '/tmp/clip1.mp4', durationSec: 2 },
      { path: '/tmp/clip2.mp4', durationSec: 2 },
      { path: '/tmp/clip3.mp4', durationSec: 2 },
    ];

    // Middle shot silent: Shot 1 -> 0s, Shot 3 -> 4s
    const midSilent = await ffmpegMedia.alignSequentialAudioTracks(clips, [
      { path: '/tmp/a1.wav', role: 'voiceover', clipIndex: 0 },
      { path: '/tmp/a3.wav', role: 'voiceover', clipIndex: 2 },
    ]);
    assert.equal(midSilent[0].startSec, 0);
    assert.equal(midSilent[1].startSec, 4);

    // First shot silent: Shot 2 -> 2s, Shot 3 -> 4s (with short duration fallback 3s -> check exact clip slot when audio shorter)
    const firstSilent = await ffmpegMedia.alignSequentialAudioTracks(
      [
        { path: '/tmp/clip1.mp4', durationSec: 2 },
        { path: '/tmp/clip2.mp4', durationSec: 4 },
        { path: '/tmp/clip3.mp4', durationSec: 2 },
      ],
      [
        { path: '/tmp/a2.wav', role: 'voiceover', clipIndex: 1 },
        { path: '/tmp/a3.wav', role: 'voiceover', clipIndex: 2 },
      ],
    );
    assert.equal(firstSilent[0].startSec, 2);
    assert.equal(firstSilent[1].startSec, 6);

    // Two consecutive silent shots: Shot 3 -> 4s
    const twoSilent = await ffmpegMedia.alignSequentialAudioTracks(clips, [
      { path: '/tmp/a3.wav', role: 'voiceover', clipIndex: 2 },
    ]);
    assert.equal(twoSilent[0].startSec, 4);

    // Explicit startSec and standalone voiceover remain preserved
    const explicitAndStandalone = await ffmpegMedia.alignSequentialAudioTracks(clips, [
      { path: '/tmp/explicit.wav', role: 'voiceover', startSec: 1.25 },
      { path: '/tmp/standalone.wav', role: 'voiceover' },
    ]);
    assert.equal(explicitAndStandalone[0].startSec, 1.25);
    assert.equal(explicitAndStandalone[1].startSec, 0);

    // Replacing clip 2 with a 3.5s video dynamically shifts Shot 3 audio to 5.5s
    const replacedMid = await ffmpegMedia.alignSequentialAudioTracks(
      [
        { path: '/tmp/clip1.mp4', durationSec: 2 },
        { path: '/tmp/clip2-v2.mp4', durationSec: 3.5 },
        { path: '/tmp/clip3.mp4', durationSec: 2 },
      ],
      [
        { path: '/tmp/a1.wav', role: 'voiceover', clipIndex: 0 },
        { path: '/tmp/a3.wav', role: 'voiceover', clipIndex: 2 },
      ],
    );
    assert.equal(replacedMid[0].startSec, 0);
    assert.equal(replacedMid[1].startSec, 5.5);
  });

  it('#7055: WorkflowExecutor maps Director shot audioNodeId -> videoNodeId clip start times when middle shot has no dialogue', async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-7055-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const store = new ProjectStore(root);
    const { project, canvas } = await store.createProject({ name: 'TV-17 Silent Middle' });

    const v1 = await store.saveAssetBuffer(project.id, { filename: 'v1.mp4', buffer: Buffer.from('v1'), kind: 'video', category: 'video' });
    const v2 = await store.saveAssetBuffer(project.id, { filename: 'v2.mp4', buffer: Buffer.from('v2'), kind: 'video', category: 'video' });
    const v3 = await store.saveAssetBuffer(project.id, { filename: 'v3.mp4', buffer: Buffer.from('v3'), kind: 'video', category: 'video' });
    const a1 = await store.saveAssetBuffer(project.id, { filename: 'a1.mp3', buffer: Buffer.from('a1'), kind: 'audio', category: 'audio' });
    const a3 = await store.saveAssetBuffer(project.id, { filename: 'a3.mp3', buffer: Buffer.from('a3'), kind: 'audio', category: 'audio' });

    const nodes: CanvasNode[] = [
      {
        id: 'dir-1',
        type: 'director',
        position: { x: 0, y: 0 },
        data: {
          label: 'Director',
          nodeType: 'director',
          status: 'completed',
          scriptShots: [
            { id: 's1', index: 1, title: 'Shot 1', scene: 'Red', visualPrompt: 'red', dialogue: '你是谁？', durationSec: 2, videoNodeId: 'vid-1', audioNodeId: 'aud-1' },
            { id: 's2', index: 2, title: 'Shot 2', scene: 'Green', visualPrompt: 'green', dialogue: '', durationSec: 2, videoNodeId: 'vid-2' },
            { id: 's3', index: 3, title: 'Shot 3', scene: 'Blue', visualPrompt: 'blue', dialogue: '原来如此。', durationSec: 2, videoNodeId: 'vid-3', audioNodeId: 'aud-3' },
          ],
        },
      },
      { id: 'vid-1', type: 'video', position: { x: 200, y: 0 }, data: { label: 'V1', nodeType: 'video', status: 'completed', durationSec: 2, outputAssets: [{ ...v1, durationSec: 2 }] } },
      { id: 'vid-2', type: 'video', position: { x: 200, y: 200 }, data: { label: 'V2', nodeType: 'video', status: 'completed', durationSec: 2, outputAssets: [{ ...v2, durationSec: 2 }] } },
      { id: 'vid-3', type: 'video', position: { x: 200, y: 400 }, data: { label: 'V3', nodeType: 'video', status: 'completed', durationSec: 2, outputAssets: [{ ...v3, durationSec: 2 }] } },
      { id: 'aud-1', type: 'audio', position: { x: 200, y: 100 }, data: { label: 'A1', nodeType: 'audio', status: 'completed', audioTrackKind: 'voiceover', outputAssets: [a1] } },
      { id: 'aud-3', type: 'audio', position: { x: 200, y: 500 }, data: { label: 'A3', nodeType: 'audio', status: 'completed', audioTrackKind: 'voiceover', outputAssets: [a3] } },
      { id: 'ed-1', type: 'editor', position: { x: 500, y: 200 }, data: { label: 'Editor', nodeType: 'editor', status: 'idle' } },
    ];
    const edges = [
      { id: 'e1', source: 'vid-1', target: 'ed-1' },
      { id: 'e2', source: 'vid-2', target: 'ed-1' },
      { id: 'e3', source: 'vid-3', target: 'ed-1' },
      { id: 'e4', source: 'aud-1', target: 'ed-1' },
      { id: 'e5', source: 'aud-3', target: 'ed-1' },
    ];
    const updatedCanvas = await store.updateCanvas(project.id, canvas.id, { nodes, edges });
    const executor = new WorkflowExecutor(store, makeMockProviders());
    // Call internal collectUpstreamInputs via cast to inspect resolved audioTrack startSec directly
    const upstream = await (executor as unknown as {
      collectUpstreamInputs: (p: typeof project, c: typeof updatedCanvas, n: CanvasNode) => Promise<{
        audioTracks: Array<{ path: string; startSec?: number }>;
      }>;
    }).collectUpstreamInputs(project, updatedCanvas, updatedCanvas.nodes.find((n) => n.id === 'ed-1')!);

    assert.equal(upstream.audioTracks.length, 2);
    assert.equal(upstream.audioTracks[0].startSec, 0);
    assert.equal(upstream.audioTracks[1].startSec, 4);
  });

  it('#7056: imported project with colliding ID switches takeHistory v1/v2 cleanly even after source project removal', async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-7056-'));
    const handle = await createServer({
      projectsDir: path.join(root, 'projects'),
      configPath: path.join(root, 'config.json'),
      templatesPath: path.join(root, 'templates.json'),
      enableWatcher: false,
    });
    t.after(async () => {
      await handle.close();
      await rm(root, { recursive: true, force: true });
    });

    const { store, app } = handle;
    const { project: source, canvas } = await store.createProject({ name: 'Take History Source' });
    const v1 = await store.saveAssetBuffer(source.id, {
      filename: 'shot-v1.mp4',
      buffer: Buffer.from('VIDEO-TAKE-1'),
      kind: 'video',
      category: 'video',
    });
    const v2 = await store.saveAssetBuffer(source.id, {
      filename: 'shot-v2.mp4',
      buffer: Buffer.from('VIDEO-TAKE-2'),
      kind: 'video',
      category: 'video',
    });

    // Simulate legacy URLs pointing to source.id stored in takeHistory
    const videoNode: CanvasNode = {
      id: 'vid-take-node',
      type: 'video',
      position: { x: 100, y: 100 },
      data: {
        label: 'Shot Video',
        nodeType: 'video',
        status: 'completed',
        outputAssets: [v1],
        activeTakeIndex: 0,
        takeHistory: [
          { id: 't1', createdAt: v1.createdAt, prompt: 'v1', outputAssets: [{ ...v1, sourceProjectId: source.id }] },
          { id: 't2', createdAt: v2.createdAt, prompt: 'v2', outputAssets: [{ ...v2, sourceProjectId: source.id }] },
        ],
      },
    };
    await store.updateCanvas(source.id, canvas.id, { nodes: [videoNode] });

    const exported = await exportProjectZip(store, source.id);

    // Import while source project ID collides -> gets a brand new project ID
    const imported = await importProjectZip(store, exported.buffer);
    assert.notEqual(imported.project.id, source.id);

    // Remove the original source project completely from disk!
    await store.deleteProject(source.id);

    // Verify v1 loads from imported project (200)
    const v1Asset = imported.canvas.nodes[0].data.outputAssets![0];
    assert.equal(v1Asset.sourceProjectId, undefined);
    const v1Url = buildAssetUrl(imported.project.id, v1Asset);
    assert.match(v1Url, new RegExp(`/projects/${imported.project.id}/assets/file`));
    const resV1 = await app.request(v1Url);
    assert.equal(resV1.status, 200);
    assert.equal(await resV1.text(), 'VIDEO-TAKE-1');

    // Switch to v2 via API -> verify v2 URL resolves to imported project ID (200, never 404/403)
    const switchRes = await app.request(
      `/api/projects/${imported.project.id}/canvases/${imported.canvas.id}/nodes/vid-take-node/takes/1`,
      { method: 'POST' },
    );
    assert.equal(switchRes.status, 200);
    const switched = (await switchRes.json()) as { node: CanvasNode };
    const v2Asset = switched.node.data.outputAssets![0];
    assert.equal(v2Asset.sourceProjectId, undefined);
    const v2Url = buildAssetUrl(imported.project.id, v2Asset);
    assert.match(v2Url, new RegExp(`/projects/${imported.project.id}/assets/file`));
    const resV2 = await app.request(v2Url);
    assert.equal(resV2.status, 200);
    assert.equal(await resV2.text(), 'VIDEO-TAKE-2');

    // Re-export imported copy and verify round-trip works cleanly
    const reExported = await exportProjectZip(store, imported.project.id);
    assert.ok(reExported.buffer.length > 0);
  });

  it('#7062: failed node stays error despite stale PUT, stuck running nodes self-heal on GET, and old jobs cannot clobber newer jobs', async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-7062-'));
    const handle = await createServer({
      projectsDir: path.join(root, 'projects'),
      configPath: path.join(root, 'config.json'),
      templatesPath: path.join(root, 'templates.json'),
      enableWatcher: false,
    });
    t.after(async () => {
      await handle.close();
      await rm(root, { recursive: true, force: true });
    });

    const { store, app } = handle;
    const { project, canvas } = await store.createProject({ name: 'Stuck Running Regression' });
    const imgNode: CanvasNode = {
      id: 'node-img-1',
      type: 'image',
      position: { x: 100, y: 100 },
      data: {
        label: 'Image Node',
        nodeType: 'image',
        status: 'idle',
        model: 'fal:unconfigured-test-image-model',
        prompt: 'cyberpunk alley in rain',
      },
    };
    await store.updateCanvas(project.id, canvas.id, { nodes: [imgNode] });

    // 1. Trigger failing run (no AtlasCloud key configured)
    const runRes = await app.request(
      `/api/projects/${project.id}/canvases/${canvas.id}/nodes/node-img-1/run`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
    );
    assert.ok(runRes.status >= 400);

    // 2. Simulate delayed debounced client PUT carrying stale status='running'
    const stalePut = await app.request(
      `/api/projects/${project.id}/canvases/${canvas.id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodes: [{ ...imgNode, data: { ...imgNode.data, status: 'running', errorMessage: undefined } }],
          edges: [],
        }),
      },
    );
    assert.equal(stalePut.status, 200);
    const afterPut = (await stalePut.json()) as { canvas: { nodes: CanvasNode[] } };
    assert.equal(afterPut.canvas.nodes[0].data.status, 'error');
    assert.ok(afterPut.canvas.nodes[0].data.errorMessage);

    // 3. Simulate pre-existing stuck 'running' node on disk (e.g. from crash) -> GET self-heals to 'idle'
    await store.updateCanvas(project.id, canvas.id, {
      nodes: [{ ...imgNode, data: { ...imgNode.data, status: 'running', lastJobId: 'job-orphaned' } }],
    });
    const getRes = await app.request(`/api/projects/${project.id}/canvases/${canvas.id}`);
    assert.equal(getRes.status, 200);
    const healed = (await getRes.json()) as { canvas: { nodes: CanvasNode[] } };
    assert.equal(healed.canvas.nodes[0].data.status, 'idle');

    // 4. Older failing job must NOT overwrite newer completed job on the same node
    let releaseJobA!: () => void;
    let callCount = 0;
    const controlledExecutor = new WorkflowExecutor(
      store,
      makeMockProviders({
        generateImage: async () => {
          callCount += 1;
          if (callCount === 1) {
            await new Promise<void>((resolve) => {
              releaseJobA = resolve;
            });
            throw new Error('Job A failed late');
          }
          return {
            outputs: [{ buffer: Buffer.from('job-b-ok'), mimeType: 'image/png', filename: 'b.png' }],
            model: 'mock/image',
            costUsd: 0.01,
          };
        },
      }),
    );

    const jobAPromise = controlledExecutor
      .runNode(project.id, canvas.id, 'node-img-1', { jobId: 'job-A' })
      .catch(() => 'failed');
    // Wait a tick for job A to enter generateImage
    await new Promise((r) => setTimeout(r, 40));
    const jobBResult = await controlledExecutor.runNode(project.id, canvas.id, 'node-img-1', { jobId: 'job-B' });
    assert.equal(jobBResult.node.data.status, 'completed');
    releaseJobA();
    await jobAPromise;

    const latest = await store.getCanvas(project.id, canvas.id);
    const finalNode = latest.nodes.find((n) => n.id === 'node-img-1')!;
    assert.equal(finalNode.data.status, 'completed');
    assert.equal(finalNode.data.lastJobId, 'job-B');
  });

  it('#7069: blocks empty/whitespace text node before creating a job or calling model, while allowing valid prompt/upstream/preset', async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-7069-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const store = new ProjectStore(root);
    const { project, canvas } = await store.createProject({ name: 'Empty Text Guard' });

    let providerCalls = 0;
    const executor = new WorkflowExecutor(
      store,
      makeMockProviders({
        generateText: async ({ prompt }) => {
          providerCalls += 1;
          return { text: `ok:${prompt}`, model: 'mock/text', costUsd: 0 };
        },
      }),
    );

    const emptyTextNode: CanvasNode = {
      id: 'txt-empty',
      type: 'text',
      position: { x: 0, y: 0 },
      data: {
        label: 'Empty Text',
        nodeType: 'text',
        status: 'idle',
        model: 'deepseek-ai/deepseek-v4.1-flash',
        prompt: '   \n\t  ',
      },
    };
    await store.updateCanvas(project.id, canvas.id, { nodes: [emptyTextNode] });

    await assert.rejects(
      () => executor.runNode(project.id, canvas.id, 'txt-empty'),
      (err: unknown) => err instanceof NodeValidationError,
    );
    assert.equal(providerCalls, 0);
    assert.equal(executor.listJobs(project.id).length, 0);
    const unchanged = await store.getCanvas(project.id, canvas.id);
    assert.equal(unchanged.nodes[0].data.status, 'idle');

    // Now supply valid prompt -> succeeds
    const validRes = await executor.runNode(project.id, canvas.id, 'txt-empty', {
      overrides: { prompt: '雨夜赛博长安悬疑开场' },
    });
    assert.equal(providerCalls, 1);
    assert.equal(validRes.node.data.status, 'completed');
    assert.match(validRes.node.data.outputText ?? '', /雨夜赛博长安悬疑开场/);
  });

  it('#7073: audio node excludes visual presets from synthesized TTS prompt', async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-7073-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const store = new ProjectStore(root);
    const { project, canvas } = await store.createProject({ name: 'Audio Visual Preset Isolation' });

    let capturedAudioText = '';
    const executor = new WorkflowExecutor(
      store,
      makeMockProviders({
        generateAudio: async ({ text, prompt }) => {
          capturedAudioText = text || prompt || '';
          return {
            outputs: [{ buffer: Buffer.from('mp3'), mimeType: 'audio/mpeg', filename: 'voice.mp3' }],
            model: 'google/gemini-2.5-flash-tts',
            costUsd: 0.001,
          };
        },
      }),
    );

    const audioNode: CanvasNode = {
      id: 'aud-1',
      type: 'audio',
      position: { x: 0, y: 0 },
      data: {
        label: 'Audio TTS',
        nodeType: 'audio',
        status: 'idle',
        mode: 'text-to-speech',
        model: 'google/gemini-2.5-flash-tts',
        prompt: '三年前的雨夜，一切都变了。',
        aspectRatio: '9:16',
        presets: {
          styleId: 'style-cyber-changan',
          cameraId: 'cam-dolly-in',
        },
      },
    };
    await store.updateCanvas(project.id, canvas.id, { nodes: [audioNode] });

    const res = await executor.runNode(project.id, canvas.id, 'aud-1');
    assert.equal(res.node.data.status, 'completed');
    assert.equal(capturedAudioText, '三年前的雨夜，一切都变了。');
  });

  it('#7076: parses OpenDesign capabilities and reconciles invalid durations & image resolutions', () => {
    const happywan = normalizeOpenDesignRow({
      model: 'happywan',
      kind: 'video',
      display_name: 'HappyWan',
      capabilities: {
        max_input_images: 50,
        durations: { values: [5, 2, 3, 4], default: 5 },
        resolutions: { values: ['480p', '720p', '1080p'], default: '480p' },
        ratios: { values: ['adaptive', '16:9', '9:16', '1:1'], default: 'adaptive' },
      },
    });
    assert.ok(happywan);
    assert.deepEqual(getAllowedDurations(happywan), [2, 3, 4, 5]);
    assert.deepEqual(getAllowedResolutions('video', happywan), ['480p', '720p', '1080p']);

    // Stale 8s duration on HappyWan snaps back to 5s default
    assert.deepEqual(
      reconcileNodeParamsForModel(
        'video',
        { aspectRatio: '9:16', resolution: '720p', durationSec: 8 },
        happywan,
      ),
      { durationSec: 5 },
    );

    const magi2 = normalizeOpenDesignRow({
      model: 'magi-2',
      kind: 'video',
      display_name: 'Magi-2',
      capabilities: {
        durations: { values: [5, 4], default: 5 },
        resolutions: { values: ['1080p'], default: '1080p' },
        ratios: { values: ['16:9', '9:16', '1:1'], default: '16:9' },
      },
    });
    assert.ok(magi2);
    assert.deepEqual(
      reconcileNodeParamsForModel(
        'video',
        { aspectRatio: '9:16', resolution: '720p', durationSec: 10 },
        magi2,
      ),
      { resolution: '1080p', durationSec: 5 },
    );

    const nanoBanana3 = normalizeOpenDesignRow({
      model: 'nano-banana-3',
      kind: 'image',
      display_name: 'Nano Banana 3',
      capabilities: {
        edits: true,
        sizes: { values: ['1K', '2K', '4K', '8K'], default: '1K' },
        profiles: {
          generations: {
            profiles: [
              { aspect_ratio: '1:1', resolution: '1K' },
              { aspect_ratio: '9:16', resolution: '1K' },
              { aspect_ratio: '9:16', resolution: '2K' },
              { aspect_ratio: '9:16', resolution: '4K' },
            ],
            default: { aspect_ratio: '1:1', resolution: '1K' },
          },
        },
      },
    });
    assert.ok(nanoBanana3);
    assert.deepEqual(getAllowedResolutions('image', nanoBanana3, '9:16'), ['1K', '2K', '4K']);
    // Video resolution '720p' on an image node must be replaced by valid '1K'
    assert.deepEqual(
      reconcileNodeParamsForModel(
        'image',
        { aspectRatio: '9:16', resolution: '720p' },
        nanoBanana3,
      ),
      { resolution: '1K' },
    );

    const gptImage2 = normalizeOpenDesignRow({
      model: 'gpt-image-2',
      kind: 'image',
      display_name: 'GPT Image 2.0',
      capabilities: {
        edits: true,
        profiles: {
          generations: {
            profiles: [
              { aspect_ratio: '1:1', resolution: '1K' },
              { aspect_ratio: '9:16', resolution: '2K' },
              { aspect_ratio: '9:16', resolution: '4K' },
            ],
            default: { aspect_ratio: '16:9', resolution: '2K' },
          },
        },
      },
    });
    assert.ok(gptImage2);
    // Switching GPT Image 2.0 to 9:16 where 1K is unpublished must snap to 2K
    assert.deepEqual(
      reconcileNodeParamsForModel(
        'image',
        { aspectRatio: '9:16', resolution: '1K' },
        gptImage2,
      ),
      { resolution: '2K' },
    );
  });

  it('#7076 & #7080: OpenDesign submission clamps invalid params and resolveModel routes signed-in templates cleanly', async (t) => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-7076-7080-'));
    const amrDir = path.join(tmpRoot, 'amr');
    const prevEnv = {
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      AMR_HOME: process.env.AMR_HOME,
      OPENTV_VELA_BIN: process.env.OPENTV_VELA_BIN,
      ATLASCLOUD_API_KEY: process.env.ATLASCLOUD_API_KEY,
      FAL_API_KEY: process.env.FAL_API_KEY,
      WAVESPEED_API_KEY: process.env.WAVESPEED_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
      OPENAI_COMPATIBLE_BASE_URL: process.env.OPENAI_COMPATIBLE_BASE_URL,
      OPENAI_COMPATIBLE_API_KEY: process.env.OPENAI_COMPATIBLE_API_KEY,
    };
    t.after(async () => {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      clearOpenDesignCaches();
      await rm(tmpRoot, { recursive: true, force: true });
    });

    const submittedPayloads: Array<{ path: string; body: Record<string, unknown> }> = [];
    const controlKey = 'od-qa-control-key';

    const httpServer = createHttpServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const parsedBody = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};

      if (req.url === '/api/v1/media/models?include_audio=true') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            models: [
              {
                model: 'nano-banana-3',
                kind: 'image',
                display_name: 'Nano Banana 3',
                capabilities: {
                  edits: true,
                  sizes: { values: ['1K', '2K', '4K'], default: '1K' },
                  profiles: {
                    generations: {
                      profiles: [
                        { aspect_ratio: '9:16', resolution: '1K' },
                        { aspect_ratio: '9:16', resolution: '2K' },
                        { aspect_ratio: '1:1', resolution: '1K' },
                      ],
                      default: { aspect_ratio: '1:1', resolution: '1K' },
                    },
                  },
                },
              },
              {
                model: 'doubao-seedance-2-5-260628',
                kind: 'video',
                display_name: 'Seedance 2.5',
                capabilities: {
                  durations: { values: [4, 5, 8, 10], default: 5 },
                  resolutions: { values: ['480p', '720p', '1080p'], default: '720p' },
                  ratios: { values: ['16:9', '9:16'], default: '16:9' },
                },
              },
              {
                model: 'happywan',
                kind: 'video',
                display_name: 'HappyWan',
                capabilities: {
                  durations: { values: [5, 2, 3, 4], default: 5 },
                  resolutions: { values: ['480p', '720p', '1080p'], default: '480p' },
                  ratios: { values: ['adaptive', '9:16', '16:9'], default: 'adaptive' },
                },
              },
              {
                model: 'magi-2',
                kind: 'video',
                display_name: 'Magi-2',
                capabilities: {
                  durations: { values: [5, 4], default: 5 },
                  resolutions: { values: ['1080p'], default: '1080p' },
                  ratios: { values: ['16:9', '9:16'], default: '16:9' },
                },
              },
              {
                model: 'byteplus-tts-2',
                kind: 'audio_speech',
                display_name: 'BytePlus Seed Speech',
                capabilities: {},
              },
            ],
          }),
        );
        return;
      }

      if (req.url === '/api/v1/media/images/generations') {
        submittedPayloads.push({ path: req.url, body: parsedBody });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ task_id: 'img-task-1' }));
        return;
      }
      if (req.url === '/api/v1/media/images/tasks/img-task-1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'succeeded', assets: [{ url: 'https://example.invalid/out.png' }] }));
        return;
      }
      if (req.url === '/api/v1/media/videos/tasks') {
        submittedPayloads.push({ path: req.url, body: parsedBody });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ task_id: 'vid-task-1' }));
        return;
      }
      if (req.url === '/api/v1/media/videos/tasks/vid-task-1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'succeeded' }));
        return;
      }
      if (req.url === '/api/v1/media/videos/tasks/vid-task-1/content') {
        res.writeHead(200, { 'Content-Type': 'video/mp4' });
        res.end(Buffer.from('mp4-bytes'));
        return;
      }

      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => httpServer.close(() => resolve())));
    const addr = httpServer.address();
    assert.ok(addr && typeof addr === 'object');
    const apiUrl = `http://127.0.0.1:${addr.port}`;

    await mkdir(amrDir, { recursive: true });
    await writeFile(
      path.join(amrDir, 'config.json'),
      JSON.stringify({
        profiles: {
          prod: { apiUrl, controlKey, user: { id: 'u1', email: 'qa@example.com' } },
        },
      }),
    );

    process.env.HOME = tmpRoot;
    process.env.USERPROFILE = tmpRoot;
    process.env.AMR_HOME = amrDir;
    process.env.OPENTV_VELA_BIN = path.join(tmpRoot, 'nonexistent-vela');
    delete process.env.ATLASCLOUD_API_KEY;
    delete process.env.FAL_API_KEY;
    delete process.env.WAVESPEED_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.OPENAI_COMPATIBLE_BASE_URL;
    delete process.env.OPENAI_COMPATIBLE_API_KEY;
    clearOpenDesignCaches();

    // 1. Defense-in-depth submission tests (#7076)
    await generateOpenDesignImage({
      model: 'opendesign:nano-banana-3',
      prompt: 'Cyberpunk alley',
      aspectRatio: '9:16',
      resolution: '720p',
    });
    const imgSubmit = submittedPayloads.find((p) => p.path === '/api/v1/media/images/generations');
    assert.ok(imgSubmit);
    assert.deepEqual(imgSubmit.body.output, { aspect_ratio: '9:16', resolution: '1K' });

    await generateOpenDesignVideo({
      model: 'opendesign:happywan',
      prompt: 'Smooth dolly',
      duration: 8,
      resolution: '720p',
      aspectRatio: '9:16',
    });
    const vidSubmit = submittedPayloads.find((p) => p.path === '/api/v1/media/videos/tasks');
    assert.ok(vidSubmit);
    assert.equal(vidSubmit.body.duration, 5);
    assert.equal(vidSubmit.body.resolution, '720p');

    // 2. ProviderService.resolveModel tests (#7080)
    const providers = new ProviderService(path.join(tmpRoot, 'providers.json'));
    await providers.upsertProvider({
      id: 'atlascloud',
      kind: 'atlascloud',
      enabled: true,
      apiKey: '',
    });

    // Built-in template image node maps cleanly to opendesign:nano-banana-3 (not keyless AtlasCloud)
    const resolvedImg = await providers.resolveModel('google/nano-banana-3/text-to-image', 'image', 'atlascloud');
    assert.equal(resolvedImg.provider.kind, 'opendesign-account');
    assert.equal(resolvedImg.model.id, 'opendesign:nano-banana-3');

    // Built-in template HappyWan maps to opendesign:happywan (not blind odModels[0] Seedance!)
    const resolvedHappyWan = await providers.resolveModel('alibaba/happywan/image-to-video', 'video');
    assert.equal(resolvedHappyWan.provider.kind, 'opendesign-account');
    assert.equal(resolvedHappyWan.model.id, 'opendesign:happywan');

    // Built-in template Magi-2 maps to opendesign:magi-2
    const resolvedMagi = await providers.resolveModel('sand-ai/magi-2/image-to-video', 'video');
    assert.equal(resolvedMagi.provider.kind, 'opendesign-account');
    assert.equal(resolvedMagi.model.id, 'opendesign:magi-2');

    // Absent model (MiniMax H3 Dev) throws clear Chinese guidance instead of English AtlasCloud error or wrong model
    await assert.rejects(
      () => providers.resolveModel('minimax/h3-developer/image-to-video', 'video'),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /OpenDesign 账号目录不含模型/);
        assert.match(err.message, /AtlasCloud API Key/);
        assert.doesNotMatch(err.message, /^AtlasCloud API key is missing/);
        return true;
      },
    );

    // Pure matcher sanity check: never matches unrelated models
    const odVideos = await providers.listModels({ providerId: 'opendesign-account', modality: 'video' });
    assert.equal(
      matchOpenDesignModel('minimax/h3-developer/image-to-video', 'minimax/h3-developer/image-to-video', 'video', odVideos),
      undefined,
    );

    // When AtlasCloud HAS an API key configured, BYOK stays on AtlasCloud
    await providers.upsertProvider({
      id: 'atlascloud',
      kind: 'atlascloud',
      enabled: true,
      apiKey: 'atlas-live-key',
    });
    const byokImg = await providers.resolveModel('google/nano-banana-3/text-to-image', 'image');
    assert.equal(byokImg.provider.kind, 'atlascloud');
    assert.equal(byokImg.model.id, 'google/nano-banana-3/text-to-image');
  });

  it('#7116, #7120 & #7080: model-less video/image/audio execution routes to OpenDesign, keyless AtlasCloud is marked unavailable, and empty modality never leaks AtlasCloud key error', async (t) => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-7116-'));
    const amrDir = path.join(tmpRoot, '.amr');
    const projectsDir = path.join(tmpRoot, 'projects');
    await mkdir(amrDir, { recursive: true });
    await mkdir(projectsDir, { recursive: true });

    const prevEnv = {
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      AMR_HOME: process.env.AMR_HOME,
      OPENTV_VELA_BIN: process.env.OPENTV_VELA_BIN,
      ATLASCLOUD_API_KEY: process.env.ATLASCLOUD_API_KEY,
      FAL_API_KEY: process.env.FAL_API_KEY,
      WAVESPEED_API_KEY: process.env.WAVESPEED_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
      OPENAI_COMPATIBLE_BASE_URL: process.env.OPENAI_COMPATIBLE_BASE_URL,
      OPENAI_COMPATIBLE_API_KEY: process.env.OPENAI_COMPATIBLE_API_KEY,
    };
    t.after(async () => {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      clearOpenDesignCaches();
      await rm(tmpRoot, { recursive: true, force: true });
    });

    let mediaModels: Array<Record<string, unknown>> = [
      {
        model: 'nano-banana-3',
        kind: 'image',
        display_name: 'Nano Banana 3',
        capabilities: {},
      },
      {
        model: 'happywan',
        kind: 'video',
        display_name: 'HappyWan',
        capabilities: { durations: { values: [5], default: 5 }, resolutions: { values: ['720p'], default: '720p' } },
      },
      {
        model: 'byteplus-tts-2',
        kind: 'audio_speech',
        display_name: 'BytePlus Seed Speech',
        capabilities: {},
      },
    ];
    let apiUrl = '';
    const httpServer = createHttpServer(async (req, res) => {
      if (req.url === '/api/v1/media/models?include_audio=true') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: mediaModels }));
        return;
      }
      if (req.url === '/api/v1/media/videos/tasks') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ task_id: 'vid-7116' }));
        return;
      }
      if (req.url === '/api/v1/media/videos/tasks/vid-7116') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'succeeded' }));
        return;
      }
      if (req.url === '/api/v1/media/videos/tasks/vid-7116/content') {
        res.writeHead(200, { 'Content-Type': 'video/mp4' });
        res.end(Buffer.from('mp4-7116'));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => httpServer.close(() => resolve())));
    const addr = httpServer.address();
    assert.ok(addr && typeof addr === 'object');
    apiUrl = `http://127.0.0.1:${addr.port}`;

    await writeFile(
      path.join(amrDir, 'config.json'),
      JSON.stringify({
        profiles: {
          prod: { apiUrl, controlKey: 'od-7116-key', user: { id: 'u7116', email: 'qa7116@example.com' } },
        },
      }),
    );
    process.env.HOME = tmpRoot;
    process.env.USERPROFILE = tmpRoot;
    process.env.AMR_HOME = amrDir;
    process.env.OPENTV_VELA_BIN = path.join(tmpRoot, 'nonexistent-vela');
    delete process.env.ATLASCLOUD_API_KEY;
    delete process.env.FAL_API_KEY;
    delete process.env.WAVESPEED_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.OPENAI_COMPATIBLE_BASE_URL;
    delete process.env.OPENAI_COMPATIBLE_API_KEY;
    clearOpenDesignCaches();

    const providers = new ProviderService(path.join(tmpRoot, 'providers.json'));
    const store = new ProjectStore(projectsDir);
    const { project, canvas } = await store.createProject({ name: 'QA 7116' });

    // #7120: keyless AtlasCloud models have available === false + unavailableReason
    const listed = await providers.listModels();
    const atlasListed = listed.filter((m) => m.providerId === 'atlascloud');
    assert.ok(atlasListed.length > 0);
    assert.ok(atlasListed.every((m) => m.available === false && Boolean(m.unavailableReason)));

    // #7116: model-less video node runs on OpenDesign instead of failing with AtlasCloud API key missing
    const { node: vidNode } = await store.addNode(project.id, canvas.id, {
      type: 'video',
      data: { label: 'Unselected Video', prompt: 'Ocean waves at sunset' },
    });
    const executor = new WorkflowExecutor(store, createWorkflowProviderAdapter(providers));
    const ran = await executor.runNode(project.id, canvas.id, vidNode.id);
    assert.equal(ran.node.data.status, 'completed');
    assert.equal(ran.node.data.model, 'opendesign:happywan');
    assert.equal(ran.node.data.providerId, 'opendesign-account');

    // #7080: empty modality catalog never falls through to keyless AtlasCloud
    mediaModels = [{ model: 'happywan', kind: 'video', display_name: 'HappyWan', capabilities: {} }];
    clearOpenDesignCaches();
    await assert.rejects(
      () => providers.resolveModel(undefined, 'image'),
      (err: unknown) =>
        err instanceof ModelUnavailableError &&
        /OpenDesign/.test(err.message) &&
        !/AtlasCloud API key is missing/i.test(err.message),
    );
  });
});
