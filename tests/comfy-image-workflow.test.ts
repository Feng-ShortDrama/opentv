import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import graph from '../scripts/local-h3/comfy-image.example.json' with { type: 'json' };
import { callOpenTvMcpTool, createDefaultMcpDeps } from '../server/mcp/tools.ts';
import { createWorkflowProviderAdapter, ProviderService } from '../server/providers/store.ts';
import { generateLocalImage, listLocalVideoModels } from '../server/providers/local-video.ts';
import { makeValidPng, VALID_PNG_BUFFER } from './fixtures/media.ts';

const options = {
  baseUrl: 'http://127.0.0.1:8188', notes: 'engine=comfyui', model: 'local/minimax-h3-image',
  prompt: 'a "blue" bird\n{{SEED}}', negativePrompt: 'blur', aspectRatio: '9:16', seed: 0,
};

function backend(t: TestContext) {
  const requests: string[] = [];
  const prompts: unknown[] = [];
  const uploads: Buffer[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const route = new URL(url).pathname;
    requests.push(route);
    if (route === '/upload/image') {
      const form = init.body as FormData;
      assert.equal(form.has('overwrite'), false, 'queued jobs may still need a file with the same name');
      uploads.push(Buffer.from(await (form.get('image') as Blob).arrayBuffer()));
      return Response.json({ name: uploads.length === 1 ? 'ref "{{WIDTH}}".png' : 'ref (1).png', subfolder: 'inputs' });
    }
    if (route === '/prompt') {
      prompts.push(JSON.parse(String(init.body)).prompt);
      return Response.json({ prompt_id: 'job' });
    }
    if (route === '/history/job') return Response.json({ job: { outputs: { 7: { images: [{ filename: 'out.png' }] } } } });
    if (route === '/view') return new Response(new Uint8Array(VALID_PNG_BUFFER));
    assert.fail('Unexpected request to ' + route);
  });
  return { requests, prompts, uploads };
}

test('binds a ComfyUI image API graph once, preserving numeric fields, links and literal prompt text', async t => {
  const { prompts, requests } = backend(t);
  const result = await generateLocalImage(options, { OPENTV_LOCAL_H3_IMAGE_WORKFLOW: JSON.stringify(graph) });
  assert.deepEqual(requests, ['/prompt', '/history/job', '/view']);
  assert.deepEqual(prompts, [{
    ...graph,
    '2': { ...graph['2'], inputs: { clip: ['1', 1], text: options.prompt } },
    '3': { ...graph['3'], inputs: { clip: ['1', 1], text: options.negativePrompt } },
    '4': { ...graph['4'], inputs: { width: 720, height: 1280, batch_size: 1 } },
    '5': { ...graph['5'], inputs: { ...graph['5'].inputs, seed: 0 } },
  }]);
  assert.equal(result.outputs[0].mimeType, 'image/png');
});

test('loads a graph from a path with spaces and binds the returned upload name without injecting H3 nodes', async t => {
  const { prompts, requests } = backend(t);
  const dir = await mkdtemp(join(tmpdir(), 'local workflow '));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'image.json');
  const template = {
    ...graph,
    '2': { ...graph['2'], inputs: { clip: ['1', 1], text: 'Portrait: {{PROMPT}}' } },
    '4': { class_type: 'VAEEncode', inputs: { pixels: ['8', 0], vae: ['1', 2] } },
    '8': { class_type: 'LoadImage', inputs: { image: '{{REF_IMAGE_1}}' } },
  };
  await writeFile(path, JSON.stringify(template));
  await generateLocalImage({ ...options, referenceImages: [Buffer.from('ref')] }, { OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW: path, OPENTV_LOCAL_H3_IMAGE_WORKFLOW: 'unused.json' });
  assert.deepEqual(requests, ['/upload/image', '/prompt', '/history/job', '/view']);
  const submitted = prompts[0] as typeof template;
  assert.deepEqual(Object.keys(submitted), Object.keys(template));
  assert.equal(submitted['2'].inputs.text, 'Portrait: ' + options.prompt);
  assert.deepEqual(submitted['8'], { class_type: 'LoadImage', inputs: { image: 'inputs/ref "{{WIDTH}}".png' } });
});

