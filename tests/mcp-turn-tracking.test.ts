import { instrumentTool, mcpClientApp } from '../server/mcp/tool-tracking.ts';
import { withRemakeRequest, trackRemakeText } from '../server/remake/text-tracking.ts';
import { nodeAttempts } from './helpers/generation-events.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { it, type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../server/index.ts';
import { callOpenTvMcpTool, createOpenTvMcpServer, createDefaultMcpDeps } from '../server/mcp/tools.ts';
import type { TextGenerationRequest } from '../server/providers/store.ts';
import { toTrackingWorkId } from '../shared/tracking-config.ts';
import { startMockCollector } from './helpers/tracking-collector.ts';

it('recognizes declared MCP aliases without collecting arbitrary client names', () => {
  for (const [name, expected] of [
    ['codex_cli_rs', 'codex'], ['codex-mcp-client', 'codex'], ['Codex_Desktop', 'codex'],
    ['cursor-vscode', 'cursor'], ['cursor-agent', 'cursor'], ['dsh-mcp-client', 'dsh'],
    ['dsh-mcp-probe', 'dsh'], ['deepseek-harness', 'dsh'], ['google-gemini-cli', 'gemini'],
    ['gemini-cli', 'gemini'], ['Codex_private_workspace', 'other'], ['', 'none'],
  ]) assert.equal(mcpClientApp(name), expected);
});

async function nativeTurnFixture(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'opentv-turn-billing-'));
  const collector = await startMockCollector();
  const handle = await createServer({
    projectsDir: path.join(dir, 'projects'), configPath: path.join(dir, 'config.json'),
    templatesPath: path.join(dir, 'templates.json'), enableWatcher: false,
    tracking: { spmA: 99, endpoint: collector.url, environment: 'test', forceAllowInTests: true },
  });
  t.after(async () => {
    await handle.close();
    await collector.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { agentRuntime, providers, tracker, store } = handle;
  const { url } = await handle.listen(0, '127.0.0.1');
  const { project } = await store.createProject({ name: 'Billing', kind: 'short-drama', aspectRatio: '9:16' });
  const baseUrl = 'https://provider.invalid/v1';
  const apiKey = randomUUID();
  t.mock.method(providers, 'listModels', async () => []);
  t.mock.method(providers, 'listProviders', async () => [
    { id: 'opendesign-account', kind: 'opendesign-account', enabled: true },
    { id: 'private-provider', kind: 'openai-compatible', enabled: true, baseUrl },
  ]);
  t.mock.method(providers, 'getAgentSessionIdentity', async () => ({ owner: 'test-owner' }));
  t.mock.method(providers, 'getAgentLinkProfile', async () => ({ linkBaseUrl: baseUrl, runtimeKey: apiKey }));
  t.mock.method(providers, 'getAgentProviderApiKey', async () => apiKey);
  let providerId = 'opendesign-account';
  t.mock.method(providers, 'generateText', async (request: TextGenerationRequest) => {
    await request.authorizeText!({ providerId, baseUrl, apiKey });
    return { content: 'ok', modelId: 'bare-model' };
  });
  const nativeSession = await agentRuntime.createSession(project.id, { modelId: 'bare-model', mode: 'plan' });
  await agentRuntime.executeNativeTool(nativeSession, 'get_project_snapshot', {});
  await tracker.flush();
  const calls = collector.events.filter(e => e.event === 'tool_call_finished');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].properties?.tool_name, 'get_project_snapshot');
  assert.equal(calls[0].properties?.transport, 'in_process');
  assert.equal(calls[0].properties?.caller, 'agent');
  assert.ok(calls[0].properties?.tool_call_id);
  return async (id: string) => {
    providerId = id;
    const session = await agentRuntime.createSession(project.id, { modelId: 'bare-model', mode: 'plan' });
    assert.equal(session.textTarget, undefined);
    const response = await fetch(`${url}/api/projects/${project.id}/agent/sessions/${session.id}/messages?wait=1`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'hello' }),
    });
    assert.equal(response.status, 200);
    assert.equal((await agentRuntime.getSession(project.id, session.id))?.textTarget?.providerId, id);
    await tracker.flush();
    const turns = collector.events.filter(e => e.event === 'turn_finished' && e.properties?.chat_id === session.id);
    assert.doesNotMatch(JSON.stringify(collector.events), /private-provider|provider\.invalid/);
    return turns;
  };
}

it('attributes bare native model IDs to the actual bound text target', async t => {
  const env = t.mock.property(process, 'env');
  env.env = { ...env.env, OPENTV_PI_AGENT: '0' };
  const run = await nativeTurnFixture(t);
  for (const [id, expected] of [['opendesign-account', 'platform'], ['private-provider', 'byok']]) {
    const turns = await run(id);
    assert.equal(turns.length, 1);
    assert.equal(turns[0].properties?.outcome, 'success');
    assert.equal(turns[0].properties?.billing_route, expected);
  }
});

