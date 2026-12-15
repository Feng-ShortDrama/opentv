import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createServer } from 'vite';

async function loadUi(t: TestContext) {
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
  return { store, api, ApiError };
}

test('agent turns wait for edits on the canvas chosen at send time', async (t) => {
  const { store, api, ApiError } = await loadUi(t);
  const writes = Promise.withResolvers<void>();
  const take = { id: 'a', revision: 'a1', nodes: [{ id: 'shot-a', data: { activeTakeIndex: 1 } }] };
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
  api.getCanvas = async (_project: string, id: string) => ({ id, revision: id + '1' });
  store.setState({
    activeProjectId: 'p',
    activeCanvasId: 'a',
    canvases: { 'p:a': { id: 'a', revision: 'a1' }, 'p:b': { id: 'b', revision: 'b1' } },
    refreshProjectAssets: async () => {},
    pushToast: () => {},
  });
  const { sendAgentMessage, saveActiveCanvas } = store.getState();
  const request = { canvasId: 'a', selectedNodeIds: ['shot-a'], content: 'Edit this shot.' };
  await store.getState().selectNodeTake('shot-a', 1);
  await saveActiveCanvas();
  // The turn still belongs to the original canvas after switching to another tab.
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
  store.setState({ canvases: { 'p:b': { id: 'b', revision: 'b1' } } });
  api.saveCanvas = async () => { calls.push('unexpected write'); };
  await sendAgentMessage('p', 'session', next);
  assert.deepEqual(calls.slice(6), ['send b shot-b']);

  const completed = { id: 'b', revision: 'b2', nodes: [{ id: 'shot-b', data: { status: 'completed' } }] };
  api.saveCanvas = async (_project: string, doc: unknown) => { savedDocs.push(doc); return doc; };
  await saveActiveCanvas();
  store.getState().handleAppEvent({
    type: 'canvas:updated', projectId: 'p', canvasId: 'b', payload: { canvas: completed },
  });
  await sendAgentMessage('p', 'session', next);
  assert.notEqual(savedDocs.at(-1), completed, 'a remote edit cannot replace a pending local draft');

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
  api.sendAgentMessage = async () => { throw new ApiError('missing', 409, { code: 'agent_turn_not_saved' }); };
  const draft = { ...next, content: 'Do not lose this draft', explicitSettings: { requiredProviderId: 'fal' } };
  assert.equal(await sendAgentMessage('p', 'session', draft), false);
  assert.deepEqual(store.getState().sessions.p[0].messages, before);
  assert.deepEqual(store.getState().rejectedTurns['["p","b","session"]'], draft);
  api.sendAgentMessage = async () => { throw new ApiError('other', 409); };
  assert.equal(await sendAgentMessage('p', 'session', next), true);
  assert.equal(store.getState().sessions.p[0].messages.length, 3);
});

test('capture the saved revision before session creation and preserve rejected turns', async (t) => {
  const { store, api, ApiError } = await loadUi(t);
  const before = { id: 'a', revision: 'r0', nodes: [] };
  const saved = { ...before, revision: 'r1' };
  const created = Promise.withResolvers<void>();
  const session = { id: 's', projectId: 'p', messages: [] };
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': before },
    refreshProjectAssets: async () => {}, pushToast: () => {},
  });
  api.saveCanvas = async () => saved;
  api.createAgentSession = async (_: string, opts: { canvasId: string }) => {
    assert.equal(opts.canvasId, 'a');
    store.setState({ activeCanvasId: 'b', canvases: { 'p:a': { ...saved, revision: 'r2' } } });
    created.resolve();
    return session;
  };
  const requests: unknown[] = [];
  api.sendAgentMessage = async (_: string, sid: string, body: unknown) => {
    assert.equal(sid, 's');
    requests.push(body);
    throw new ApiError('stale', 409, { code: 'CANVAS_REVISION_CONFLICT' });
  };
  const { sendAgentMessage, saveActiveCanvas } = store.getState();
  const turn = {
    canvasId: 'a', content: 'Only this shot', selectedNodeIds: ['shot-a'],
    explicitSettings: { executionScope: 'selected', requiredProviderId: 'atlascloud' },
  };
  await saveActiveCanvas();
  assert.equal(await sendAgentMessage('p', undefined, turn), false);
  await created.promise;
  assert.deepEqual(requests, [{ ...turn, expectedRevision: 'r1' }]);
  assert.deepEqual(store.getState().rejectedTurns, { '["p","a","s"]': turn });
  assert.deepEqual(store.getState().sessions.p[0].messages, []);
  api.sendAgentMessage = async () => { throw new ApiError('conflict', 400, { code: 'agent_settings_conflict' }); };
  assert.equal(await sendAgentMessage('p', 's', turn), false);
  assert.deepEqual(store.getState().sessions.p[0].messages, []);
});