test('numbered edit inputs follow canvas order and reuse uploads for repeated slots', async t => {
  const { prompts, uploads } = backend(t);
  const edit = {
    '1': { class_type: 'LoadImage', inputs: { image: '{{REF_IMAGE_2}}' } },
    '2': { class_type: 'LoadImage', inputs: { image: '{{REF_IMAGE_1}}' } },
    '3': { class_type: 'CustomEdit', inputs: { text: '{{PROMPT}}', refs: ['{{REF_IMAGE_1}}', '{{REF_IMAGE_2}}'] } },
  };
  const referenceImages = [makeValidPng(255, 0, 0), makeValidPng(0, 0, 255)];
  await generateLocalImage({ ...options, referenceImages, prompt: 'literal {{REF_IMAGE_2}}' },
    { OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW: JSON.stringify(edit) });
  assert.deepEqual(uploads, referenceImages);
  const submitted = prompts[0] as typeof edit;
  const first = 'inputs/ref "{{WIDTH}}".png', second = 'inputs/ref (1).png';
  assert.equal(submitted['1'].inputs.image, second);
  assert.equal(submitted['2'].inputs.image, first);
  assert.deepEqual(submitted['3'].inputs, { text: 'literal {{REF_IMAGE_2}}', refs: [first, second] });
});

test('missing, extra or non-contiguous image slots fail before dispatch or upload', async t => {
  const { requests } = backend(t);
  let dispatched = 0;
  for (const [refs, slots] of [[2, [1]], [1, [1, 2]], [2, [1, 3]], [2, [1, 1]], [0, [2]], [1, [0]]] as const) {
    const edit = { '1': { class_type: 'CustomEdit', inputs: {
      text: '{{PROMPT}}', refs: slots.map(n => '{{REF_IMAGE_' + n + '}}'),
    } } };
    const spec = JSON.stringify(edit);
    await assert.rejects(generateLocalImage({
      ...options, referenceImages: Array(refs).fill(VALID_PNG_BUFFER), beforeDispatch: async () => { dispatched++; },
    }, { OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW: spec, OPENTV_LOCAL_H3_IMAGE_WORKFLOW: spec }), /REF_IMAGE/);
  }
  await assert.rejects(generateLocalImage({
    ...options, referenceImages: [VALID_PNG_BUFFER, VALID_PNG_BUFFER], beforeDispatch: async () => { dispatched++; },
  }, {}), /OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW/);
  assert.equal(dispatched, 0);
  assert.deepEqual(requests, []);
});

test('the video override alone leaves the built-in image graph intact', async t => {
  const { prompts } = backend(t);
  await generateLocalImage(options, { OPENTV_LOCAL_H3_WORKFLOW: 'missing-video.json' });
  assert.equal((prompts[0] as Record<string, { class_type: string }>)['1'].class_type, 'MiniMaxH3ImageGenerate');
});

test('invalid image workflows fail before upload or submission without leaking template contents', async t => {
  const { requests } = backend(t);
  for (const spec of ['{"private-text":', '{"nodes":[]}', '{}', 'private-text-handled-as-a-missing-file.json']) {
    await assert.rejects(generateLocalImage({ ...options, referenceImages: [Buffer.from('ref')] },
      { OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW: spec }), error => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW/);
      assert.doesNotMatch(error.message, /private-text/);
      return true;
    });
  }
  assert.deepEqual(requests, []);
});

