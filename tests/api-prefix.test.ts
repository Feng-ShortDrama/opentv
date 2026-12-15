import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getEventListeners } from 'node:events';
import { test, type TestContext } from 'node:test';
import { createServer as createVite } from 'vite';
import { createServer } from '../server/index.ts';

const origin = 'http://localhost';
const release = 'sha256:' + 'a'.repeat(64);
const manifest = { name: 'opentv' };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

async function clientFixture(t: TestContext) {
  const vite = await createVite({
    configFile: 'web/vite.config.ts',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  const { api } = await vite.ssrLoadModule('/src/api/client.ts');
  const { mountApi, apiFetch, apiUrl } = await vite.ssrLoadModule('/src/api/transport.ts');
  const { subscribeEvents, openApiEvents } = await vite.ssrLoadModule('/src/api/sse.ts');

  const timers = new Map<number, { run: () => void; delay: number }>();
  let id = 0;
  const window = Object.assign(new EventTarget(), {
    location: { origin },
    setTimeout(run: () => void, delay: number) { timers.set(++id, { run, delay }); return id; },
    clearTimeout(key: number) { timers.delete(key); },
  });
  function tick() {
    assert.equal(timers.size, 1);
    const timer = timers.get(id)!;
    timers.delete(id);
    timer.run();
    return timer.delay;
  }
  const sources: Source[] = [];
  class Source extends EventTarget {
    static CLOSED = 2;
    url: string;
    closed = false;
    static OPEN = 1;
    static CONNECTING = 0;
    constructor(url: string) { super(); this.url = url; sources.push(this); }
    close() { this.closed = true; }
  }
  const globals = {
    window,
    document: { baseURI: origin, querySelector: () => ({ content: release }) },
    EventSource: Source,
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  const hostedStreams: AbortSignal[] = [];
  function stream(signal: AbortSignal) {
    hostedStreams.push(signal);
    return new Response(new ReadableStream(), { headers: { 'Content-Type': 'text/event-stream' } });
  }
  let accountChanged: (account: { state: string; guestMode?: boolean }) => void;
  const session = {
    on(event: string, listener: typeof accountChanged) {
      assert.equal(event, 'accountChanged');
      accountChanged = listener;
      return () => {};
    },
    async reportAuthFailure() { return { ok: true, data: { handled: true } }; },
    async getAccount() { return { ok: true, data: { state: 'signed-in' } }; },
  };
  return {
    api, mountApi, apiFetch, apiUrl, subscribeEvents, openApiEvents, session,
    change: (account: Parameters<typeof accountChanged>[0]) => accountChanged(account),
    timers, tick, sources, window, hostedStreams, stream,
  };
}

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
  const list = t.mock.method(server.templateStore, 'listTemplates', async () => []);
  const { api, mountApi, apiUrl, subscribeEvents, sources, session, tick } = await clientFixture(t);
  const mcp = await app.request(origin + '/mcp', { method: 'OPTIONS' });
  assert.equal(mcp.status, 204);
  assert.match(mcp.headers.get('allow')!, /POST/);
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

  let streamUrl = '';
  let prefix = '/api';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.startsWith(prefix + '/'), url);
    const hosted = prefix === '/api/opentv';
    assert.equal(new Headers(init.headers).get('x-od-release'), hosted ? release : null);
    if (hosted) assert.equal(init.mode, 'same-origin');
    if (url.endsWith('/events')) {
      assert.equal(new Headers(init.headers).get('accept'), 'text/event-stream');
      streamUrl = url;
    }
    if (url.endsWith('/messages')) {
      assert.equal(url, prefix + '/projects/p/agent/sessions/a%20b/messages');
      return Response.json({ session: {} });
    }
    return app.request(url, init);
  });

  for (prefix of prefixes) {
    const unmount = prefix === '/api' ? undefined : mountApi({ manifest, sdk: { session } });
    assert.ok(Array.isArray(await api.listAgentTasks()));
    assert.equal(api.getAgentSessionExportUrl("p", "a b"), prefix + "/projects/p/agent/sessions/a%20b/export");
    for (const base of prefixes) {
      for (const suffix of ['', '/health', '?x=1', '#fragment']) {
        assert.equal(apiUrl(base + suffix), prefix + suffix);
      }
    }
    const events: string[] = [];
    const stop = subscribeEvents((event: { type: string }) => events.push(event.type));
    if (unmount) {
      await flush();
      assert.equal(streamUrl, prefix + '/events');
      assert.deepEqual(events, ['connected']);
    } else {
      assert.equal(sources.at(-1)!.url, prefix + '/events');
      for (const type of ['agent:thinking', 'agent:confirm']) {
        sources.at(-1)!.dispatchEvent(new MessageEvent(type, { data: JSON.stringify({ type }) }));
      }
      assert.deepEqual(events.slice(-2), ['agent:thinking', 'agent:confirm']);
      for (let i = 0; i < 4; i++) {
        sources.at(-1)!.dispatchEvent(new Event('error'));
        assert.equal(tick(), 2500);
      }
    }
    stop();
    assert.equal((await api.getHealth()).ok, true);
    await assert.rejects(api.selectAccountWorkspace(''), { status: 400 });
    assert.deepEqual(await api.listTemplates({ locale: 'en-US', refresh: true }), []);
    assert.deepEqual(list.mock.calls.at(-1)?.arguments, [undefined, { locale: 'en-US', refresh: true }]);
    assert.equal(api.getDiagnosticsExportUrl(), prefix + '/diagnostics/export');
    await api.sendAgentMessage('p', 'a b', { content: 'test' });
    await assert.rejects(api.undoAgentDeletion('p', 'a b'), { status: 409 });
    for (const [action, message] of [['abort', 'Session not found'], ['confirm', 'Approval not found']]) {
      const res = await app.request(prefix + '/projects/p/agent/sessions/missing/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      assert.equal(res.status, 404);
      assert.equal((await res.json()).error, message);
    }
    const { project, canvas } = await api.createProject({ name: 'Example' });
    const asset = await api.uploadAsset(project.id, new File(['pixels'], 'cover.png', { type: 'image/png' }));
    const file = `/projects/${project.id}/assets/file?path=${encodeURIComponent(asset.relativePath)}`;
    assert.equal(asset.url, prefix + file);
    assert.equal((await api.listAssets(project.id))[0].url, prefix + file);
    assert.deepEqual(await api.listAssets(project.id, 'video'), []);
    assert.equal(api.getAssetFileUrl(project.id, '/api/opentv' + file), prefix + file);
    assert.equal(api.getAssetFileUrl(project.id, asset.relativePath), prefix + file);
    assert.equal(await (await app.request(asset.url)).text(), 'pixels');
    for (const stream of streams) {
      assert.equal((await stream.read()).type, 'project:updated');
      const event = await stream.read();
      assert.equal(event.type, 'assets:updated');
      assert.equal(event.payload.asset.url, stream.prefix + file);
    }
    const saved = await api.saveCanvas(project.id, { ...canvas, name: 'Saved canvas' });
    const latest = await api.getCanvas(project.id, canvas.id, AbortSignal.timeout(6000));
    assert.equal(latest.revision, saved.revision);
    assert.equal(latest.name, 'Saved canvas');
    for (const stream of streams) assert.equal((await stream.read()).type, 'canvas:updated');
    const zip = api.getExportProjectUrl(project.id);
    assert.equal(zip, `${prefix}/projects/${project.id}/export`);
    assert.equal((await app.request(zip)).status, 200);
    assert.equal((await app.request(prefix + '/missing')).status, 404);
    const invalid = await app.request(origin + prefix + '/agent-models/models', { headers: { Host: 'localhost' } });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, 'invalid_request');
    const forbidden = await app.request(origin + prefix + '/agent-models/status', {
      headers: { Host: 'localhost', Origin: 'https://other.invalid' },
    });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'forbidden');
    unmount?.();
  }
});

