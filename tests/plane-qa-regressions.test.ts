import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createServer } from '../server/index.ts';
import { ffmpegMedia } from '../server/media/ffmpeg.ts';
import { exportProjectZip, importProjectZip } from '../server/projects/archive.ts';
import { ProjectStore } from '../server/projects/store.ts';
import {
  NodeValidationError,
  WorkflowExecutor,
  type ProviderGatewayLike,
} from '../server/workflows/executor.ts';
import { buildAssetUrl } from '../shared/asset-urls.ts';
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
        model: 'google/nano-banana-3/text-to-image',
        prompt: 'cyberpunk alley in rain',
      },
    };
    await store.updateCanvas(project.id, canvas.id, { nodes: [imgNode] });

    // 1. Trigger failing run (no AtlasCloud key configured)
    const runRes = await app.request(
      `/api/projects/${project.id}/canvases/${canvas.id}/nodes/node-img-1/run?wait=1`,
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
});
