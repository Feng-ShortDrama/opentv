import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { setImmediate as nextTask } from 'node:timers/promises';
import test from 'node:test';
import { consumeFirstTurn, prepareFirstTurn, previewDirectorFunding } from '../server/agents/director-funding.ts';
import { fundingFixture } from './director-funding-fixture.ts';

const modelId = 'opendesign:director';

for (const [balance, mode, delay, blocked, budget] of [
  ['0', 'empty', 700, true, 3000],
  ['0', 'empty', 1500, true, 3000],
  [undefined, 'empty', 1500, true, 3000],
  ['0', 'timeout', 3500, false, 3000],
  ['0', 'offline', 0, false, 3000],
  ['2', 'funded', 150, false, 800],
  ['2', 'funded', 1500, false, 800],
  ['2', 'empty', 150, true, 800],
] as const) test('first turn ' + balance + ' USD, ' + mode + ' at ' + delay + ' ms', { timeout: 15000 }, async t => {
  const { handle, upstream, funding, queries } = await fundingFixture(t);
  upstream.balance = balance;
  upstream.mode = mode;
  const account = await handle.providers.getAccountStatus(true);
  assert.equal(account.billing?.balanceUsd, balance === undefined ? undefined : Number(balance));
  const release = Promise.withResolvers<void>();
  funding.hold = release.promise;
  const pending = new Map();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let settled = false;
  const attempt = prepareFirstTurn(pending, 'session', handle.providers, true, account.accountScope, modelId)
    .finally(() => { settled = true; });
  await funding.started.promise;
  if (mode !== 'offline') {
    t.mock.timers.tick(Math.min(delay, budget - 1));
    await nextTask();
    assert.equal(settled, false);
    assert.equal(pending.size, 0);
    if (delay >= budget) t.mock.timers.tick(1);
    else release.resolve();
  }
  if (delay >= budget) {
    await nextTask();
    assert.equal(settled, true);
  }
  assert.equal(await attempt, blocked);
  assert.equal(pending.has('session'), !blocked);
  assert.equal(queries.length, 1);
  release.resolve();
  t.mock.timers.reset();
});

for (const pi of [true, false]) test('empty session waits for slow shortfall, pi=' + pi, { timeout: 15000 }, async t => {
  const { handle, funding, queries } = await fundingFixture(t);
  t.mock.method(handle.providers, 'resolveModel', async (id: string) => ({
    model: { id }, provider: { kind: 'opendesign-account' },
  }));
  const release = Promise.withResolvers<void>();
  funding.hold = release.promise;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const attempt = consumeFirstTurn(new Map(), 'empty', handle.providers, modelId, pi);
  await funding.started.promise;
  t.mock.timers.tick(1500);
  release.resolve();
  assert.ok((await attempt).blocked);
  assert.equal(queries.length, 1);
  t.mock.timers.reset();
});

