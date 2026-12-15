import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AppEvent } from '../shared/types.ts';

test('embedded OpenTV agent with loopback Link', { timeout: 45000 }, async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'opentv-pi-'));
  const env = { ...process.env };
  const amr = path.join(home, '.amr');
  Object.assign(process.env, {
    HOME: home, USERPROFILE: home, AMR_HOME: amr, LOCALAPPDATA: home, XDG_CONFIG_HOME: home,
    OPENTV_TELEMETRY: '0',
  });
  for (const key of ['OPENTV_PI_AGENT', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY',
    'DEEPSEEK_API_KEY', 'OPENAI_COMPATIBLE_BASE_URL', 'PI_CODING_AGENT_DIR']) delete process.env[key];
  t.after(async () => {
    process.env = env;
    await rm(home, { recursive: true, force: true });
  });
  const { createServer } = await import('../server/index.ts');
  const { eventBus } = await import('../server/events.ts');
  const { createVelaModelSource } = await import('../server/agents/pi-models.ts');
  const requests: Array<{
    model: string; stream: boolean; tools: { function: { name: string } }[];
    messages: { role: string; content: string }[];
  }> = [];
  let pending = Promise.withResolvers<void>();
  let authorized = true;
  const link = httpServer(async (req, res) => {
    authorized &&= Boolean(req.headers.authorization);
    if (req.url === '/v1/models') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ data: [
        { id: 'disabled', enabled: false }, { id: 'gpt-4o' },
        { id: 'director', default: true, context_length: 64000, max_completion_tokens: 8000,
          supports_reasoning: true, architecture: { input_modalities: ['image', 'text'] } },
      ] }));
    }
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push(body);
    const last = body.messages.at(-1);
    const input = last.role === 'user' ? last.content[0]?.text ?? last.content : '';
    if (input === 'pay') {
      res.writeHead(402, { 'Content-Type': 'application/json', 'x-should-retry': 'false' });
      return res.end(JSON.stringify({ error: {
        code: 'insufficient_balance', message: 'private response',
        details: { reset_at: 1800000000, recharge_url: 'https://example.org/recharge' },
      } }));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (delta: unknown, finish_reason: string | null = null) => res.write(
      'data: ' + JSON.stringify({ id: 'test', model: body.model, object: 'chat.completion.chunk',
        choices: [{ index: 0, delta, finish_reason }] }) + '\n\n',
    );
    send({ role: 'assistant', reasoning_content: 'thinking' });
    if (input === 'hang') {
      pending.resolve();
      return;
    }
    if (input === 'create' || input === 'delete') {
      send({ content: 'starting ' });
      const create = input === 'create';
      send({ tool_calls: [{ id: 'tool1', index: 0, type: 'function', function: {
        name: create ? 'opentv_add_node' : 'opentv_delete_node',
        arguments: JSON.stringify(create ? { id: 'scene', type: 'text', label: 'Scene' } : { nodeId: 'scene' }),
      } }] });
      send({}, 'tool_calls');
    } else {
      send({ content: 'finished' });
      send({}, 'stop');
    }
    res.end('data: [DONE]\n\n');
  });
  link.listen(0, '127.0.0.1');
  await once(link, 'listening');
  t.after(() => { link.closeAllConnections(); link.close(); });
  const address = link.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/v1';
  await mkdir(amr);
  const login = (signedIn: boolean) => writeFile(path.join(amr, 'config.json'), JSON.stringify({
    profiles: { prod: { controlKey: 'fixture-only', runtimeKey: signedIn ? 'fixture-runtime' : undefined, linkUrl: url } },
  }));
  await login(true);
  const handle = await createServer({
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false,
  });
  t.after(() => handle.close());
  const { project, canvas } = await handle.store.createProject({ name: 'pi' });
  const session = await handle.agentRuntime.createSession(project.id);
  const { url: origin } = await handle.listen(0, '127.0.0.1');
  const base = origin + '/api/projects/' + project.id + '/agent/sessions/' + session.id + '/';
  const post = (route: string, body: object = {}, signal?: AbortSignal) => fetch(base + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  const events: AppEvent[] = [];
  t.after(eventBus.subscribe((event) => events.push(event)));
  const next = (type: string) => new Promise<AppEvent>((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error('Expected ' + type + ', got ' + events.map((e) => e.type).join(', ')));
    }, 8000);
    const unsubscribe = eventBus.subscribe((event) => {
      if (event.type !== type && event.type !== 'agent:error') return;
      clearTimeout(timer);
      unsubscribe();
      if (event.type === type) resolve(event);
      else reject(new Error(String(event.payload?.error)));
    });
  });

  await t.test('metadata, streaming, tool write, terminal event and history', async () => {
    const source = createVelaModelSource();
    assert.equal(await source.baseUrl(), url);
    const models = await source.listModels();
    assert.equal(models.length, 2);
    assert.ok(models[0].contextWindow! > 32768);
    assert.deepEqual(models[1], {
      id: 'director', name: 'director', contextWindow: 64000, maxTokens: 8000,
      reasoning: true, input: ['text', 'image'], isDefault: true,
    });
    await writeFile(path.join(project.rootDir, 'AGENTS.md'), 'UNTRUSTED_PROJECT_INSTRUCTION');
    const done = next('agent:done');
    const response = await post('messages', { content: 'create' });
    assert.equal(response.status, 202);
    const receipt = await response.json();
    assert.equal(receipt.sessionId, session.id);
    assert.equal((await done).payload?.messageId, receipt.messageId);
    assert.ok(authorized);
    assert.equal(requests[0].model, 'director');
    assert.equal(requests[0].stream, true);
    assert.ok(requests[0].tools.every((tool) => tool.function.name.startsWith('opentv_')));
    assert.match(JSON.stringify(requests[0].messages), /OpenTV Director Skill/);
    assert.doesNotMatch(JSON.stringify(requests[0].messages), /UNTRUSTED_PROJECT_INSTRUCTION/);
    assert.ok(events.some((e) => e.type === 'agent:thinking'));
    assert.ok(events.some((e) => e.type === 'agent:delta'));
    assert.ok(events.some((e) => e.type === 'agent:tool'));
    assert.ok(events.some((e) => e.type === 'canvas:updated'));
    const saved = await handle.agentRuntime.getSession(project.id, session.id);
    assert.equal(saved?.messages.at(-1)?.content, 'starting finished');
    assert.equal(saved?.messages.at(-1)?.toolCalls?.[0].status, 'completed');
    assert.equal((await handle.store.getCanvas(project.id, canvas.id)).nodes.length, 1);
  });

  await t.test('declined confirmation is single use', async () => {
    const confirmation = next('agent:confirm');
    const done = next('agent:done');
    await post('messages', { content: 'delete', modelId: 'opendesign:gpt-4o' });
    const requestId = (await confirmation).payload?.requestId;
    assert.equal(requests.at(-1)?.model, 'gpt-4o');
    assert.match(JSON.stringify(requests.at(-1)?.messages), /starting finished/);
    assert.equal((await post('confirm', { requestId, approved: false })).status, 200);
    assert.equal((await post('confirm', { requestId, approved: true })).status, 404);
    await done;
    assert.equal((await handle.store.getCanvas(project.id, canvas.id)).nodes.length, 1);
  });

  await t.test('timeout denies and an explicit approval executes once with a bare model id', async (t) => {
    const original = globalThis.setTimeout;
    let expire: (() => void) | undefined;
    const timer = t.mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number, ...args: unknown[]) => {
      if (ms === 120_000) expire = callback;
      return original(callback, ms, ...args);
    });
    const confirmation = next('agent:confirm');
    const done = next('agent:done');
    await post('messages', { content: 'delete', modelId: 'gpt-4o' });
    const requestId = (await confirmation).payload?.requestId;
    assert.equal(requests.at(-1)?.model, 'gpt-4o');
    assert.ok(expire);
    expire();
    timer.mock.restore();
    await done;
    assert.equal((await post('confirm', { requestId, approved: true })).status, 404);
    assert.equal((await handle.store.getCanvas(project.id, canvas.id)).nodes.length, 1);
    const confirmAgain = next('agent:confirm');
    const approved = next('agent:done');
    await post('messages', { content: 'delete' });
    const secondId = (await confirmAgain).payload?.requestId;
    assert.notEqual(requestId, secondId);
    assert.equal((await post('confirm', { requestId: secondId, approved: true })).status, 200);
    await approved;
    assert.equal((await handle.store.getCanvas(project.id, canvas.id)).nodes.length, 0);
  });

  await t.test('plan hides writes and canvas-only hides execution tools', async () => {
    for (const mode of ['plan', 'canvas-only']) {
      const response = await post('messages?wait=1', { content: 'list', mode });
      assert.equal(response.status, 200);
      const names = requests.at(-1)!.tools.map((tool) => tool.function.name);
      assert.ok(names.includes('opentv_get_node'));
      assert.equal(names.includes('opentv_add_node'), mode === 'canvas-only');
      assert.ok(!names.includes('opentv_run_node'));
    }
  });

  for (const disconnect of [false, true]) {
    await t.test(disconnect ? 'disconnect' : 'abort and busy turn', async () => {
      pending = Promise.withResolvers<void>();
      const controller = new AbortController();
      const error = next('agent:error');
      const request = post(disconnect ? 'messages?wait=1' : 'messages', { content: 'hang' }, controller.signal);
      await pending.promise;
      if (disconnect) {
        controller.abort();
        await assert.rejects(request, { name: 'AbortError' });
      }
      else {
        assert.equal((await post('messages', { content: 'busy' })).status, 409);
        assert.equal((await post('abort')).status, 200);
      }
      assert.equal((await error).payload?.code, 'aborted');
      if (!disconnect) assert.equal((await request).status, 202);
    });
  }

  await t.test('402 details without retry or raw provider error', async () => {
    const before = requests.length;
    const error = next('agent:error');
    await post('messages', { content: 'pay' });
    const payload = (await error).payload;
    assert.equal(payload?.code, 'insufficient_balance');
    assert.deepEqual(payload?.details, { resetAt: 1800000000, rechargeUrl: 'https://example.org/recharge' });
    assert.doesNotMatch(JSON.stringify(payload), /private response/);
    assert.equal(requests.length, before + 1);
  });

  await t.test('missing runtime credential', async () => {
    await login(false);
    const error = next('agent:error');
    await post('messages', { content: 'offline' });
    assert.equal((await error).payload?.code, 'not_signed_in');
  });

  await t.test('BYOK when signed out and wait=1', async () => {
    await handle.agentRuntime.providers.upsertProvider({
      id: 'local', name: 'Local', enabled: true, kind: 'openai-compatible',
      apiKey: 'fixture-provider', baseUrl: url, defaultTextModel: 'byok',
    });
    const response = await post('messages?wait=1', { content: 'hello', modelId: 'byok' });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).session.messages.at(-1).content, 'finished');
    assert.equal(requests.at(-1)?.model, 'byok');
  });

  await t.test('legacy flag and no pi disk state', async () => {
    process.env.OPENTV_PI_AGENT = '0';
    const generate = t.mock.method(handle.agentRuntime.providers, 'generateText', async () => ({
      content: 'legacy', toolCalls: [],
    }));
    const response = await post('messages?wait=1', { content: 'legacy' });
    assert.equal((await response.json()).session.messages.at(-1).content, 'legacy');
    assert.equal(generate.mock.callCount(), 1);
    assert.equal(existsSync(path.join(home, '.pi')), false);
    assert.equal(existsSync(path.join(project.rootDir, '.pi')), false);
  });
});
