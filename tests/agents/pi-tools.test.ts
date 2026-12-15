import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { OpenTvToolContext, OpenTvToolResult } from '../../server/agents/pi-contract.ts';
import { createOpenTvAgentTools } from '../../server/agents/pi-tools.ts';
import { NATIVE_AGENT_TOOLS } from '../../server/agents/runtime.ts';
import { eventBus } from '../../server/events.ts';
import { ffmpegMedia, type StitchOptions } from '../../server/media/ffmpeg.ts';
import {
  createDefaultMcpDeps,
  listMcpToolSchemas,
  OPENTV_MCP_TOOL_MAP,
} from '../../server/mcp/tools.ts';

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pi-tools-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const deps = createDefaultMcpDeps({
    projectsRoot: path.join(root, 'projects'),
    templatesPath: path.join(root, 'templates.json'),
    configPath: path.join(root, 'config.json'),
  });
  const { project, canvas } = await deps.projectStore.createProject({ name: 'Test' });
  const ctx: OpenTvToolContext = {
    projectId: project.id, canvasId: canvas.id, mode: 'auto',
    confirm: async () => assert.fail('Only the execution layer requests confirmation'),
  };
  const tools = createOpenTvAgentTools(deps);
  const tool = (name: string) => {
    const item = tools.find(tool => tool.name === 'opentv_' + name);
    assert.ok(item, name);
    return item;
  };
  return { deps, ctx, tools, tool, root };
}

function text(result: OpenTvToolResult) {
  const first = result.content[0];
  assert.equal(first.type, 'text');
  return first.text;
}

test('all 32 MCP tools execute in process against a session project', async t => {
  const { deps, ctx, tool, tools, root } = await fixture(t);
  const { projectStore, providers } = deps;
  t.mock.method(providers, 'listProviders', async () => []);
  t.mock.method(providers, 'getAccountStatus', async () => null);
  t.mock.method(providers, 'listModels', async () => []);
  t.mock.method(providers, 'generateText', async () => ({
    content: JSON.stringify({ entities: [{ name: 'June', kind: 'character', description: 'Lead' }] }),
  }));
  t.mock.method(ffmpegMedia, 'getMediaToolStatus', async () => ({}));
  t.mock.method(ffmpegMedia, 'probeMedia', async () => ({ width: 1, height: 1 }));
  const stitch = t.mock.method(ffmpegMedia, 'stitchClips', async (opts: StitchOptions) => {
    await writeFile(opts.outputPath, 'video');
    return { outputPath: opts.outputPath, width: opts.width, height: opts.height, durationSec: 1 };
  });
  const save = (filename: string) => projectStore.saveAssetBuffer(ctx.projectId, {
    filename, buffer: Buffer.from('fixture'),
  });
  const image = await save('photo.png');
  // These three handlers require the external Sculta engine or local hardware probes.
  for (const name of ['build_3d_sculta', 'render_3d_views', 'local_h3_status']) {
    t.mock.method(OPENTV_MCP_TOOL_MAP.get('opentv_' + name)!, 'handler', async () =>
      name === 'local_h3_status' ? { available: false } : { previewAsset: image });
  }
  const passed = new Set<string>();
  async function call(name: string, args = {}, changed = false) {
    const item = tool(name);
    const result = await item.execute({ projectId: 'wrong', canvasId: 'wrong', ...args }, ctx);
    assert.ok(!result.isError, name + ' ' + text(result));
    assert.equal(Boolean(result.canvasChanged), changed, name);
    assert.ok(!text(result).includes(root));
    if (name === 'import_asset' || name.endsWith('3d_views') || name === 'build_3d_sculta') {
      assert.deepEqual(result.content[1], { type: 'image', mimeType: 'image/png', data: Buffer.from('fixture').toString('base64') });
    }
    passed.add(item.name);
    return JSON.parse(text(result));
  }

  assert.equal((await call('doctor')).workspace.activeCanvasId, ctx.canvasId);
  await call('create_project', { name: 'Other' });
  assert.equal((await call('list_projects')).totalCount, 2);
  assert.equal((await call('open_project', { rootDir: 'ignored' })).project.id, ctx.projectId);
  await call('create_canvas', { name: 'Other tab' }, true);
  await call('list_canvases');
  assert.equal((await call('get_canvas')).canvas.id, ctx.canvasId);
  const nodeId = (await call('add_node', { type: 'text', prompt: 'story' }, true)).node.id;
  await call('update_node', { nodeId, label: 'Edited' }, true);
  assert.equal((await call('get_node', { nodeId })).node.data.label, 'Edited');
  await call('batch_build_workflow', { nodes: [{ id: 'second', type: 'text' }] }, true);
  const edge = { source: nodeId, target: 'second' };
  await call('connect_nodes', edge, true);
  await call('disconnect_nodes', edge, true);
  await call('delete_node', { nodeId: 'second' }, true);
  await call('list_models');
  await call('run_node', { nodeId }, true);
  const jobId = (await call('run_workflow', { nodeIds: [nodeId] }, true)).job.id;
  assert.equal((await call('get_job', { jobId })).job.status, 'completed');
  await call('list_jobs');
  assert.equal((await call('cancel_job', { jobId })).cancelled, false);
  await call('list_assets');
  await call('import_asset', { assetRelativePath: image.relativePath });
  await call('import_asset', { assetRelativePath: image.relativePath, createNode: true }, true);
  assert.equal((await call('inspect_media', { relativePath: image.relativePath })).ok, true);
  await call('extract_entities', { text: 'June', createCharacterNodes: true }, true);
  await call('list_templates');
  const [template] = await deps.templateStore!.listTemplates();
  await call('instantiate_template', { templateId: template.id }, true);
  await call('local_h3_status');
  await call('build_3d_sculta', { presetId: 'cyber-street-lamp' });
  await call('render_3d_views', { glbRelativePath: 'assets/3d/test.glb' });
  await call('stage_update', { actors: [] }, true);
  const clip = await save('clip.mp4');
  const audio = await save('voice.wav');
  await call('stitch_video', { aspectRatio: '16:9' });
  await call('stitch_video', { audioPaths: [audio.relativePath], aspectRatio: '16:9' });
  for (const { arguments: [opts] } of stitch.mock.calls) {
    assert.deepEqual([opts.width, opts.height], [1280, 720]);
    assert.deepEqual(opts.clips.map(c => path.basename(c.path)), [path.basename(clip.relativePath)]);
    assert.equal(opts.audioTracks?.[0].role, 'voiceover');
  }
  await call('export_project', { outputPath: path.join(root, 'test.zip') });
  assert.deepEqual(deps.state, {});
  assert.equal(passed.size, 32);
  assert.deepEqual(passed, new Set(tools.map(tool => tool.name)));
});

