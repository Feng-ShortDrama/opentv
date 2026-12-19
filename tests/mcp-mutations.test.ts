import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { VALID_MP4_BUFFER, VALID_PNG_BUFFER } from './fixtures/media.ts';
import { WorkflowExecutor, type ProviderGatewayLike } from '../server/workflows/executor.ts';
import { test, type TestContext } from 'node:test';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { handleMcpHttp } from '../server/mcp/http.ts';
import { createDefaultMcpDeps, createOpenTvMcpServer } from '../server/mcp/tools.ts';

async function fixture(t: TestContext, transport: 'stdio' | 'http', image?: ProviderGatewayLike['generateImage']) {
  const dir = await mkdtemp(path.join(tmpdir(), 'mcp-mutations-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const deps = createDefaultMcpDeps({ projectsRoot: dir, configPath: path.join(dir, 'config.json'), transport });
  const { project } = await deps.projectStore.createProject({ name: 'Fixture', kind: 'short-drama', aspectRatio: '9:16' });
  const generate = t.mock.fn(async () => ({ text: 'done', model: 'text' }));
  const unexpected = async () => { throw new Error('unexpected generation'); };
  deps.executor = new WorkflowExecutor(deps.projectStore, {
    checksDispatch: !!image, generateText: generate, generateVideo: unexpected, generateImage: image ?? unexpected, generateAudio: unexpected,
  });
  const base = { projectId: project.id, canvasId: project.canvases[0].id };
  const input = new PassThrough();
  const output = new PassThrough();
  const replies = new Map<number, (result: any) => void>();
  const server = createOpenTvMcpServer(deps);
  if (transport === 'stdio') {
    output.on('data', chunk => {
      const reply = JSON.parse(chunk.toString());
      replies.get(reply.id)?.(reply.result ?? reply.error);
    });
    await server.connect(new StdioServerTransport(input, output));
    t.after(() => server.close());
  }
  const headers: Record<string, string> = { host: '127.0.0.1:9876', 'content-type': 'application/json' };
  const disconnect = new AbortController();
  async function send(method: string, params: object, id?: number) {
    const body = JSON.stringify({ jsonrpc: '2.0', method, params, id });
    if (transport === 'stdio') {
      const reply = id === undefined ? undefined : new Promise<any>(resolve => replies.set(id, resolve));
      input.write(body + '\n');
      return reply;
    }
    const response = await handleMcpHttp(new Request('http://127.0.0.1:9876/mcp', {
      method: 'POST', headers, body, signal: disconnect.signal,
    }), { ...deps, store: deps.projectStore, peer: { remoteAddress: '127.0.0.1', localPort: 9876 } });
    const session = response.headers.get('mcp-session-id');
    if (session) headers['mcp-session-id'] = session;
    if (id !== undefined) return (await response.json()).result;
  }
  await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }, 1);
  t.after(async () => {
    if (transport === 'http') await handleMcpHttp(new Request('http://127.0.0.1:9876/mcp', { method: 'DELETE', headers }),
      { ...deps, store: deps.projectStore, peer: { remoteAddress: '127.0.0.1', localPort: 9876 } });
  });
  const call = (id: number, name: string, args: object) => send('tools/call', { name, arguments: { ...base, ...args } }, id);
  return { deps, base, call, dir, generate, cancel: (requestId: number) => send('notifications/cancelled', { requestId }),
    close: () => transport === 'stdio' ? server.close() : disconnect.abort() };
}

