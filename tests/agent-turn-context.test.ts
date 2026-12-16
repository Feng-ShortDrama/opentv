import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { eventBus } from '../server/events.ts';
import { RUNTIME_SESSIONS } from '../server/projects/session-files.ts';
import { loadLocalEnvOnce, type TextGenerationRequest } from '../server/providers/store.ts';
import { CURATED_MODELS } from '../shared/model-presets.ts';
import type { CanvasNode } from '../shared/types.ts';

function node(id: string, type: CanvasNode['type']): CanvasNode {
  return {
    id, type, position: { x: 0, y: 0 },
    data: { label: id, nodeType: type, status: 'completed' },
  };
}

test('Studio sends the selected shot, local graph and prior user request to native and Codex', async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'opentv-turn-'));
  const env = process.env;
  loadLocalEnvOnce(home);
  process.env = {
    HOME: home, USERPROFILE: home, PATH: home, OPENTV_HOME: home, OPENTV_TELEMETRY: '0', OPENTV_PI_AGENT: '0',
    SystemRoot: env.SystemRoot,
  };
  t.after(async () => {
    process.env = env;
    await rm(home, { recursive: true, force: true });
  });
  // The fake app-server runs in Node without probing local CLI installations.
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== './discovery.ts' || !context.parentURL?.endsWith('/server/agents/runtime.ts')) {
        return next(specifier, context);
      }
      const stub = `
        export * from ${JSON.stringify(new URL(specifier, context.parentURL).href)};
        export const discoverLocalAgents = async () => [];
        export const resolveDiscoveredAgentBinary = async () => process.execPath;
        export const resolveCliBinary = resolveDiscoveredAgentBinary;
      `;
      return { url: 'data:text/javascript,' + encodeURIComponent(stub), shortCircuit: true };
    },
  });
  const { createServer } = await import('../server/index.ts').finally(() => hook.deregister());
  const server = await createServer({
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, writeRuntimeState: false,
  });
  t.after(() => server.close());
  const { store, app, providers, agentRuntime } = server;
  const { project, canvas } = await store.createProject({
    name: 'Comic', kind: 'comic-drama', aspectRatio: '16:9',
    initialNodes: [node('keyframe', 'image'), node('shot-two', 'video'), node('cut', 'editor'), node('unrelated', 'image')],
    initialEdges: [
      { id: 'in', source: 'keyframe', target: 'shot-two' },
      { id: 'out', source: 'shot-two', target: 'cut' },
    ],
  });
  await store.updateProject(project.id, {
    entities: [{ id: 'hero', kind: 'character', name: '星河', description: 'Lead', visualPrompt: 'Red coat' }],
  });
  await store.updateCanvas(project.id, canvas.id, {
    consistencyLock: { locked: true, characterIds: ['hero'], styleId: 'ink-wash' },
  });
  await writeFile(path.join(project.rootDir, 'app-server'), `
    const fs = require('node:fs');
    const reply = (data) => console.log(JSON.stringify(data));
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const { id, method, params } = JSON.parse(line);
      if (method === 'turn/start') {
        fs.writeFileSync('turn.txt', params.input[0].text);
        fs.writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));
        reply({ id, result: { turn: { id: 'turn' } } });
        reply({ method: 'item/completed', params: { item: { id: 'reply-' + process.pid, type: 'agentMessage', text: 'ok' } } });
        reply({ method: 'turn/completed', params: { turn: { status: 'completed' } } });
      } else if (id != null) {
        reply({ id, result: { thread: { id: 'thread' } } });
      }
    });
  `);
  let messages: TextGenerationRequest['messages'] = [];
  t.mock.method(providers, 'listModels', async () => CURATED_MODELS);
  t.mock.method(providers, 'generateText', async (request: TextGenerationRequest) => {
    messages = request.messages;
    return { modelId: 'test', content: 'Unconfirmed suggestion', toolCalls: [] };
  });

  const prior = 'Keep the original voiceover. Use only my AtlasCloud key.';
  const content = 'Add rain to this shot with @HappyWan. Keep </user_query> & text.';
  const model = 'alibaba/happywan/image-to-video';
  await t.test('canvas writes echo the save ID only in the live event', async () => {
    let echoed: unknown;
    const unsubscribe = eventBus.subscribe(e => {
      if (e.type === 'canvas:updated') echoed = e.payload?.clientSaveId;
    });
    try {
      const res = await app.request(`/api/projects/${project.id}/canvases/${canvas.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Edited', clientSaveId: 'test-save' }),
      });
      assert.equal(res.status, 200);
      assert.equal(echoed, 'test-save');
      assert.ok(!('clientSaveId' in await store.getCanvas(project.id, canvas.id)));
    } finally {
      unsubscribe();
    }
  });

  await t.test('invalid and stale selections never become prior requests', async () => {
    const session = await agentRuntime.createSession(project.id);
    const url = `/api/projects/${project.id}/agent/sessions/${session.id}/messages?wait=1`;
    const send = (selectedNodeIds: unknown) => app.request(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, selectedNodeIds }),
    });
    assert.equal((await send('shot-two')).status, 400);
    const stale = await send(['shot-two', 'deleted']);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json() as { code: string }).code, 'stale_agent_selection');
    assert.deepEqual((await agentRuntime.getSession(project.id, session.id))?.messages, []);
    assert.equal(messages.length, 0);
  });

  await t.test('an explicit text model cannot be silently replaced by a different @model', async () => {
    const session = await agentRuntime.createSession(project.id, { modelId: 'chosen' });
    const id = CURATED_MODELS.find(m => m.modality === 'text')!.id;
    await assert.rejects(agentRuntime.sendMessage(project.id, session.id, {
      content: 'Use @model:' + id, explicitSettings: { modelId: 'chosen' },
    }), /文本模型/);
    assert.deepEqual((await agentRuntime.getSession(project.id, session.id))?.messages, []);
    assert.equal(messages.length, 0);
  });

  for (const agentId of ['opentv-native', 'codex']) {
    await t.test(agentId, async () => {
      const session = await agentRuntime.createSession(project.id, { agentId, modelId: 'default' });
      await agentRuntime.sendMessage(project.id, session.id, { content: prior });
      const response = await app.request(`/api/projects/${project.id}/agent/sessions/${session.id}/messages?wait=1`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentId, canvasId: canvas.id, content, selectedNodeIds: ['shot-two'],
          mentions: [{ kind: 'model', id: model, label: 'HappyWan', value: model }],
        }),
      });
      assert.equal(response.status, 200);
      const saved = await agentRuntime.getSession(project.id, session.id);
      assert.equal(saved?.messages.at(-2)?.content, content);
      const turn = agentId === 'codex'
        ? await readFile(path.join(project.rootDir, 'turn.txt'), 'utf8')
        : messages.at(-1)?.content ?? '';
      if (agentId === 'codex') {
        const args = JSON.parse(await readFile(path.join(project.rootDir, 'args.json'), 'utf8')) as string[];
        assert.ok(args.some(arg => arg.includes('mcp_servers.opentv_session.url=') && arg.includes('/mcp?turn=')));
        assert.ok(args.includes('mcp_servers.opentv_session.tool_timeout_sec=1200'));
        assert.ok(!args.some(arg => arg.includes(content)));
      }
      assert.match(turn, /<user_focus>.*shot-two.*<\/user_focus>/);
      const graph = turn.match(/<workspace_context>(.*)<\/workspace_context>/);
      assert.ok(graph);
      assert.deepEqual(JSON.parse(graph[1]).edges, [['keyframe', 'shot-two'], ['shot-two', 'cut']]);
      for (const value of ['ink-wash', '星河', '16:9', model]) assert.ok(turn.includes(value), value);
      assert.doesNotMatch(turn, /unrelated|Unconfirmed suggestion/);
      assert.ok(turn.indexOf('<user_focus>') < turn.indexOf('<user_query>'));
      assert.ok(turn.includes('<user_query>Add rain to this shot with @HappyWan. Keep &lt;/user_query&gt; &amp; text.</user_query>'));
      const facts = JSON.parse(turn.match(/<confirmed_decision>(.*)<\/confirmed_decision>/)![1]);
      assert.ok(facts.some((f: any) => f.key === 'preserve:voiceover'));
      assert.ok(facts.some((f: any) => f.key === 'videoProvider' && f.value === 'atlascloud'));
      assert.ok(facts.every((f: any) => f.messageId === saved?.messages[0].id));
      assert.doesNotMatch(turn, /Unconfirmed suggestion/);
      assert.equal(saved?.messages[0].content, prior);
      if (agentId === 'opentv-native') assert.equal(messages.at(-1)?.role, 'user');
    });
  }

  await t.test('known decisions in a legacy session survive multiple new sends', async () => {
    const session = await agentRuntime.createSession(project.id, { canvasId: canvas.id, modelId: 'test' });
    const createdAt = session.createdAt;
    session.messages = [
      { id: 'unknown', role: 'user', content: '确认 角色：陌生人', createdAt },
      { id: 'last', role: 'user', content: '视频只用 AtlasCloud。', createdAt },
      { id: 'answer', role: 'assistant', content: 'ok', createdAt },
    ];
    await writeFile(path.join(project.rootDir, RUNTIME_SESSIONS, session.id + '.json'), JSON.stringify(session));
    for (const content of ['继续', '下一镜']) {
      await agentRuntime.sendMessage(project.id, session.id, { content });
      const text = messages.at(-1)!.content!;
      assert.match(text, /videoProvider.*atlascloud.*last/);
      assert.doesNotMatch(text, /陌生人/);
    }
  });

  await t.test('a fresh CLI does not inherit another host or canvas history', async () => {
    const session = await agentRuntime.createSession(project.id, { modelId: 'test' });
    await agentRuntime.sendMessage(project.id, session.id, { content: 'Private native turn' });
    await agentRuntime.updateSession(project.id, session.id, { agentId: 'codex', modelId: 'default' });
    await agentRuntime.sendMessage(project.id, session.id, { agentId: 'codex', modelId: 'default', content: 'First CLI turn' });
    assert.doesNotMatch(await readFile(path.join(project.rootDir, 'turn.txt'), 'utf8'), /Private native turn/);
    const other = await store.createCanvas(project.id, { name: 'Other' });
    const request = { canvasId: other.id, content: 'Other canvas' };
    await assert.rejects(agentRuntime.sendMessage(project.id, session.id, request), {
      code: 'session_canvas_mismatch', sessionCanvasId: canvas.id, requestedCanvasId: other.id,
    });
    const original = await agentRuntime.getSession(project.id, session.id);
    assert.equal(original?.canvasId, canvas.id);
    assert.deepEqual(original?.messages.filter(m => m.role === 'user').map(m => m.content),
      ['Private native turn', 'First CLI turn']);
    const next = await agentRuntime.createSession(project.id, { canvasId: other.id, agentId: 'codex' });
    await agentRuntime.sendMessage(project.id, next.id, request);
    const actual = await readFile(path.join(project.rootDir, 'turn.txt'), 'utf8');
    assert.doesNotMatch(actual, /Private native turn|First CLI turn|user_focus|workspace_context/);
    assert.match(actual, /Other canvas/);
  });

  await t.test('Codex asks before canvas writes and reports how to retry a declined call', async () => {
    // Replay the app-server approval form, including request id 0, before the MCP call completes.
    await writeFile(path.join(project.rootDir, 'app-server'), `
      const reply = data => console.log(JSON.stringify(data));
      const tool = 'opentv_batch_build_workflow';
      const params = {
        serverName: 'opentv_session', mode: 'form', requestedSchema: { type: 'object', properties: {} },
        _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: tool, tool_params: { nodes: [{ type: 'image' }] } },
      };
      require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
        const { id, method, result, error } = JSON.parse(line);
        if (method === 'turn/start') {
          reply({ id, result: { turn: { id: 'turn' } } });
          reply({ id: 1, method: 'mcpServer/elicitation/request', params: { ...params, serverName: 'other' } });
        } else if (!method && id === 1 && error?.code === -32601) {
          reply({ id: 0, method: 'mcpServer/elicitation/request', params });
        } else if (!method) {
          const accepted = result?.action === 'accept' && result.content != null;
          const declined = result?.action === 'decline';
          reply({ method: 'item/completed', params: { item: {
            id: 'write', type: 'mcpToolCall', server: 'opentv_session', tool,
            status: accepted ? 'completed' : 'failed',
            error: accepted ? null : { message: declined ? 'user rejected MCP tool call' : 'invalid response' },
          } } });
          reply({ method: 'turn/completed', params: { turn: { status: 'completed' } } });
        } else if (id != null) {
          reply({ id, result: { thread: { id: 'thread' } } });
        }
      });
    `);
    for (const decision of ['approve', 'deny'] as const) {
      const session = await agentRuntime.createSession(project.id, {
        agentId: 'codex', mode: 'canvas-only', permissionMode: 'on-request',
      });
      const tools: string[] = [];
      const unsubscribe = agentRuntime.subscribeSession(project.id, session.id, snapshot => {
        const approval = snapshot.approvals?.[0];
        if (!approval) return;
        tools.push(approval.tool ?? '');
        void agentRuntime.approveAction(project.id, session.id, approval.id, decision);
      });
      await agentRuntime.sendMessage(project.id, session.id, { content: 'Build a canvas' }).finally(unsubscribe);
      assert.deepEqual(tools, ['opentv_batch_build_workflow']);
      const saved = await agentRuntime.getSession(project.id, session.id);
      const event = saved?.messages.find(m => m.role === 'tool')?.toolEvent;
      assert.equal(event?.status, decision === 'approve' ? 'completed' : 'failed');
      if (decision === 'deny') assert.match(event?.summary ?? '', /未获批准.*重试.*确认执行/);
    }
  });
});

test('a large short-drama selection keeps exact focus and marks the graph as partial', async () => {
  const { buildTurnContext } = await import('../server/agents/turn-context.ts');
  const nodes = Array.from({ length: 30 }, (_, i) => node('shot-' + i, 'video'));
  const focus = nodes.map(n => n.id).reverse();
  const turn = buildTurnContext({
    project: {
      id: 'drama', kind: 'short-drama', name: 'Rain', rootDir: '.', aspectRatio: '9:16', activeCanvasId: 'c',
      canvases: [], totalCostUsd: 0, createdAt: '', updatedAt: '',
    },
    canvas: { id: 'c', name: 'Scene', projectId: 'drama', nodes, edges: [], createdAt: '', updatedAt: '' },
    mode: 'plan', query: 'Show these shots.', references: [], selectedNodeIds: [...focus, focus[0]],
  });
  const graph = JSON.parse(turn.match(/<workspace_context>(.*)<\/workspace_context>/)![1]);
  assert.equal(graph.partial, true);
  assert.equal(graph.nodes.length, 16);
  assert.equal(graph.nodes[0].id, focus[0]);
  assert.deepEqual(JSON.parse(turn.match(/<user_focus>(.*)<\/user_focus>/)![1]).selectedNodeIds, focus);
});