for (const action of ['stop', 'delete', 'model', 'logout', 'workspace', 'disconnect', 'shutdown'] as const) {
  test('cancel a pending funding request on ' + action, { timeout: 15000 }, async t => {
    const { handle, upstream, funding, url, workspaces } = await fundingFixture(t);
    const runtime = handle.agentRuntime;
    const { project, canvas } = await handle.store.createProject({ name: 'Cancellation' });
    const session = await runtime.createSession(project.id, { canvasId: canvas.id, modelId });
    const controller = new AbortController();
    const finished = Promise.withResolvers<void>();
    const start = runtime.startTurn.bind(runtime);
    t.mock.method(runtime, 'startTurn', (...args: Parameters<typeof start>) => start(...args).finally(finished.resolve));
    upstream.mode = 'timeout';
    const post = (path: string, body: object) => fetch(url + '/api/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal,
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const response = post('projects/' + project.id + '/agent/sessions/' + session.id + '/turn', { content: 'Sunrise' })
      .catch((error: Error) => error.name);
    await funding.started.promise;
    assert.equal(runtime.hasActiveTurns, true);
    switch (action) {
      case 'stop':
        assert.equal((await runtime.stopSession(project.id, session.id))?.state, 'cancelled');
        break;
      case 'delete':
        assert.ok(await runtime.deleteSession(project.id, session.id));
        break;
      case 'model':
        assert.equal((await runtime.updateSession(project.id, session.id, { modelId: 'opendesign:other' }))?.modelId, 'opendesign:other');
        break;
      case 'logout':
        t.mock.method(handle.providers, 'logoutAccount', async () => ({ signedIn: false }));
        assert.equal((await post('account/logout', {})).status, 200);
        break;
      case 'workspace':
        workspaces.push({ ...workspaces[0], workspaceId: 'other', isDefault: false });
        assert.equal((await post('account/workspace', { workspaceId: 'other' })).status, 200);
        break;
      case 'disconnect':
        controller.abort();
        break;
      case 'shutdown':
        await handle.close();
        break;
    }
    await finished.promise;
    await funding.closed.promise;
    const result = await response;
    if (action === 'disconnect') assert.equal(result, 'AbortError');
    else assert.equal(typeof result === 'string' ? result : result.status, 409);
    t.mock.timers.tick(5000);
    assert.equal(runtime.hasActiveTurns, false);
    assert.equal(upstream.completions, 0);
    t.mock.timers.reset();
  });
}

test('cancel creation without a handoff and remove the listener even when lookup never settles', async t => {
  const { handle, upstream } = await fundingFixture(t);
  const controller = new AbortController();
  const pending = new Map();
  t.mock.method(handle.providers, 'getAgentLinkProfile', () => new Promise(() => {}));
  const attempt = prepareFirstTurn(pending, 'new', handle.providers, true, undefined, modelId, controller.signal);
  controller.abort();
  await assert.rejects(attempt, { name: 'AbortError' });
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  assert.equal(pending.size, 0);
  assert.equal(upstream.completions, 0);
});

test('a cloud 402 retires the funded hint for the next admission', { timeout: 30000 }, async t => {
  const { handle, upstream, funding } = await fundingFixture(t);
  upstream.balance = '2';
  await handle.providers.getAccountStatus(true);
  const { project, canvas } = await handle.store.createProject({ name: 'Last credit' });
  const session = await handle.agentRuntime.createSession(project.id, { canvasId: canvas.id, modelId });
  upstream.mode = 'late';
  await assert.rejects(handle.agentRuntime.sendMessage(project.id, session.id, { content: 'Sunrise' }), {
    code: 'insufficient_balance', linkStatus: 402,
  });
  assert.equal(upstream.completions, 1);
  upstream.mode = 'empty';
  const release = Promise.withResolvers<void>();
  funding.hold = release.promise;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signal = new AbortController().signal;
  const attempt = previewDirectorFunding(handle.providers, true, modelId, true, undefined, signal);
  await funding.started.promise;
  t.mock.timers.tick(1500);
  release.resolve();
  assert.ok((await attempt).blocked);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
  t.mock.timers.reset();
});

for (const event of ['disconnect', 'account change', 'shutdown']) {
  test('cancel new session creation on ' + event, { timeout: 15000 }, async t => {
    const { handle, funding, upstream } = await fundingFixture(t);
    const { project, canvas } = await handle.store.createProject({ name: 'New session' });
    const runtime = handle.agentRuntime;
    const controller = new AbortController();
    upstream.mode = 'timeout';
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const attempt = runtime.createSession(project.id, {
      modelId, canvasId: canvas.id, firstTurn: { models: '' },
    }, undefined, controller.signal);
    const rejected = assert.rejects(attempt);
    await funding.started.promise;
    if (event === 'disconnect') controller.abort();
    else if (event === 'account change') runtime.invalidateAccountTurns();
    else await runtime.close();
    await rejected;
    await funding.closed.promise;
    t.mock.timers.tick(5000);
    assert.deepEqual(await runtime.listSessions(project.id), []);
    assert.equal(runtime.hasActiveTurns, false);
    assert.equal(upstream.completions, 0);
    t.mock.timers.reset();
  });
}