test('schemas hide session IDs, retain native capabilities and leave MCP frozen', async t => {
  const { tools, tool } = await fixture(t);
  assert.equal(NATIVE_AGENT_TOOLS.length, 21);
  for (const entry of NATIVE_AGENT_TOOLS) tool(entry.function.name);
  for (const { parameters } of tools) {
    for (const id of ['projectId', 'canvasId']) {
      assert.ok(!Object.hasOwn(parameters.properties as object, id));
      assert.ok(!(parameters.required as string[]).includes(id));
    }
  }
  assert.ok(!Object.hasOwn(tool('open_project').parameters.properties as object, 'rootDir'));
  assert.deepEqual(tool('stitch_video').parameters.required, []);
  assert.deepEqual(listMcpToolSchemas().find(t => t.name === 'opentv_stitch_video')!.inputSchema.required,
    ['projectId', 'clipPaths']);
  assert.deepEqual(tools.filter(t => t.needsConfirm).map(t => t.name.slice(7)).sort(), [
    'batch_build_workflow', 'cancel_job', 'create_project', 'delete_node', 'disconnect_nodes', 'export_project',
    'extract_entities', 'run_node', 'run_workflow', 'stage_update', 'stitch_video',
  ]);
});

test('modes enforce read-only and execution boundaries before invoking handlers', async t => {
  const { tools, ctx, tool } = await fixture(t);
  for (const item of tools) {
    if (!item.readOnly) {
      assert.match(text(await item.execute({}, { ...ctx, mode: 'plan' })), /disabled in plan/);
    }
  }
  for (const name of ['run_node', 'run_workflow', 'cancel_job', 'stitch_video', 'export_project',
    'build_3d_sculta', 'render_3d_views']) {
    assert.match(text(await tool(name).execute({}, { ...ctx, mode: 'canvas-only' })), /disabled in canvas-only/);
  }
  assert.equal(tool('export_project').readOnly, false);
  assert.ok(!(await tool('get_canvas').execute({}, { ...ctx, mode: 'plan' })).isError);
  assert.ok((await tool('add_node').execute({ type: 'text' }, { ...ctx, mode: 'canvas-only' })).canvasChanged);
});