for (const transport of ['http', 'stdio'] as const) {
  for (const action of ['cancel', 'close'] as const) {
    test(transport + ' ' + action + ' reaches only the active run', { timeout: 5000 }, async t => {
      const f = await fixture(t, transport);
      const started = Promise.withResolvers<AbortSignal>();
      const release = Promise.withResolvers<void>();
      const run = t.mock.method(f.deps.executor, 'runNode', async (...args: Parameters<WorkflowExecutor['runNode']>) => {
        started.resolve(args[3]!.signal!);
        await release.promise;
        throw new Error('stopped');
      });
      const pending = f.call(2, 'opentv_run_node', { nodeId: 'n', idempotencyKey: 'key' });
      const signal = await started.promise;
      await f.cancel(3);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(signal?.aborted, false);
      await f[action](2);
      await new Promise(resolve => setImmediate(resolve));
      release.resolve();
      assert.equal(signal.aborted, true);
      if (transport === 'http') assert.equal((await pending).structuredContent.retryAction, 'cancelled');
      assert.equal(run.mock.callCount(), 1);
    });
  }

  for (const action of ['cancel', 'close'] as const) {
    test(transport + ' ' + action + ' rolls back an uncommitted import', { timeout: 5000 }, async t => {
      const f = await fixture(t, transport);
      const sourcePath = path.join(f.dir, 'test.mp4');
      await writeFile(sourcePath, VALID_MP4_BUFFER);
      const store = f.deps.projectStore;
      const started = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const removed = Promise.withResolvers<void>();
      const copy = store.importAssetFile.bind(store);
      const remove = store.deleteAsset.bind(store);
      const copies = t.mock.method(store, 'importAssetFile', async (...args: Parameters<typeof copy>) => {
        const asset = await copy(...args);
        started.resolve();
        await release.promise;
        return asset;
      });
      t.mock.method(store, 'deleteAsset', async (...args: Parameters<typeof remove>) => {
        const result = await remove(...args);
        removed.resolve();
        return result;
      });
      const pending = f.call(2, 'opentv_import_asset', { sourcePath, createNode: true });
      await started.promise;
      await f[action](2);
      await new Promise(resolve => setImmediate(resolve));
      release.resolve();
      await removed.promise;
      if (transport === 'http') assert.equal((await pending).structuredContent.retryAction, 'cancelled');
      assert.equal(copies.mock.callCount(), 1);
      const project = await store.getProject(f.base.projectId);
      assert.equal(project.coverAssetPath, undefined);
      const files = await readdir(path.join(project.rootDir, 'assets'), { recursive: true });
      assert.equal(files.some(file => path.basename(file).startsWith('cover-')), false);
      assert.equal((await store.listProjectAssets(f.base.projectId)).length, 0);
      assert.equal((await store.getCanvas(f.base.projectId, f.base.canvasId)).nodes.length, 0);
    });
  }

  test(transport + ' ambiguous failure does not replay or throttle distinct requests', async t => {
    const f = await fixture(t, transport);
    const run = t.mock.method(f.deps.executor, 'runNode', async () => { throw new Error('timeout'); });
    const results = await Promise.all(Array.from({ length: 41 }, (_, i) =>
      f.call(i + 2, 'opentv_run_node', { nodeId: 'n' + i, idempotencyKey: 'key' + i })));
    assert.equal(run.mock.callCount(), 41);
    assert.equal(run.mock.calls[0].arguments[3]!.idempotencyKey, 'key0');
    for (const result of results) {
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent.retryable, false);
      assert.equal(result.structuredContent.retryAction, 'check_state');
    }
  });
  test(transport + ' cancelling the second image keeps the batch receipt', { timeout: 15000 }, async t => {
    const submitted = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    let calls = 0;
    const f = await fixture(t, transport, async input => {
      await input.beforeDispatch?.();
      if (++calls === 2) {
        submitted.resolve();
        await new Promise(resolve => input.signal!.addEventListener('abort', resolve, { once: true }));
        input.signal!.throwIfAborted();
      }
      return { model: 'image', outputs: [{ buffer: VALID_PNG_BUFFER, mimeType: 'image/png' }] };
    });
    const store = f.deps.projectStore;
    await store.addNode(f.base.projectId, f.base.canvasId, {
      id: 'batch', type: 'image', data: { prompt: 'blue', batchCount: 2 },
    });
    const run = f.deps.executor.runNode.bind(f.deps.executor);
    t.mock.method(f.deps.executor, 'runNode', (...args: Parameters<typeof run>) => run(...args).finally(stopped.resolve));
    const args = { nodeId: 'batch', idempotencyKey: 'same' };
    const first = f.call(2, 'opentv_run_node', args);
    await submitted.promise;
    await f.cancel(2);
    await stopped.promise;
    if (transport === 'http') assert.equal((await first).structuredContent.retryAction, 'cancelled');
    const replay = await f.call(3, 'opentv_run_node', args);
    assert.equal(calls, 2);
    assert.equal(replay.isError, true);
    assert.equal(replay.structuredContent.retryable, false);
  });

  test(transport + ' same key cannot place a second generation', async t => {
    const f = await fixture(t, transport);
    await f.deps.projectStore.addNode(f.base.projectId, f.base.canvasId, {
      id: 'text', type: 'text', data: { mode: 'llm', model: 'text', prompt: 'hello' },
    });
    const run = (id: number) => f.call(id, 'opentv_run_node', { nodeId: 'text', idempotencyKey: 'once' });
    const first = await run(2);
    assert.equal(first.structuredContent.node.data.outputText, 'done');
    const second = await run(3);
    assert.equal(second.isError, true);
    assert.equal(second.structuredContent.retryAction, 'check_state');
    assert.equal(f.generate.mock.callCount(), 1);
  });

  test(transport + ' import reuses an existing asset and refuses stale writes', async t => {
    const f = await fixture(t, transport);
    const sourcePath = path.join(f.dir, 'test.mp4');
    await writeFile(sourcePath, VALID_MP4_BUFFER);
    const copy = t.mock.method(f.deps.projectStore, 'importAssetFile');
    const stale = await f.call(2, 'opentv_import_asset', { sourcePath, createNode: true, expectedRevision: '0'.repeat(64) });
    assert.equal(stale.structuredContent.retryAction, 'refresh_canvas');
    assert.equal(copy.mock.callCount(), 0);
    const result = await f.call(3, 'opentv_import_asset', { sourcePath, createNode: true });
    assert.equal(result.structuredContent.ok, true, result.structuredContent.error);
    const project = await f.deps.projectStore.getProject(f.base.projectId);
    assert.ok(project.coverAssetPath);
    assert.ok((await stat(path.join(project.rootDir, project.coverAssetPath))).size > 0);
    const args = { assetRelativePath: result.structuredContent.asset.relativePath, attachToNodeId: result.structuredContent.node.id };
    for (const id of [4, 5]) {
      const attached = await f.call(id, 'opentv_import_asset', args);
      assert.equal(attached.structuredContent.node.data.inputAssets.length, 1);
    }
    assert.equal(copy.mock.callCount(), 1);
  });

  test(transport + ' only a busy preflight permits retry', async t => {
    const f = await fixture(t, transport);
    const busy = async () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };
    t.mock.method(f.deps.projectStore, 'getProject', busy);
    const run = t.mock.method(f.deps.executor, 'runNode', busy);
    const pre = await f.call(2, 'opentv_run_node', { canvasId: undefined, nodeId: 'n' });
    assert.equal(pre.structuredContent.retryable, true);
    assert.equal(run.mock.callCount(), 0);
    const post = await f.call(3, 'opentv_run_node', { nodeId: 'n' });
    assert.equal(post.structuredContent.retryable, false);
    assert.equal(run.mock.callCount(), 1);
  });
}

