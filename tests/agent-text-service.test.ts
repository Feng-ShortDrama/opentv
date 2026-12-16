import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentRuntime } from '../server/agents/runtime.ts';
import { currentTextTarget, describeTextTarget } from '../server/agents/text-target.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { ProviderService } from '../server/providers/store.ts';

test('a new recipient cannot inherit a native conversation, even at the same model and provider ID', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'otv-text-service-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const config = path.join(dir, 'config.json');
  const providers = new ProviderService(config);
  const store = new ProjectStore(path.join(dir, 'projects'));
  const { project, canvas } = await store.createProject({ name: 'private-project' });
  const runtime = new AgentRuntime({ projectStore: store, providers });
  const model = 'test-text';
  const modelId = 'byok:custom:' + model;
  const configure = (endpoint: string, apiKey: string, enabled = true) => writeFile(config, JSON.stringify({
    providers: [
      { id: 'opendesign-account', kind: 'opendesign-account', enabled: false },
      { id: 'atlascloud', kind: 'atlascloud', enabled: true, baseUrl: 'http://localhost/media', apiKey: 'media' },
      { id: 'custom', kind: 'openai-compatible', enabled, baseUrl: 'http://localhost/' + endpoint, apiKey, defaultTextModel: model },
    ],
  }));
  const calls: { path: string; body: { messages: { role: string; content: string }[]; tools?: unknown } }[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = new URL(input instanceof Request ? input.url : input.toString()).pathname;
    if (init?.method !== 'POST') return Response.json({ data: route.startsWith('/media') ? [] : [{ id: model }] });
    const body = JSON.parse(String(init.body));
    calls.push({ path: route, body });
    const reply = JSON.stringify(body.messages).includes('one-use') ? 'echo one-use' : 'ok';
    const choices = [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: 'stop' }];
    return new Response('data: ' + JSON.stringify({ id: 'chat', model, choices }) + '\n\ndata: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const send = (id: string, content: string, singleReference?: string) =>
    runtime.sendMessage(project.id, id, { content, singleReference, modelId });
  const route = { providerId: 'custom', baseUrl: 'http://localhost/private-A/', apiKey: 'secret-A' };
  await configure('private-A', route.apiKey);
  const old = await runtime.createSession(project.id, { modelId, canvasId: canvas.id });
  assert.deepEqual(old.textTarget, await describeTextTarget(config, route));
  const opaque = await describeTextTarget(config, { ...route, baseUrl: route.baseUrl + '?key=do-not-display' });
  assert.doesNotMatch(JSON.stringify(opaque), /private-A|secret-A|do-not-display/);
  assert.equal((await send(old.id, 'old history')).messages.at(-1)?.content, 'ok');
  assert.equal(calls[0].path, '/private-A/chat/completions');
  const draft = { content: 'old draft', mentions: [{ id: 'node-id', label: 'node', kind: 'node' as const, value: 'old-node' }] };
  await runtime.updateSession(project.id, old.id, { localDraft: draft });
  await configure('private-B', route.apiKey);
  const target = await currentTextTarget(providers, route.providerId);
  assert.ok(target);
  assert.notEqual(old.textTarget?.endpointId, target.endpointId);
  assert.equal(old.textTarget?.accountAlias, target.accountAlias);
  await assert.rejects(send(old.id, 'do not send to B'), /Select the new model/);
  await runtime.compactSession(project.id, old.id);
  await configure('private-A', 'secret-B');
  const changed = await currentTextTarget(providers, route.providerId);
  assert.equal(changed?.endpointId, old.textTarget?.endpointId);
  assert.notEqual(changed?.accountAlias, old.textTarget?.accountAlias);
  await assert.rejects(send(old.id, 'do not send to another account'), /Select the new model/);
  await configure('private-A', route.apiKey, false);
  await assert.rejects(send(old.id, 'disabled'), /Select the new model/);
  await configure('private-B', route.apiKey);
  await assert.rejects(runtime.createSession(project.id, { modelId, textOnlyTarget: old.textTarget?.id }), /Select the new model/);
  const fresh = await runtime.createSession(project.id, { modelId, textOnlyTarget: target.id, returnSessionId: old.id });
  assert.ok(fresh.textOnly);
  assert.equal(calls.length, 1);
  await assert.rejects(runtime.sendMessage(project.id, fresh.id, { content: 'leak', selectedNodeIds: ['old-node'] }), /Select the new model/);
  await assert.rejects(runtime.sendMessage(project.id, fresh.id, { content: 'leak', mentions: draft.mentions }), /Select the new model/);
  assert.equal((await send(fresh.id, 'first')).messages.at(-1)?.content, 'ok');
  assert.equal((await send(fresh.id, 'second', 'one-use')).messages.at(-1)?.content, 'echo one-use');
  await runtime.compactSession(project.id, fresh.id);
  assert.equal((await send(fresh.id, 'opentv_get_canvas')).messages.at(-1)?.content, 'ok');
  assert.equal(calls.length, 4);
  for (const request of calls.slice(1)) {
    assert.equal(request.path, '/private-B/chat/completions');
    assert.equal(request.body.tools, undefined);
    assert.doesNotMatch(JSON.stringify(request.body), /old history|old draft|old-node|private-project/);
  }
  assert.deepEqual(calls.slice(1).map(req => req.body.messages.map(m => m.content)), [
    ['first'], ['first', 'ok', 'second', 'one-use'], ['first', 'ok', 'second', 'opentv_get_canvas'],
  ]);
  const reopened = new AgentRuntime({ projectStore: store, providers });
  assert.deepEqual((await reopened.getSession(project.id, old.id))?.localDraft, draft);
  assert.equal((await reopened.getSession(project.id, fresh.id))?.textOnly, true);
});

test('account reauthorization keeps the recipient but never accepts a stale runtime credential', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'otv-renew-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const providers = new ProviderService(path.join(dir, 'config.json'));
  const providerId = 'opendesign-account';
  let owner = 'A';
  let runtimeKey = 'original-key';
  const workspaceId = 'studio-one';
  const linkBaseUrl = 'https://test.invalid';
  t.mock.method(providers, 'listProviders', async () => [{ id: providerId, enabled: true, kind: providerId }]);
  t.mock.method(providers, 'getAgentSessionIdentity', async () => ({ owner, login: runtimeKey }));
  t.mock.method(providers, 'getAgentLinkProfile', async () => ({ runtimeKey, linkBaseUrl, workspaceId }));
  const route = { providerId, baseUrl: linkBaseUrl + '/v1', workspaceId, apiKey: runtimeKey };
  const original = await currentTextTarget(providers, providerId, route);
  assert.ok(original);
  runtimeKey = 'renewed-key';
  assert.equal(await currentTextTarget(providers, providerId, route), null);
  const resumed = { ...route, apiKey: runtimeKey };
  assert.deepEqual(await currentTextTarget(providers, providerId, resumed), original);
  assert.equal(await currentTextTarget(providers, providerId, { ...resumed, workspaceId: 'studio-two' }), null);
  owner = 'B';
  assert.notEqual((await currentTextTarget(providers, providerId, resumed))?.id, original.id);
});