test('canvas and workflow requests require an explicit target and the captured revision', async (t) => {
  const { api } = await loadUi(t);
  const calls: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return Response.json({ canvas: {} });
  });
  await api.saveCanvas('p', { id: 'c', revision: 'r0' }, 'page');
  await api.runNode('p', 'c', 'shot', { prompt: 'Rain' }, 'r1');
  await api.runWorkflow('p', 'c', { all: true }, 'r2');
  await api.runWorkflow('p', 'c', { nodeIds: ['shot'] }, 'r3');
  await api.selectNodeTake('p', 'c', 'shot', 0, 'r4');
  assert.deepEqual(calls, [
    { id: 'c', revision: 'r0', clientSaveId: 'page', expectedRevision: 'r0' },
    { prompt: 'Rain', expectedRevision: 'r1' },
    { all: true, expectedRevision: 'r2' },
    { nodeIds: ['shot'], expectedRevision: 'r3' },
    { expectedRevision: 'r4' },
  ]);
});

test('advance our own queued edit from the last PUT, never from an external write', async (t) => {
  const { store, api, ApiError } = await loadUi(t);
  const initial = { id: 'a', revision: 'r0', name: 'first' };
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': initial }, pushToast: () => {},
  });
  const { saveActiveCanvas, sendAgentMessage } = store.getState();
  const response = Promise.withResolvers<void>();
  const revisions: string[] = [];
  api.saveCanvas = async (_: string, doc: typeof initial) => {
    revisions.push(doc.revision);
    if (revisions.length === 1) {
      await response.promise;
      return { ...doc, revision: 'r1' };
    }
    throw new ApiError('conflict', 409, { code: 'CANVAS_REVISION_CONFLICT' });
  };
  let sent = 0;
  api.sendAgentMessage = async () => { sent++; return {}; };
  const saving = saveActiveCanvas(true);
  const changed = { ...initial, name: 'second' };
  store.setState({ canvases: { 'p:a': changed } });
  await saveActiveCanvas();
  const attempt = sendAgentMessage('p', 's', { canvasId: 'a', content: 'Try this' });
  response.resolve();
  await saving;
  assert.equal(await attempt, false);
  store.getState().handleAppEvent({
    type: 'canvas:updated', projectId: 'p', canvasId: 'a',
    payload: { canvas: { ...initial, revision: 'outside' } },
  });
  assert.deepEqual(revisions, ['r0', 'r1']);
  assert.deepEqual(store.getState().canvases['p:a'], { ...changed, revision: 'r1' });
  assert.equal(sent, 0);
});

test('empty selection and save failure never start local generation', async (t) => {
  const { store, api } = await loadUi(t);
  const canvas = { id: 'a', revision: 'r0', nodes: [{ id: 'shot', type: 'video', data: { prompt: 'Rain' } }], edges: [] };
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': canvas },
    refreshProjects: async () => {}, refreshProjectAssets: async () => {}, pushToast: () => {},
  });
  const calls: unknown[] = [];
  api.runNode = async (...args: unknown[]) => { calls.push(args); return {}; };
  api.runWorkflow = async (...args: unknown[]) => { calls.push(args); return {}; };
  api.saveCanvas = async () => { throw new Error('save failed'); };
  const { runNode, runWorkflow } = store.getState();
  await runNode('shot');
  await runWorkflow({ all: true });
  api.saveCanvas = async () => ({ ...canvas, revision: 'r1' });
  await runWorkflow({ nodeIds: [] });
  await runWorkflow();
  assert.equal(calls.length, 0);
  await runWorkflow({ nodeIds: ['shot'] });
  await runWorkflow({ all: true });
  await runNode('shot');
  assert.deepEqual(calls, [
    ['p', 'a', { nodeIds: ['shot'] }, 'r1'],
    ['p', 'a', { all: true }, 'r1'],
    ['p', 'a', 'shot', undefined, 'r1'],
  ]);
});