it('attributes MCP clients per handshake and links only trusted Studio turns and anonymous projects', async t => {
  const collector = await startMockCollector();
  const dir = await mkdtemp(path.join(tmpdir(), 'opentv-clients-'));
  const projectsRoot = path.join(dir, 'projects');
  const configPath = path.join(dir, 'config.json');
  const handle = await createServer({
    projectsDir: projectsRoot, configPath, enableWatcher: false,
    tracking: { spmA: 99, endpoint: collector.url, environment: 'test', batchSize: 1, forceAllowInTests: true },
  });
  t.after(async () => {
    await handle.close();
    await collector.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { url } = await handle.listen(0, '127.0.0.1');
  const rpc = (method: string, params: unknown, session?: string) => fetch(url + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(session ? { 'Mcp-Session-Id': session } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const init = async (name: string) => (await rpc('initialize', { clientInfo: { name } })).headers.get('mcp-session-id')!;
  const cli = await init('opentv-cli');
  const cursor = await init('Cursor');
  const other = await init('PRIVATE_CLIENT');
  const privateId = 'C:/PRIVATE_CLIENT/项目 folder';
  for (const session of [cursor, other, undefined]) {
    await rpc('tools/call', { name: 'opentv_open_project', arguments: { projectId: privateId, chatId: 'FORGED' } }, session);
  }
  await rpc('tools/call', { name: 'opentv_list_jobs', arguments: {} }, cli);
  const deps = createDefaultMcpDeps({ projectsRoot, configPath, tracker: handle.tracker, transport: 'stdio' });
  const scopes = ['opentv_adapt_analyze', 'opentv_adapt_draft_script'].map(name => instrumentTool(deps, name).trackingContext!);
  await Promise.all(scopes.map((ctx, i) => withRemakeRequest(handle.tracker, ctx, async () => {
    await Promise.resolve();
    if (i) await assert.rejects(trackRemakeText('opendesign:test', async () => { throw new Error('failed'); }));
    await trackRemakeText('opendesign:test', async () => true);
  })));
  await handle.tracker.flush();
  const attempts = await nodeAttempts(collector.events, 'remake_text', 3);
  assert.notEqual(scopes[0].actionId, scopes[1].actionId);
  for (const [i, ctx] of scopes.entries()) {
    const rows = attempts.filter(e => e.properties?.action_id === ctx.actionId);
    assert.equal(rows.length, i + 1);
    assert.ok(rows.every(e => e.properties?.tool_call_id === ctx.tool?.id && e.properties?.tool_name === ctx.tool?.name));
  }

  const server = createOpenTvMcpServer(deps);
  const client = new Client({ name: 'codex-mcp-client', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  await client.callTool({ name: 'opentv_list_projects', arguments: {} });
  await client.readResource({ uri: 'opentv://skills/director' });
  await client.close();
  await server.close();
  await callOpenTvMcpTool('opentv_invalid', {}, {
    ...deps, transport: 'http',
    turn: { binding: { projectId: 'proj-aabbccdd' }, chatId: 'chat-1', turnId: 'turn-1' } as NonNullable<typeof deps.turn>,
  });
  await handle.tracker.flush();
  const calls = collector.events.filter(e => e.event === 'tool_call_finished').map(e => e.properties!);
  const [command] = calls.splice(3, 1);
  assert.partialDeepStrictEqual(command, {
    client_app: 'opentv-cli', caller: 'cli', surface: 'cli', transport: 'http', tool_purpose: 'status_read',
  });
  assert.deepEqual(calls.map(c => c.client_app), ['cursor', 'other', 'none', 'codex', 'none']);
  for (const call of calls.slice(0, 3)) {
    assert.equal(call.work_id, toTrackingWorkId(privateId));
    assert.equal(call.chat_id, 'none');
    assert.equal(call.turn_id, 'none');
  }
  const read = collector.events.find(e => e.event === 'skill_resource_read');
  assert.equal(read?.properties?.skill_id, 'opentv-director');
  assert.equal(read?.properties?.client_app, 'codex');
  assert.ok(calls.every(c => c.tool_call_id));
  assert.equal(new Set(calls.map(c => c.tool_call_id)).size, calls.length);
  assert.equal(calls[3].transport, 'stdio');
  assert.equal(calls[3].work_id, 'none');
  assert.deepEqual([calls[4].work_id, calls[4].chat_id, calls[4].turn_id], ['proj-aabbccdd', 'chat-1', 'turn-1']);
  assert.doesNotMatch(JSON.stringify(calls), /PRIVATE_CLIENT|FORGED/);
});
