import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createServer as createVite } from 'vite';
import { createServer } from '../server/index.ts';

test('standalone and mounted clients share routes and receive their own asset URLs over SSE', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-prefix-'));
  const server = await createServer({
    projectsDir: path.join(root, 'projects'),
    templatesPath: path.join(root, 'templates.json'),
    configPath: path.join(root, 'config.json'),
    enableWatcher: false,
  });
  t.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const { app } = server;
  const vite = await createVite({
    configFile: 'web/vite.config.ts',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  const { api } = await vite.ssrLoadModule('/src/api/client.ts');
  const { mountApi, apiFetch, apiUrl } = await vite.ssrLoadModule('/src/api/transport.ts');
  const { subscribeEvents, openApiEvents } = await vite.ssrLoadModule('/src/api/sse.ts');

  const origin = 'http://localhost';
  const release = 'sha256:' + 'a'.repeat(64);
  const sources: string[] = [];
  const globals = {
    window: Object.assign(new EventTarget(), { location: { origin } }),
    document: { baseURI: origin, querySelector: () => ({ content: release }) },
    EventSource: class extends EventTarget {
      static CLOSED = 2;
      constructor(url: string) { super(); sources.push(url); }
      close() {}
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  const prefixes = ['/api', '/api/opentv'];
  const streams = await Promise.all(prefixes.map(async (prefix) => {
    const response = await app.request(prefix + '/events');
    assert.match(response.headers.get('content-type')!, /^text\/event-stream/);
    const reader = response.body!.getReader();
    t.after(() => reader.cancel());
    const read = async () => {
      const frame = new TextDecoder().decode((await reader.read()).value);
      return JSON.parse(frame.split('\ndata: ')[1]);
    };
    assert.equal((await read()).type, 'connected');
    return { prefix, read };
  }));

  const manifest = { name: 'opentv' };
  const failures: number[] = [];
  let accountChanged: (account: { state: string }) => void;
  const session = {
    on(event: string, listener: typeof accountChanged) {
      assert.equal(event, 'accountChanged');
      accountChanged = listener;
      return () => {};
    },
    async reportAuthFailure({ status }: { status: number }) { failures.push(status); },
  };
  let prefix = '/api';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.startsWith(prefix + '/'), url);
    const hosted = prefix === '/api/opentv';
    assert.equal(new Headers(init.headers).get('x-od-release'), hosted ? release : null);
    if (hosted) assert.equal(init.mode, 'same-origin');
    if (url.endsWith('/messages')) {
      assert.equal(url, prefix + '/projects/p/agent/sessions/a%20b/messages');
      return Response.json({ session: {} });
    }
    return app.request(url, init);
  });

  for (prefix of prefixes) {
    const unmount = prefix === '/api' ? undefined : mountApi({ manifest, sdk: { session } });
    for (const base of prefixes) assert.equal(apiUrl(base + '/health'), prefix + '/health');
    const stop = subscribeEvents(() => {});
    assert.equal(sources.at(-1), prefix + '/events');
    stop();
    assert.equal((await api.getHealth()).ok, true);
    assert.equal(api.getDiagnosticsExportUrl(), prefix + '/diagnostics/export');
    await api.sendAgentMessage('p', 'a b', { content: 'test' });
    const { project } = await api.createProject({ name: 'Example' });
    const asset = await api.uploadAsset(project.id, new File(['pixels'], 'cover.png', { type: 'image/png' }));
    const file = `/projects/${project.id}/assets/file?path=${encodeURIComponent(asset.relativePath)}`;
    assert.equal(asset.url, prefix + file);
    assert.equal((await api.listAssets(project.id))[0].url, prefix + file);
    assert.equal(api.getAssetFileUrl(project.id, '/api/opentv' + file), prefix + file);
    assert.equal(api.getAssetFileUrl(project.id, asset.relativePath), prefix + file);
    assert.equal(await (await app.request(asset.url)).text(), 'pixels');
    for (const stream of streams) {
      assert.equal((await stream.read()).type, 'project:updated');
      const event = await stream.read();
      assert.equal(event.type, 'assets:updated');
      assert.equal(event.payload.asset.url, stream.prefix + file);
    }
    const zip = api.getExportProjectUrl(project.id);
    assert.equal(zip, `${prefix}/projects/${project.id}/export`);
    assert.equal((await app.request(zip)).status, 200);
    assert.equal((await app.request(prefix + '/missing')).status, 404);
    const invalid = await app.request(origin + prefix + '/agent-models/models', { headers: { Host: 'localhost' } });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, 'invalid_request');
    unmount?.();
  }
  assert.equal(api.getDiagnosticsExportUrl(), '/api/diagnostics/export');

  let calls = 0;
  let active: AbortSignal;
  const send = async (_url: string, { signal }: RequestInit) => {
    calls++;
    active = signal!;
    if (calls === 1) return Response.json({ error: { code: 'AUTH_UNAVAILABLE' } }, { status: 503 });
    if (calls === 2) return Response.json({}, { status: 401 });
    return new Promise<Response>((_, reject) => {
      active.addEventListener('abort', () => reject(active.reason), { once: true });
    });
  };
  const dispose = mountApi({ manifest, sdk: { session, fetch: send } });
  const stop = subscribeEvents(() => {});
  for (const status of [503, 401]) {
    await assert.rejects(api.createProject({ name: 'Never replay' }), { status });
  }
  assert.equal(calls, 2);
  assert.deepEqual(failures, [503, 401]);
  const opened = sources.length;
  assert.equal(openApiEvents().readyState, 2);
  accountChanged!({ state: 'reauth-required' });
  assert.equal(sources.length, opened);
  accountChanged!({ state: 'signed-in' });
  assert.equal(sources.length, opened + 1);
  const pending = apiFetch('/projects');
  accountChanged!({ state: 'signed-in' });
  await assert.rejects(pending, { name: 'AbortError' });
  const next = apiFetch('/projects');
  assert.equal(active!.aborted, false);
  dispose();
  await assert.rejects(next, { name: 'AbortError' });
  stop();
});