test('wait for an in-flight take change, then bind the turn to its returned version', async (t) => {
  const { store, api } = await loadUi(t);
  const canvas = { id: 'a', revision: 'r0' };
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': canvas },
    refreshProjectAssets: async () => {}, pushToast: () => {},
  });
  const calls: string[] = [];
  const taking = Promise.withResolvers<void>();
  api.saveCanvas = async () => ({ ...canvas, revision: 'r1' });
  api.selectNodeTake = async (...args: string[]) => {
    calls.push('take ' + args[4]);
    await taking.promise;
    return { canvas: { ...canvas, revision: 'r2' } };
  };
  api.getCanvas = async () => ({ ...canvas, revision: 'r2' });
  api.sendAgentMessage = async (_: string, _sid: string, body: { expectedRevision: string }) => {
    calls.push('send ' + body.expectedRevision);
    return {};
  };
  const { saveActiveCanvas, sendAgentMessage, selectNodeTake } = store.getState();
  await saveActiveCanvas();
  const change = selectNodeTake('shot', 2);
  const sent = sendAgentMessage('p', 's', { canvasId: 'a', content: 'Use this take' });
  await new Promise(resolve => setImmediate(resolve));
  taking.resolve();
  await Promise.all([change, sent]);
  assert.deepEqual(calls, ['take r1', 'send r2']);
});


test('Super Agent preserves the saved target, explicit choices and follow-up fields on turn and queue', async (t) => {
  const { store, api, ApiError } = await loadUi(t);
  const canvas = { id: 'a', revision: 'r0' };
  const session = { id: 's', projectId: 'p', messages: [], state: 'running' };
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': canvas },
    sessions: { p: [session] }, refreshProjectAssets: async () => {}, pushToast: () => {},
  });
  const turn = {
    canvasId: 'a', selectedNodeIds: ['shot'], content: ' Edit this shot. ', agentId: 'codex',
    modelId: 'model', reasoning: 'high', mode: 'auto', permissionMode: 'on-request', followUpMode: 'queue',
    choiceCardResponse: { cardId: 'card', selections: { style: ['film'] } },
    explicitSettings: { executionScope: 'selected', requiredProviderId: 'atlascloud' },
  };
  const calls: unknown[] = [];
  api.saveCanvas = async () => ({ ...canvas, revision: 'r1' });
  api.startAgentTurn = async (_: string, sid: string, body: unknown) => {
    calls.push([sid, body]);
    return { session, queued: true };
  };
  api.enqueueAgentMessage = async (_: string, sid: string, body: unknown) => {
    calls.push([sid, body]);
    return session;
  };
  const { startAgentTurn, enqueueAgentMessage, saveActiveCanvas } = store.getState();
  await saveActiveCanvas();
  const sending = startAgentTurn('p', 's', turn);
  store.setState({ activeCanvasId: 'b' });
  assert.equal(await sending, true);
  await enqueueAgentMessage('p', 's', turn);
  assert.deepEqual(calls, Array(2).fill(['s', { ...turn, expectedRevision: 'r1' }]));
  assert.equal(store.getState().agentTasks[0].id, 's');
  api.startAgentTurn = async () => { throw new ApiError('stale', 409, { code: 'CANVAS_REVISION_CONFLICT' }); };
  api.getCanvas = async () => ({ ...canvas, revision: 'r2' });
  assert.equal(await startAgentTurn('p', 's', turn), false);
  assert.deepEqual(store.getState().rejectedTurns['["p","a","s"]'], turn);
  assert.deepEqual(store.getState().sessions.p[0].messages, []);
});