test('an external MCP image run can reuse its key after repairing an invalid local graph', async t => {
  const root = await mkdtemp(join(tmpdir(), 'comfy-retry-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const spec = join(root, 'image.json');
  const configPath = join(root, 'config.json');
  const providerId = 'local-minimax-h3';
  const env = t.mock.property(process, 'env');
  env.env = { ...env.env, HOME: root, USERPROFILE: root, OPENTV_HOME: root,
    OPENTV_TELEMETRY: '0', OPENTV_LOCAL_H3_IMAGE_WORKFLOW: spec };
  await writeFile(configPath, JSON.stringify({ providers: [{
    id: providerId, name: 'Local', enabled: true, kind: 'local-video', baseUrl: options.baseUrl, notes: options.notes,
  }] }));
  const deps = createDefaultMcpDeps({ projectsRoot: root, configPath, transport: 'stdio' });
  const { project, canvas } = await deps.projectStore.createProject({ name: 'Retry' });
  const { node } = await deps.projectStore.addNode(project.id, canvas.id, {
    type: 'image', data: { model: options.model, providerId, prompt: 'Rain' },
  });
  const { requests } = backend(t);
  const run = () => callOpenTvMcpTool('opentv_run_node', {
    projectId: project.id, canvasId: canvas.id, nodeId: node.id, idempotencyKey: 'retry',
  }, deps);
  await writeFile(spec, '{}');
  const invalid = await run();
  assert.equal(invalid.isError, true);
  const failed = await deps.projectStore.getCanvas(project.id, canvas.id);
  assert.match(failed.nodes.find(n => n.id === node.id)?.data.errorMessage ?? '', /OPENTV_LOCAL_H3_IMAGE_WORKFLOW/);
  assert.deepEqual(requests, []);
  await writeFile(spec, JSON.stringify(graph));
  const repaired = await run();
  assert.ok(!repaired.isError, JSON.stringify(repaired.content));
  await run();
  assert.deepEqual(requests, ['/prompt', '/history/job', '/view']);
});

test('the image dispatch guard runs before any upload or generation request', async t => {
  const { requests } = backend(t);
  const stopped = new Error('cancelled before dispatch');
  const beforeDispatch = async () => { throw stopped; };
  for (const engine of ['comfyui', 'freevideo', 'tela', 'sglang']) {
    const input = { ...options, notes: 'engine=' + engine, beforeDispatch };
    await assert.rejects(generateLocalImage(input, {}), err => err === stopped);
  }
  const edit = { ...graph, '8': { class_type: 'LoadImage', inputs: { image: '{{REF_IMAGE_1}}' } } };
  await assert.rejects(generateLocalImage({ ...options, beforeDispatch, referenceImages: [VALID_PNG_BUFFER] },
    { OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW: JSON.stringify(edit) }), err => err === stopped);
  assert.deepEqual(requests, []);
});

test('rejects missing prompt and mismatched references before sending any data', async t => {
  const { requests } = backend(t);
  const plain = { '1': { class_type: 'CLIPTextEncode', inputs: { '{{PROMPT}}': 'static text' } } };
  const withRef = { ...graph, '8': { class_type: 'LoadImage', inputs: { image: '{{REF_IMAGE_1}}' } } };
  const env = (template: unknown) => ({
    OPENTV_LOCAL_H3_IMAGE_WORKFLOW: JSON.stringify(template),
    OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW: JSON.stringify(template),
  });
  await assert.rejects(generateLocalImage(options, env(plain)), /PROMPT/);
  await assert.rejects(generateLocalImage(options, env(withRef)), /REF_IMAGE_1/);
  await assert.rejects(generateLocalImage({ ...options, referenceImages: [Buffer.from('ref')] }, env(graph)), /REF_IMAGE_1/);
  assert.deepEqual(requests, []);
});

test('the workflow adapter preserves negative prompts and explicit image seeds including zero', async t => {
  const { prompts } = backend(t);
  const dir = await mkdtemp(join(tmpdir(), 'comfy-service-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const service = new ProviderService(join(dir, 'config.json'));
  const id = 'local-minimax-h3';
  await service.upsertProvider({ id, kind: 'local-video', name: 'Local', enabled: true,
    baseUrl: options.baseUrl, notes: options.notes });
  const adapter = createWorkflowProviderAdapter(service);
  for (const seed of [0, 1]) {
    await adapter.generateImage({ providerId: id, requiredProviderId: id, model: options.model,
      prompt: options.prompt, negativePrompt: options.negativePrompt, seed });
  }
  const submitted = prompts as Array<Record<string, { inputs: Record<string, unknown> }>>;
  assert.deepEqual(submitted.map(graph => graph['1'].inputs.seed), [0, 1]);
  assert.equal(submitted[0]['1'].inputs.negative_prompt, options.negativePrompt);
});

test('only an edit workflow enables image references for ComfyUI and FreeVideo', () => {
  const modes = (engine: string, env: NodeJS.ProcessEnv) => listLocalVideoModels({
    id: 'local-minimax-h3', name: 'Local', enabled: true, kind: 'local-video', notes: 'engine=' + engine,
  }, env).find(m => m.modality === 'image')?.supportedModes;
  const edit = { OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW: 'edit.json' };
  for (const engine of ['comfyui', 'freevideo']) {
    assert.deepEqual(modes(engine, {}), ['text-to-image']);
    assert.deepEqual(modes(engine, { OPENTV_LOCAL_H3_IMAGE_WORKFLOW: 'text.json' }), ['text-to-image']);
    assert.deepEqual(modes(engine, edit), ['text-to-image', 'image-to-image']);
  }
  assert.deepEqual(modes('sglang', edit), ['text-to-image']);
  assert.deepEqual(modes('tela', {}), ['text-to-image', 'image-to-image']);
});