test('closing the HTTP socket aborts a sessionless run without replay', { timeout: 30000 }, async t => {
  const { createServer } = await import('../server/index.ts');
  const dir = await mkdtemp(path.join(tmpdir(), 'mcp-socket-'));
  const handle = await createServer({
    projectsDir: path.join(dir, 'projects'), configPath: path.join(dir, 'config.json'),
    templatesPath: path.join(dir, 'templates.json'), enableWatcher: false,
  });
  t.after(async () => {
    await handle.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { url } = await handle.listen(0, '127.0.0.1');
  const started = Promise.withResolvers<void>();
  const stopped = Promise.withResolvers<void>();
  const run = t.mock.method(handle.executor, 'runNode', async (...args: Parameters<WorkflowExecutor['runNode']>) => {
    args[3]!.signal!.addEventListener('abort', () => stopped.resolve(), { once: true });
    started.resolve();
    await stopped.promise;
    throw new Error('interrupted');
  });
  const client = new AbortController();
  const request = fetch(url + '/mcp', {
    method: 'POST', signal: client.signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
      name: 'opentv_run_node', arguments: { projectId: 'p', canvasId: 'c', nodeId: 'n' },
    } }),
  });
  await started.promise;
  client.abort();
  await assert.rejects(request, { name: 'AbortError' });
  await stopped.promise;
  assert.equal(run.mock.callCount(), 1);
});
