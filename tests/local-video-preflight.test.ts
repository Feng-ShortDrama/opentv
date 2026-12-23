import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateLocalVideo } from '../server/providers/local-video.ts';
import { localDiagnostics } from '../server/providers/local-diagnostics.ts';
import { formatUserError } from '../web/src/utils/errorDisplay.ts';
import { classifyTrackingError } from '../shared/tracking-config.ts';

const opts = { baseUrl: 'http://127.0.0.1:8188', model: 'local/minimax-h3-fl2va', prompt: 'Rain' };
const free = (models: string[]) => ({ FreeVideoGenerate: { input: { required: { model: [models] } } }, SaveVideo: {} });

for (const [engine, info, name, kind] of [
  ['comfyui', {}, 'MiniMaxH3Loader', 'node'],
  ['comfyui', { MiniMaxH3Loader: {} }, 'MiniMaxH3Sampler', 'node'],
  ['freevideo', { FreeVideoGenerate: {} }, 'VHS_VideoCombine', 'node'],
  ['freevideo', free(['MiniMax-H3-Ref2VA']), 'FL2VA', 'model'],
  ['comfyui', { MiniMaxH3Loader: { input: { required: { model_name: [[]] } } }, MiniMaxH3Sampler: {}, SaveVideo: {} }, 'FL2VA', 'model'],
  ['sglang', { data: [{ id: 'MiniMax-H3-Ref2VA' }] }, 'FL2VA', 'model'],
  ['tela', { data: [{ id: 'MiniMax-H3-Image' }] }, 'FL2VA', 'model'],
] as const) {
  test(engine + ' stops before POST for missing ' + name, async t => {
    const posts: string[] = [];
    let dispatched = false;
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'POST') posts.push(url);
      return Response.json(info);
    });
    await assert.rejects(generateLocalVideo({ ...opts, notes: 'engine=' + engine, beforeDispatch: async () => { dispatched = true; } }), error => {
      assert.deepEqual(posts, []);
      assert.equal(dispatched, false);
      assert.deepEqual(localDiagnostics(engine, error, true), {
        local_engine: engine, local_failure_source: kind === 'node' ? 'endpoint_unsupported' : 'engine_not_ready', local_missing_resource: kind,
      });
      assert.match(formatUserError(error, 'zh-CN'), new RegExp(name));
      assert.match(formatUserError(error, 'en-US'), /install|load/i);
      return true;
    });
  });
}

for (const engine of ['sglang', 'freevideo'] as const) {
  test(engine + ' uses the advertised ID only for a clear match and preserves optional discovery', async t => {
    let info: unknown;
    let submitted = '';
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      if (init.method !== 'POST') return Response.json(info);
      const body = JSON.parse(String(init.body));
      submitted = body.model ?? body.prompt['1'].inputs.model ?? body.prompt['1'].inputs.model_name;
      return new Response('private-path', { status: 400 });
    });
    const id = 'MiniMax-H3-FL2VA';
    for (info of [engine === 'sglang' ? { data: [{ id }] } : free([id]), { error: 'unsupported' }, null]) {
      await assert.rejects(generateLocalVideo({ ...opts, notes: 'engine=' + engine }), error => {
        assert.equal(submitted, info && !('error' in Object(info)) ? id : engine === 'sglang' ? opts.model : 'minimax-h3-fl2va');
        assert.equal(classifyTrackingError(error), 'validation');
        assert.match(formatUserError(error, 'zh-CN'), /拒绝/);
        assert.doesNotMatch(String(error), /private-path/);
        return true;
      });
    }
  });
}
