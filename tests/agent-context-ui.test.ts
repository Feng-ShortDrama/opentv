import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

test('agent turns wait for edits on the canvas chosen at send time', async (t) => {
  const vite = await createServer({
    configFile: 'web/vite.config.ts',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  Object.assign(globalThis, {
    document: { documentElement: { setAttribute() {}, style: {} } },
    window: { setTimeout, clearTimeout },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'window');
  });
  const { useAppStore: store } = await vite.ssrLoadModule('/src/store/useAppStore.ts');
  const { api, ApiError } = await vite.ssrLoadModule('/src/api/client.ts');
  const writes = Promise.withResolvers<void>();
  const take = { id: 'a', nodes: [{ id: 'shot-a', data: { activeTakeIndex: 1 } }] };
  api.selectNodeTake = async () => ({ canvas: take });
  const savedDocs: unknown[] = [];
  const calls: string[] = [];
  api.saveCanvas = async (_project: string, doc: { id: string }) => {
    savedDocs.push(doc);
    calls.push('save ' + doc.id);
    await writes.promise;
    return doc;
  };
  api.sendAgentMessage = async (_project: string, _sid: string, body: { canvasId: string; selectedNodeIds: string[] }) => {
    calls.push('send ' + body.canvasId + ' ' + body.selectedNodeIds.join());
    return {};
  };
  api.getCanvas = async (_project: string, id: string) => ({ id });
  store.setState({
    activeProjectId: 'p',
    activeCanvasId: 'a',
    canvases: { 'p:a': { id: 'a' }, 'p:b': { id: 'b' } },
    refreshProjectAssets: async () => {},
    pushToast: () => {},
  });
  const { sendAgentMessage, saveActiveCanvas } = store.getState();
  const request = { canvasId: 'a', selectedNodeIds: ['shot-a'], content: 'Edit this shot.' };
  await saveActiveCanvas();
  // A newer take arrived during the debounce. Session creation finished on canvas b.
  await store.getState().selectNodeTake('shot-a', 1);
  store.setState({ activeCanvasId: 'b' });
  const turn = sendAgentMessage('p', 'session', request);
  assert.deepEqual(calls, ['save a']);
  assert.equal(savedDocs[0], take);
  writes.resolve();
  await turn;
  assert.deepEqual(calls, ['save a', 'send a shot-a']);
  await sendAgentMessage('p', 'session', request);
  assert.deepEqual(calls, ['save a', 'send a shot-a', 'send a shot-a']);

  const next = { canvasId: 'b', selectedNodeIds: ['shot-b'], content: 'Redo this shot.' };
  const ready = Promise.withResolvers<void>();
  api.saveCanvas = async () => {
    calls.push('save b');
    await ready.promise;
  };
  const saving = saveActiveCanvas(true);
  const second = sendAgentMessage('p', 'session', next);
  assert.deepEqual(calls.slice(3), ['save b']);
  ready.reject(new Error('save failed'));
  await saving;
  assert.equal(await second, false);
  assert.deepEqual(calls.slice(3), ['save b']);

  api.saveCanvas = async (_project: string, doc: unknown) => { calls.push('retry b'); return doc; };
  await sendAgentMessage('p', 'session', next);
  assert.deepEqual(calls.slice(4), ['retry b', 'send b shot-b']);

  api.saveCanvas = async () => { throw new Error('offline'); };
  await saveActiveCanvas(true);
  store.setState({ canvases: { 'p:b': { id: 'b' } } });
  api.saveCanvas = async () => { calls.push('unexpected write'); };
  await sendAgentMessage('p', 'session', next);
  assert.deepEqual(calls.slice(6), ['send b shot-b']);

  const completed = { id: 'b', nodes: [{ id: 'shot-b', data: { status: 'completed' } }] };
  api.saveCanvas = async (_project: string, doc: unknown) => { savedDocs.push(doc); return doc; };
  await saveActiveCanvas();
  store.getState().handleAppEvent({
    type: 'canvas:updated', projectId: 'p', canvasId: 'b', payload: { canvas: completed },
  });
  await sendAgentMessage('p', 'session', next);
  assert.equal(savedDocs.at(-1), completed);

  // An earlier PUT echoes back via SSE while the second edit is waiting to be saved.
  const firstWrite = Promise.withResolvers<void>();
  let clientSaveId: string | undefined;
  api.saveCanvas = async (_project: string, doc: unknown, origin: string) => {
    clientSaveId = origin;
    await firstWrite.promise;
    savedDocs.push(doc);
    return doc;
  };
  const first = saveActiveCanvas(true);
  const edit = { ...completed, name: 'Newer local edit' };
  store.setState({ canvases: { 'p:b': edit } });
  await saveActiveCanvas();
  const turnAfterEdit = sendAgentMessage('p', 'session', next);
  store.getState().handleAppEvent({
    type: 'canvas:updated', projectId: 'p', canvasId: 'b', payload: { canvas: completed, clientSaveId },
  });
  firstWrite.resolve();
  await Promise.all([first, turnAfterEdit]);
  assert.equal(savedDocs.at(-1), edit);
  assert.ok(clientSaveId);

  const before = [{ id: 'original', role: 'user', content: 'Keep me' }];
  store.setState({ sessions: { p: [{ id: 'session', messages: before }] } });
  let attempts = 0;
  api.sendAgentMessage = async () => {
    attempts++;
    throw new ApiError('stale', 409, { code: 'stale_agent_selection' });
  };
  assert.equal(await sendAgentMessage('p', 'session', next), false);
  assert.equal(attempts, 1);
  assert.deepEqual(store.getState().sessions.p[0].messages, before);
  api.sendAgentMessage = async () => { throw new ApiError('other', 409); };
  assert.equal(await sendAgentMessage('p', 'session', next), true);
  assert.equal(store.getState().sessions.p[0].messages.length, 3);
});