test('Super Agent retains the entire draft on server and network failures without resubmitting it', async (t) => {
  const { store, api, ApiError } = await loadUi(t);
  const session = { id: 's', projectId: 'p', messages: [] };
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': { id: 'a', revision: 'r0' } },
    sessions: { p: [session] }, pushToast: () => {}, refreshAgents: async () => {},
  });
  const turn = {
    canvasId: 'a', content: '  Keep this framing.  ', selectedNodeIds: ['shot'], agentId: 'codex',
    modelId: 'test', mode: 'auto', permissionMode: 'on-request', followUpMode: 'queue',
    mentions: [{ kind: 'node', id: 'shot', label: 'Shot' }], attachments: [{ relativePath: 'assets/ref.png' }],
    explicitSettings: { modelId: 'test', executionScope: 'selected', requiredProviderId: 'atlascloud' },
  };
  for (const failure of [new ApiError('Unavailable', 503), new TypeError('Failed to fetch')]) {
    let attempts = 0;
    api.startAgentTurn = async () => { attempts++; throw failure; };
    store.setState({ rejectedTurns: {} });
    assert.equal(await store.getState().startAgentTurn('p', 's', turn), false);
    assert.deepEqual(store.getState().rejectedTurns, { '["p","a","s"]': turn });
    assert.deepEqual(store.getState().sessions.p[0].messages, []);
    assert.equal(attempts, 1);
  }
});

test('declining provider setup or editing while signing in restores the original turn without replay', async (t) => {
  const { store, api } = await loadUi(t);
  const canvas = { id: 'a', revision: 'r0' };
  const turn = {
    canvasId: 'a', content: 'Use my selection', agentId: 'opentv-native', mode: 'auto',
    modelId: 'model', selectedNodeIds: ['shot'], explicitSettings: { executionScope: 'selected' },
  };
  let count = 0;
  api.startAgentTurn = async () => { count++; return {}; };
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': canvas }, pushToast: () => {},
    providers: [{ enabled: true, kind: 'atlascloud', id: 'atlascloud' }],
    accountStatus: { signedIn: false }, bootstrapped: true,
  });
  const { startAgentTurn, closeModal, sendAgentMessage } = store.getState();
  await startAgentTurn('p', 's', turn);
  const pending = store.getState().modal.pendingAction;
  assert.equal(pending.delivery, 'turn');
  assert.equal(pending.revision, 'r0');
  assert.deepEqual(pending.payload, turn);
  closeModal();
  assert.deepEqual(store.getState().rejectedTurns['["p","a","s"]'], turn);
  store.setState({ rejectedTurns: {}, accountStatus: { signedIn: true } });
  api.saveCanvas = async () => ({ ...canvas, revision: 'r1' });
  await store.getState().saveActiveCanvas();
  assert.equal(await sendAgentMessage('p', 's', pending.payload, pending.delivery, pending.revision), false);
  assert.equal(count, 0);
  assert.deepEqual(store.getState().rejectedTurns['["p","a","s"]'], turn);
});

test('Super Agent completion refreshes never replace a newer local canvas draft', async (t) => {
  const { store, api } = await loadUi(t);
  const canvas = { id: 'a', revision: 'r0' };
  const draft = { ...canvas, name: 'My edits' };
  const response = Promise.withResolvers<unknown>();
  api.getCanvas = () => response.promise;
  store.setState({
    activeProjectId: 'p', activeCanvasId: 'a', canvases: { 'p:a': canvas },
    refreshProjectAssets: async () => {}, loadSessions: async () => {},
  });
  const { handleAppEvent } = store.getState();
  const session = { id: 's', projectId: 'p', canvasId: 'a', messages: [], state: 'idle' };
  handleAppEvent({ type: 'agent:done', projectId: 'p', sessionId: 's', canvasId: 'a' });
  handleAppEvent({ type: 'agent:session', projectId: 'p', payload: { session } });
  store.setState({ canvases: { 'p:a': draft } });
  response.resolve({ ...canvas, revision: 'r1' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.getState().canvases['p:a'], draft);
});