test('failed writes notify the shell once and keep SSE alive without an account change', async (t) => {
  const { api, mountApi, subscribeEvents, hostedStreams, stream, session } = await clientFixture(t);
  const failures: unknown[] = [];
  let calls = 0;
  let outcome = 'unhandled';
  const sdk = {
    session: {
      ...session,
      async reportAuthFailure(failure: unknown) {
        failures.push(failure);
        if (outcome === 'unsupported') return { ok: false, error: { code: 'UNSUPPORTED' } };
        if (outcome === 'throw') throw new Error('Offline');
        return { ok: true, data: { handled: outcome !== 'unhandled' } };
      },
      async getAccount() {
        const data = outcome === 'guest' ? { state: 'signed-out', guestMode: true } : { state: 'signed-in' };
        return { ok: true, data };
      },
    },
    async fetch(url: string, init: RequestInit) {
      if (url === '/api/opentv/events') return stream(init.signal!);
      calls++;
      if (outcome === 'unavailable') return Response.json({ error: { code: 'auth_unavailable' } }, { status: 503 });
      if (outcome === 'uppercase') return Response.json({ code: 'AUTH_UNAVAILABLE' }, { status: 503 });
      return Response.json({ code: 'session_expired' }, { status: 401 });
    },
  };
  const dispose = mountApi({ manifest, sdk });
  subscribeEvents(() => {});
  for (outcome of ['unhandled', 'unsupported', 'throw', 'signed-in', 'guest', 'unavailable', 'uppercase']) {
    const code = outcome === 'uppercase' ? 'AUTH_UNAVAILABLE' : outcome === 'unavailable' ? 'auth_unavailable' : 'session_expired';
    const status = code === 'session_expired' ? 401 : 503;
    await assert.rejects(api.createProject({ name: 'Never replay' }), { status });
    await flush();
    assert.deepEqual(failures.at(-1), { status, code });
    assert.equal(hostedStreams.length, 1);
    assert.equal(hostedStreams[0].aborted, false);
  }
  assert.equal(calls, 7);
  assert.equal(failures.length, 7);
  dispose();
});

