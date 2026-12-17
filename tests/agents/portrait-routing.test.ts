import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentRuntime } from '../../server/agents/runtime.ts';
import { buildTurnContext } from '../../server/agents/turn-context.ts';
import { OPENTV_MCP_TOOL_MAP, type McpDeps } from '../../server/mcp/tools.ts';
import type { AgentSession, AssetRef, CanvasDocument, ModelDescriptor, ProjectMetadata } from '../../shared/types.ts';

const videoModel: ModelDescriptor = {
  id: 'opendesign:doubao-seedance-2-5-260628', name: 'Seedance', displayName: 'Seedance',
  providerKind: 'opendesign-account', providerId: 'opendesign-account', modality: 'video',
  categories: ['IMAGE-TO-VIDEO'], costTier: 'standard', available: true,
  capabilities: { maxInputImages: 1, durations: [4, 5] }, supportsAudioOutput: true,
};

function fixture() {
  const createdAt = new Date().toISOString();
  const image: AssetRef = {
    id: 'portrait', kind: 'image', name: 'Portrait', relativePath: 'assets/images/portrait.jpg', createdAt,
    imageOrigin: { model: 'opendesign:seedream-5.0-pro', providerId: videoModel.providerId, mode: 'image-to-image' },
  };
  const projectId = 'proj-portrait';
  const canvas: CanvasDocument = {
    projectId, id: 'canvas-1', name: 'Portraits', createdAt, updatedAt: createdAt,
    nodes: [
      { type: 'image', id: 'edited', position: { x: 0, y: 0 }, data: {
        label: 'Frame', nodeType: 'image', status: 'completed', outputAssets: [image],
      } },
      { type: 'video', id: 'take', position: { x: 450, y: 0 }, data: {
        label: 'Take', nodeType: 'video', status: 'idle', mode: 'image-to-video', model: videoModel.id,
      } },
    ],
    edges: [{ id: 'edge', source: 'edited', target: 'take', targetHandle: 'first_frame' }],
  };
  const project = { id: projectId, name: 'Portraits', activeCanvasId: canvas.id } as ProjectMetadata;
  const audioRequests: unknown[] = [];
  const deps = {
    projectStore: {
      getCanvas: async () => canvas, getProject: async () => project, resolveProjectRoot: async () => '.',
      async mutateCanvas(_id: string, _canvasId: string, mutate: (c: CanvasDocument) => { patch: Partial<CanvasDocument>; meta: unknown }) {
        const { patch, meta } = mutate(canvas);
        return { canvas: Object.assign(canvas, patch), meta };
      },
    },
    providers: {
      listModels: async () => [videoModel, { ...videoModel, id: 'opendesign:another' }],
      listProviders: async () => [],
      mediaCatalog: async () => () => ({ entry: videoModel }),
      resolveNodeModelBinding: async (input: Record<string, unknown>) => {
        if (input.nodeType === 'video') audioRequests.push(input.generateAudio);
        return { model: input.model };
      },
    },
  } as unknown as McpDeps;
  const runtime = new AgentRuntime(deps);
  const session = { id: 'session', projectId, canvasId: canvas.id, mode: 'canvas-only' } as AgentSession;
  const mcp = (name: string, args = {}) => OPENTV_MCP_TOOL_MAP.get('opentv_' + name)!.handler({ projectId, ...args }, deps);
  const native = (name: string, args = {}) => runtime.executeNativeTool(session, name, args);
  return { canvas, image, mcp, native, project, audioRequests };
}

test('both batch builders pass the audio choice to routing and flag planned edits before spending', async () => {
  for (const key of ['native', 'mcp'] as const) {
    const { canvas, audioRequests, [key]: run } = fixture();
    const result = await run('batch_build_workflow', {
      replaceExisting: true,
      nodes: [
        { key: 'frame', type: 'image', mode: 'image-to-image' },
        { key: 'dialogue', type: 'video', mode: 'image-to-video', model: videoModel.id, generateAudio: true },
        { key: 'silent', type: 'video', mode: 'image-to-video', model: videoModel.id, generateAudio: false },
      ],
      edges: ['dialogue', 'silent'].map(targetKey => ({ sourceKey: 'frame', targetKey, targetHandle: 'first_frame' })),
    }) as Record<string, unknown>;
    const videos = canvas.nodes.filter(n => n.type === 'video');
    assert.deepEqual(audioRequests, [true, false]);
    assert.deepEqual(videos.map(n => n.data.generateAudio), [true, false]);
    assert.deepEqual(result.portraitChecks, videos.map(n => ({ nodeId: n.id, reason: 'edited', level: 'caution' })));
  }
});

test('native and MCP model discovery show the same restrictions before generating images', async () => {
  const { mcp, native } = fixture();
  const { models } = await mcp('list_models', { modality: 'video' });
  const list = await native('list_models', { modality: 'video' }) as Record<string, unknown>[];
  const [first, second] = models as { inputContract: Record<string, unknown> }[];
  assert.deepEqual(first.inputContract.portraitPolicy, {
    family: 'seedance', input: 'realistic-face', trustedTextToImage: 'seedream-5.0', maxAgeDays: 30,
  });
  assert.deepEqual(list[0].portraitPolicy, first.inputContract.portraitPolicy);
  assert.equal(list[0].maxInputImages, 1);
  assert.equal(second.inputContract.portraitPolicy, undefined);
  assert.equal(list[1].portraitPolicy, undefined);
});

test('the agent sees the actual attached frame, including edits and changes of take, without mutating it', async () => {
  const { mcp, native, canvas, image, project } = fixture();
  const before = structuredClone(canvas);
  for (const tool of [mcp, native]) {
    for (const name of ['get_canvas', 'get_node']) {
      const read = await tool(name, { nodeId: 'take' }) as Record<string, unknown>;
      assert.deepEqual(read.portraitChecks, [{ nodeId: 'take', reason: 'edited', level: 'caution' }]);
    }
    const source = await tool('get_node', { nodeId: 'edited' }) as Record<string, unknown>;
    assert.equal(source.portraitChecks, undefined);
  }
  const context = buildTurnContext({ project, canvas, selectedNodeIds: ['take'], references: [], query: 'Review this', mode: 'plan' });
  assert.match(context, /"portraitCheck":\{[^}]*"reason":"edited"/);
  assert.deepEqual(canvas, before);
  image.imageOrigin!.mode = 'text-to-image';
  assert.deepEqual((await mcp('get_canvas')).portraitChecks, [{ nodeId: 'take', reason: 'candidate', level: 'info' }]);
  canvas.nodes[1].data.model = 'opendesign:another';
  assert.equal((await mcp('get_canvas')).portraitChecks, undefined);
});
