import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createServer } from '../server/index.ts';

async function fixture(t: TestContext, hosted = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-guard-'));
  const server = await createServer({
    projectsDir: path.join(root, 'projects'), configPath: path.join(root, 'config.json'),
    templatesPath: path.join(root, 'templates.json'), enableWatcher: false,
    canAccessProject: hosted ? () => false : undefined,
  });
  t.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  await server.listen(0);
  return server;
}

const json = { 'content-type': 'application/json; charset=utf-8' };
const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
const foreign = 'https://other.example';

test('both API prefixes and separately mounted routes reject foreign writes before dispatch', async t => {
  const { url } = await fixture(t);
  for (const [method, route] of [
    ['POST', '/api/projects'], ['PUT', '/api/opentv/projects/p'],
    ['PATCH', '/api/settings'], ['DELETE', '/api/projects/p'],
    ['POST', '/api/billing/recharge'], ['POST', '/api/remake/sessions'],
    ['POST', '/api/skills/import'], ['POST', '/api/agent-models/restore'],
    ['POST', '/api/projects/import'], ['PUT', '/api/projects/p/assets/recovery'],
    ['POST', '/api/opentv/skills/sync'], ['POST', '/api/projects/p/assets'],
  ]) {
    const response = await fetch(url + route, { method, headers: { ...json, origin: foreign }, body: '{}' });
    assert.equal(response.status, 403, route);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  }
});

test('standalone checks the socket, Host and exact application origin', async t => {
  const { app, url } = await fixture(t);
  const route = url + '/api/projects';
  for (const headers of [
    { origin: 'null' }, { origin: url + '/' }, { origin: 'http://localhost:1' },
    { 'sec-fetch-site': 'cross-site' }, { origin: foreign, 'x-forwarded-host': 'other.example', 'x-forwarded-proto': 'https' },
  ] as Record<string, string>[]) {
    const result = await fetch(route, { method: 'POST', headers: { ...json, ...headers }, body: '{}' });
    assert.equal(result.status, 403);
  }
  for (const host of ['', 'other.example', 'localhost:1', new URL(url).host]) {
    const req = new Request(route, { method: 'POST', headers: { ...json, host }, body: '{}' });
    const socket = { remoteAddress: host === new URL(url).host ? '192.0.2.1' : '127.0.0.1', localPort: Number(new URL(url).port) };
    assert.equal((await app.fetch(req, { incoming: { socket } })).status, 403);
  }
  for (const origin of [undefined, url, url.replace('127.0.0.1', 'localhost')]) {
    const response = await fetch(route, { method: 'POST', headers: origin ? { ...json, origin } : json, body: '{}' });
    assert.equal(response.status, 201);
  }
});

test('writes check media type before parsing JSON or reading an upload', async t => {
  const { url } = await fixture(t);
  for (const route of ['/api/projects', '/api/projects/import', '/api/projects/p/assets', '/api/skills/sync', '/mcp']) {
    for (const type of ['text/plain', 'text/plain; note=application/json', 'application/jsonp']) {
      const response = await fetch(url + route, { method: 'POST', headers: { 'content-type': type }, body: ping });
      assert.equal(response.status, 415, route);
    }
  }
});

test('MCP only shares sessions and CORS with the application origin', async t => {
  const { url } = await fixture(t);
  for (const method of ['OPTIONS', 'POST', 'DELETE']) {
    const response = await fetch(url + '/mcp', { method, headers: { ...json, origin: 'http://127.0.0.1:1' } });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  }
  const crossSite = await fetch(url + '/mcp', {
    method: 'POST', headers: { ...json, 'sec-fetch-site': 'cross-site' }, body: ping,
  });
  assert.equal(crossSite.status, 403);
  const local = await fetch(url + '/mcp', { method: 'POST', headers: json, body: ping });
  assert.equal(local.status, 200);
});

test('hosted writes use the gateway origin and retain project and skills restrictions', async t => {
  const { url } = await fixture(t, true);
  const post = (route: string, origin: string, type = 'application/json') => fetch(url + '/api/opentv' + route, {
    method: 'POST', body: '{}', headers: {
      origin, 'content-type': type, 'x-forwarded-host': 'studio.example', 'x-forwarded-proto': 'https',
    },
  });
  const self = 'https://studio.example';
  assert.equal((await post('/projects', foreign)).status, 403);
  assert.equal((await post('/projects', self, 'text/plain')).status, 415);
  assert.equal((await post('/projects', self)).status, 201);
  assert.equal((await post('/projects/private/export', self)).status, 404);
  assert.equal((await post('/skills/sync', self)).status, 403);
});

test('uploads and empty actions have narrow media type exceptions', async t => {
  const { url } = await fixture(t);
  const response = await fetch(url + '/api/projects', { method: 'POST', headers: json, body: '{}' });
  const { project } = await response.json() as { project: { id: string } };
  for (const prefix of ['/api', '/api/opentv']) {
    const base = url + prefix + '/projects/' + project.id;
    const form = new FormData();
    form.set('file', new Blob(['fixture']), 'file.bin');
    const upload = (origin: string) => fetch(base + '/assets?wait=1', {
      method: 'POST', headers: { origin }, body: form,
    });
    assert.equal((await upload(foreign)).status, 403);
    assert.equal((await upload(url)).status, 201);
    assert.equal((await fetch(base + '/assets/copy', { method: 'POST', body: form })).status, 415);
    assert.equal((await fetch(base + '/assets/recovery', { method: 'PUT', body: '{}' })).status, 415);
    const missing = await fetch(url + prefix + '/projects', { method: 'POST', body: new Uint8Array([123, 125]) });
    assert.equal(missing.status, 415);
    assert.equal((await fetch(base + '/export?wait=1', { method: 'POST' })).status, 200);
  }
});

test('the Vite proxy translates only its own origin, including a dynamically selected port', async t => {
  const { port } = await fixture(t);
  const { createServer: createVite } = await import('vite');
  const previous = process.env.OPENTV_PORT;
  process.env.OPENTV_PORT = String(port);
  t.after(() => {
    if (previous === undefined) delete process.env.OPENTV_PORT;
    else process.env.OPENTV_PORT = previous;
  });
  const vite = await createVite({
    configFile: 'web/vite.config.ts',
    server: { hmr: false, watch: null, port: 0 },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  await vite.listen();
  const address = vite.httpServer!.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port;
  for (const route of ['/api/projects', '/api/opentv/projects', '/api/agent-models/restore', '/mcp']) {
    const send = (origin: string) => fetch(url + route, {
      method: 'POST', headers: { ...json, origin }, body: route === '/mcp' ? ping : '{}',
    });
    assert.equal((await send(foreign)).status, 403, route);
    const status = route === '/mcp' ? 200 : route.endsWith('/restore') ? 400 : 201;
    assert.equal((await send(url)).status, status, route);
  }
});
