import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createServer } from '../server/index.ts';
import { listFalModels } from '../server/providers/fal.ts';

async function fixture(context: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'opentv-provider-draft-'));
  const configPath = join(root, 'config.json');
  const config = JSON.stringify({ providers: [
    { id: 'fal', kind: 'fal', name: 'fal.ai', enabled: true, baseUrl: 'https://queue.fal.run' },
    { id: 'relay', kind: 'openai-compatible', enabled: true, apiKey: 'saved', baseUrl: 'https://saved.invalid' },
  ] });
  await writeFile(configPath, config);
  const server = await createServer({
    configPath, projectsDir: join(root, 'projects'), templatesPath: join(root, 'templates.json'),
    enableWatcher: false, tracking: { spmA: null }, prismCatalog: { env: 'off' },
  });
  context.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  return async (id: string, draft?: object) => {
    const response = await server.app.request(`/api/providers/${id}/test`, {
      method: 'POST', body: JSON.stringify(draft), headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(response.status, 200);
    assert.equal(await readFile(configPath, 'utf8'), config);
    const result = await response.text();
    assert.doesNotMatch(result, /:secret|Bearer saved/);
    return JSON.parse(result);
  };
}

test('OPEND-7289 tests and syncs the current fal key without saving or sharing the draft catalog', async context => {
  const probe = await fixture(context);
  const calls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const auth = new Headers(init.headers).get('authorization');
    calls.push(`${new URL(url).pathname} ${auth}`);
    if (auth === 'Key bad:secret') return new Response(null, { status: 401 });
    if (auth === 'Key offline:secret') throw new Error('offline');
    return Response.json({ models: [{ endpoint_id: auth === 'Key persisted' ? 'flux-saved' : 'flux-preview' }] });
  });
  await listFalModels({ apiKey: 'persisted', forceRefresh: true });
  for (const catalogOnly of [false, true]) {
    const result = await probe('fal', { apiKey: '  id:secret ', baseUrl: 'https://rest.alpha.fal.ai', catalogOnly });
    assert.equal(result.ok, true, result.message);
    assert.equal(result.models[0].id, 'fal:flux-preview');
    assert.equal((await listFalModels({ apiKey: 'persisted' }))[0].id, 'fal:flux-saved');
    assert.equal((await probe('fal', { apiKey: 'bad:secret', catalogOnly })).ok, false);
    assert.equal((await probe('fal', { apiKey: 'offline:secret', catalogOnly })).ok, false);
    assert.equal((await probe('fal', { apiKey: '   ', catalogOnly })).ok, false);
  }
  const expected = ['/v1/models Key id:secret', '/v1/models Key bad:secret', '/v1/models Key offline:secret'];
  assert.deepEqual(calls, ['/v1/models Key persisted', ...expected, ...expected]);
  assert.deepEqual(await listFalModels({ apiKey: 'bad:secret' }), []);
});

test('OPEND-7289 keeps saved credentials on their original endpoint and uses draft credentials on a new URL', async context => {
  const probe = await fixture(context);
  const calls: string[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(`${url} ${new Headers(init.headers).get('authorization')}`);
    return Response.json({ data: [{ id: 'draft-model' }] });
  });
  const baseUrl = 'https://draft.invalid/v1';
  assert.equal((await probe('relay')).ok, true);
  assert.equal((await probe('relay', { baseUrl })).ok, false);
  const draft = { baseUrl, apiKey: 'new:secret' };
  assert.equal((await probe('relay', { apiKey: draft.apiKey, expectedKind: 'openai-compatible', expectedBaseUrl: baseUrl })).ok, false);
  assert.equal((await probe('relay', { ...draft, expectedKind: 'fal', expectedBaseUrl: 'https://saved.invalid' })).ok, false);
  assert.equal((await probe('relay', draft)).ok, true);
  const synced = await probe('relay', { ...draft, catalogOnly: true });
  assert.equal(synced.models[0].id, 'draft-model');
  assert.deepEqual(calls, ['https://saved.invalid/models Bearer saved', ...Array(2).fill(`${baseUrl}/models Bearer new:secret`)]);
});