test('writes serialize across factories, cancelled waiters never start, reads and other projects proceed', async t => {
  const { deps, ctx, tool } = await fixture(t);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const seen: string[] = [];
  t.mock.method(OPENTV_MCP_TOOL_MAP.get('opentv_add_node')!, 'handler', async ({ label }: { label: string }) => {
    seen.push(label);
    if (label === 'first') {
      entered.resolve();
      await release.promise;
      throw new Error('failed write');
    }
    return {};
  });
  const other = createOpenTvAgentTools(deps).find(t => t.name === 'opentv_add_node')!;
  const write = (label: string, signal?: AbortSignal) => other.execute({ type: 'text', label }, { ...ctx, signal });
  const first = tool('add_node').execute({ type: 'text', label: 'first' }, ctx);
  await entered.promise;
  const controller = new AbortController();
  const queued = write('skipped', controller.signal);
  controller.abort();
  assert.match(text(await queued), /aborted/);
  const last = write('last');
  await other.execute({ type: 'text', label: 'parallel' }, { ...ctx, projectId: 'other' });
  assert.ok(!(await tool('get_canvas').execute({}, ctx)).isError);
  assert.deepEqual(seen, ['first', 'parallel']);
  release.resolve();
  assert.ok((await first).isError);
  assert.ok((await last).canvasChanged);
  assert.deepEqual(seen, ['first', 'parallel', 'last']);
});

test('abort propagates to the active node and workflow, and never starts a pre-aborted call', async t => {
  const { ctx, tool, deps } = await fixture(t);
  const { node } = await deps.projectStore.addNode(ctx.projectId, ctx.canvasId, {
    type: 'text', data: { mode: 'llm', prompt: 'test' },
  });
  const before = eventBus.subscriberCount;
  for (const name of ['run_node', 'run_workflow']) {
    const started = Promise.withResolvers<AbortSignal>();
    const generation = t.mock.method(deps.providers, 'generateText', async ({ signal }: { signal: AbortSignal }) => {
      started.resolve(signal);
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      throw new Error('cancelled');
    });
    const controller = new AbortController();
    const run = () => tool(name).execute({ nodeId: node.id }, { ...ctx, signal: controller.signal });
    const result = run();
    const signal = await started.promise;
    controller.abort();
    assert.match(text(await result), /aborted/);
    assert.ok(signal.aborted);
    assert.match(text(await run()), /aborted/);
    await tool('create_canvas').execute({ activate: false }, ctx);
    assert.equal(generation.mock.callCount(), 1);
    generation.mock.restore();
    assert.equal(eventBus.subscriberCount, before);
  }
});

test('bounded text, revision guidance, secret and absolute path redaction', async t => {
  const { ctx, tool, deps } = await fixture(t);
  const add = tool('add_node');
  const conflict = await add.execute({ type: 'text', expectedRevision: '0'.repeat(64) }, ctx);
  assert.ok(conflict.isError && !conflict.canvasChanged);
  assert.match(text(conflict), /CANVAS_REVISION_CONFLICT/);
  assert.match(text(conflict), /opentv_get_canvas/);
  const huge = await add.execute({ type: 'text', prompt: 'x'.repeat(100_000) }, ctx);
  assert.match(text(huge), /truncated/);
  assert.ok(text(huge).length < 25_000);
  t.mock.method(deps.projectStore, 'getCanvas', async () => {
    throw new Error('Bearer privateToken, sk-amr-privateKey, /home/user/privateFile, C:\\Users\\privateDir\\a');
  });
  const error = await tool('get_canvas').execute({}, ctx);
  assert.ok(error.isError);
  assert.doesNotMatch(text(error), /private|home|Users/);
});

test('session boundaries also apply to jobs, indirect scene builds and large image previews', async t => {
  const { ctx, deps, tool } = await fixture(t);
  t.mock.method(deps.executor, 'getJob', () => ({ projectId: 'another-project' }));
  const cancel = t.mock.method(deps.executor, 'cancelJob', () => true);
  for (const name of ['get_job', 'cancel_job']) {
    const result = await tool(name).execute({ jobId: 'foreign' }, ctx);
    assert.ok(result.isError);
    assert.doesNotMatch(text(result), /another-project/);
  }
  assert.equal(cancel.mock.callCount(), 0);
  const stage = await tool('stage_update').execute({ presetId: 'cyber-street-lamp' }, { ...ctx, mode: 'canvas-only' });
  assert.match(text(stage), /disabled in canvas-only/);
  const asset = await deps.projectStore.saveAssetBuffer(ctx.projectId, {
    filename: 'large.png', buffer: Buffer.alloc(2 * 1024 * 1024 + 1),
  });
  const preview = await tool('import_asset').execute({ assetRelativePath: asset.relativePath }, ctx);
  assert.ok(!preview.isError);
  assert.equal(preview.content[1].type, 'text');
  assert.match(preview.content[1].text, /omitted/);
});