test('login state gates initial connections and stale shell replies cannot stop a new account', async (t) => {
  const { mountApi, subscribeEvents, hostedStreams, stream, session, change, apiFetch, openApiEvents } = await clientFixture(t);
  for (const account of [{ state: 'reauth-required' }, { state: 'signed-out', guestMode: false }]) {
    const dispose = mountApi({ manifest, sdk: { session, fetch: (_url: string, init: RequestInit) => stream(init.signal!) }, account });
    subscribeEvents(() => {});
    assert.equal(openApiEvents().readyState, 2);
    assert.equal(hostedStreams.length, 0);
    dispose();
  }

  const pending = Promise.withResolvers<unknown>();
  const sdk = {
    session: { ...session, getAccount: () => pending.promise },
    fetch: async (url: string, init: RequestInit) => url === '/api/opentv/events'
      ? stream(init.signal!) : Response.json({}, { status: 401 }),
  };
  const dispose = mountApi({ manifest, sdk, account: { state: 'signed-out', guestMode: true } });
  subscribeEvents(() => {});
  assert.equal(hostedStreams.length, 1);
  await apiFetch('/projects');
  await flush();
  change({ state: 'signed-in' });
  assert.equal(hostedStreams[0].aborted, true);
  pending.resolve({ ok: true, data: { state: 'reauth-required' } });
  await flush();
  assert.equal(hostedStreams.length, 2);
  assert.equal(hostedStreams[1].aborted, false);
  dispose();
});

test('hosted SSE reports HTTP failures, backs off and clears timers and listeners on teardown', async (t) => {
  const { mountApi, subscribeEvents, session, change, apiFetch, openApiEvents, timers, tick, window } =
    await clientFixture(t);
  let status = 502;
  const reports: unknown[] = [];
  const sdk = {
    session: {
      ...session,
      async reportAuthFailure(failure: unknown) {
        reports.push(failure);
        return { ok: true, data: { handled: true } };
      },
      async getAccount() { return { ok: true, data: { state: 'reauth-required' } }; },
    },
    async fetch(url: string, { signal }: RequestInit) {
      if (url === '/api/opentv/events') {
        if (status === 200) {
          const data = new TextEncoder().encode('event: connected\ndata: {"type":"connected","value":"测试"}\n\n');
          return new Response(new ReadableStream({
            start(controller) {
              controller.enqueue(data.slice(0, -7));
              controller.enqueue(data.slice(-7));
              controller.close();
            },
          }), { headers: { 'Content-Type': 'text/event-stream' } });
        }
        if (status === 503) return Response.json({ code: 'auth_unavailable' }, { status });
        return Response.json({}, { status });
      }
      return new Promise<Response>((_, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
      });
    },
  };
  const dispose = mountApi({ manifest, sdk });
  const messages: string[] = [];
  const stop = subscribeEvents((event: { value: string }) => messages.push(event.value));
  for (const lower of [2500, 5000, 10_000, 20_000, 24_000]) {
    await flush();
    if (lower === 24_000) status = 200;
    const delay = tick();
    assert.ok(delay >= lower && delay <= Math.min(30_000, lower * 1.25));
  }
  await flush();
  assert.deepEqual(messages, ['测试']);
  status = 503;
  assert.ok(tick() <= 3125);
  await flush();
  status = 401;
  tick();
  await flush();
  assert.deepEqual(reports, [{ status: 503, code: 'auth_unavailable' }, { status: 401 }]);
  assert.equal(timers.size, 0);
  assert.equal(openApiEvents().readyState, 2);
  status = 502;
  change({ state: 'signed-in' });
  await flush();
  assert.ok(tick() <= 3125);
  await flush();
  assert.equal(timers.size, 1);
  change({ state: 'reauth-required' });
  assert.equal(timers.size, 0);
  const pending = apiFetch('/projects');
  change({ state: 'signed-in' });
  await assert.rejects(pending, { name: 'AbortError' });
  const next = apiFetch('/projects');
  await flush();
  assert.equal(timers.size, 1);
  dispose();
  await assert.rejects(next, { name: 'AbortError' });
  assert.equal(timers.size, 0);
  subscribeEvents(() => {}); // A late subscriber must not attach more listeners.
  for (const event of ['beforeunload', 'pagehide']) assert.equal(getEventListeners(window, event).length, 0);
  await assert.rejects(apiFetch('/projects'), { name: 'AbortError' });
  assert.equal(openApiEvents().readyState, 2);
  stop();
  dispose();
});
