import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = await mkdtemp(path.join(os.tmpdir(), 'opentv-openskydive-'));
after(() => rm(home, { recursive: true, force: true }));

// Module constants are resolved on import, so isolate the data directory first.
process.env.OPENTV_OPENSKYDIVE_HOME = home;
delete process.env.OPENTV_VOICE_AMR_ENDPOINT;
delete process.env.OPENDESIGN_AMR_API_KEY;

const realFetch = globalThis.fetch;
const requests: Array<{ url: string; authorization?: string | null }> = [];
let upstream: ((url: URL) => Response | undefined) | undefined;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  requests.push({ url: url.href, authorization: new Headers(init?.headers).get('authorization') });
  const response = upstream?.(url);
  if (response) return response;
  throw new TypeError('fetch failed');
}) as typeof fetch;
after(() => { globalThis.fetch = realFetch; });

const { resolveVoiceAmrConfig, voiceCompanionRoutes } = await import('../server/voice-companion.ts');
const { cancelLocalModelDownload, startLocalModelDownload, startLocalVlmServer, stopLocalModelProcesses } =
  await import('../server/local-models.ts');
const { ChildProcessRegistry } = await import('../server/child-processes.ts');
const { resolveOpenSkydiveHome } = await import('../server/openskydive-home.ts');

const isLoopback = (href: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(href).hostname);

test('OpenSkydive ships no internal endpoint, key file or personal directory', async () => {
  const files = [
    'server/voice-companion.ts', 'server/freefall-engine.ts', 'server/local-models.ts', 'server/openskydive-home.ts',
    'server/scripts/mlx_vlm_server.py', 'web/src/components/voice/VoiceCompanion.tsx',
    'web/src/components/settings/OpenSkydiveSettingsSection.tsx', 'desktop/src/permissionGuide.ts',
  ];
  for (const file of files) {
    const source = await readFile(path.join(root, file), 'utf8');
    for (const banned of [/powerformer\.net/i, /vela-link/i, /deskdive/i, /\.config['/]/]) {
      assert.doesNotMatch(source, banned, `${file} contains ${banned}`);
    }
  }
  assert.equal(resolveOpenSkydiveHome({}, '/home/user'), path.join('/home/user', '.opentv', 'openskydive'));
  assert.equal(resolveOpenSkydiveHome({ OPENTV_OPENSKYDIVE_HOME: ' /data/skydive ' }, '/home/user'),
    path.resolve('/data/skydive'));
});

test('the direct planner endpoint needs both an explicit endpoint and key', () => {
  const endpoint = 'https://planner.example.invalid/v1/chat/completions';
  assert.equal(resolveVoiceAmrConfig({}), null);
  assert.equal(resolveVoiceAmrConfig({ OPENDESIGN_AMR_API_KEY: 'key' }), null);
  assert.equal(resolveVoiceAmrConfig({ OPENTV_VOICE_AMR_ENDPOINT: endpoint }), null);
  assert.equal(resolveVoiceAmrConfig({ OPENTV_VOICE_AMR_ENDPOINT: ' ', OPENDESIGN_AMR_API_KEY: 'key' }), null);
  for (const bad of ['not a url', 'file:///etc/passwd', 'https://user:pass@planner.example.invalid/v1']) {
    assert.equal(resolveVoiceAmrConfig({ OPENTV_VOICE_AMR_ENDPOINT: bad, OPENDESIGN_AMR_API_KEY: 'key' }), null);
  }
  assert.deepEqual(resolveVoiceAmrConfig({ OPENTV_VOICE_AMR_ENDPOINT: ` ${endpoint} `, OPENDESIGN_AMR_API_KEY: ' key ' }),
    { endpoint, apiKey: 'key' });
});

test('without configuration voice routes only touch loopback services', async () => {
  const routes = voiceCompanionRoutes();
  requests.length = 0;
  const status = await (await routes.request('/status?locale=zh-CN')).json() as { amrReady: boolean };
  assert.equal(status.amrReady, false);
  const post = (route: string, body: unknown) => routes.request(route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const turn = await (await post('/turn', {
    transcript: '帮我把第三个节点的提示词改成一只在雪地里奔跑的柴犬并且重新生成', context: {}, history: [],
  })).json() as { reply: string };
  assert.match(turn.reply, /未配置云端规划服务/);
  const recover = await (await post('/recover', { goal: 'x', errorMessage: 'unexpected failure', context: {} })).json() as {
    canAutoHeal: boolean;
  };
  assert.equal(recover.canAutoHeal, false);
  const plan = await (await post('/vision-plan', { transcript: '点击按钮', jpegBase64: 'AAAA' })).json() as {
    observation?: string;
  };
  assert.match(plan.observation ?? '', /未配置云端规划服务/);
  assert.ok(requests.length > 0);
  for (const { url } of requests) assert.ok(isLoopback(url), url);
});

test('an explicit endpoint override is still honoured', async t => {
  const endpoint = 'https://planner.example.invalid/v1/chat/completions';
  process.env.OPENTV_VOICE_AMR_ENDPOINT = endpoint;
  process.env.OPENDESIGN_AMR_API_KEY = 'fixture-key';
  t.after(() => {
    delete process.env.OPENTV_VOICE_AMR_ENDPOINT;
    delete process.env.OPENDESIGN_AMR_API_KEY;
    upstream = undefined;
  });
  upstream = url => url.href === endpoint ? Response.json({
    choices: [{ message: { content: JSON.stringify({ canAutoHeal: false, reply: '已处理', actions: [] }) } }],
  }) : undefined;
  requests.length = 0;
  const res = await voiceCompanionRoutes().request('/recover', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ goal: 'x', errorMessage: 'unexpected failure', context: {} }),
  });
  assert.equal(((await res.json()) as { reply: string }).reply, '已处理');
  const external = requests.filter(r => !isLoopback(r.url));
  assert.deepEqual(external, [{ url: endpoint, authorization: 'Bearer fixture-key' }]);
});

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor<T>(read: () => Promise<T | undefined>, label: string): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = await read();
    if (value !== undefined) return value;
    await delay(25);
  }
  throw new Error('Timed out waiting for ' + label);
}

// A wrapper that leaves a grandchild in its process group, like a Python
// server that forks workers. Records "<wrapper pid> <grandchild pid>".
async function fakePython(file: string, pidFile: string) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `#!/bin/sh\nsleep 300 &\necho "$$ $!" > '${pidFile}'\nwait\n`);
  await chmod(file, 0o755);
}

async function readPids(pidFile: string) {
  return waitFor(async () => {
    const text = (await readFile(pidFile, 'utf8').catch(() => '')).trim();
    const pids = text.split(/\s+/).map(Number);
    return pids.length === 2 && pids.every(pid => pid > 1) ? pids : undefined;
  }, pidFile);
}

async function assertReaped(pids: number[]) {
  await waitFor(async () => (pids.some(alive) ? undefined : true), 'process tree exit');
}

const posix = { skip: process.platform === 'win32' && 'POSIX process groups' };

test('model downloads join the server process registry and cancel their whole tree', { ...posix, timeout: 20000 }, async t => {
  const pidFile = path.join(home, 'download.pids');
  await fakePython(path.join(home, 'mlx-router', '.venv', 'bin', 'python'), pidFile);
  upstream = url => (url.hostname === 'huggingface.co' || url.hostname === 'hf-mirror.com')
    ? new Response(null, { status: 200 }) : undefined;
  t.after(() => { upstream = undefined; });

  // Server shutdown: the registry that owns the request reaps the tree.
  const registry = new ChildProcessRegistry();
  t.after(() => registry.close());
  assert.equal((await registry.run(() => startLocalModelDownload('whisper-base-global'))).ok, true);
  let pids = await readPids(pidFile);
  await registry.close();
  await assertReaped(pids);

  // Pausing a download stops the grandchild too, not only the wrapper.
  await rm(pidFile, { force: true });
  assert.equal((await startLocalModelDownload('whisper-base-global')).ok, true);
  pids = await readPids(pidFile);
  cancelLocalModelDownload('whisper-base-global');
  await assertReaped(pids);

  // Explicit shutdown hook, independent of the request context.
  await rm(pidFile, { force: true });
  assert.equal((await startLocalModelDownload('whisper-base-global')).ok, true);
  pids = await readPids(pidFile);
  await stopLocalModelProcesses();
  await assertReaped(pids);
});

test('the built-in local vision server is reaped with its process group', {
  skip: process.platform !== 'darwin' && 'the built-in MLX server only starts on macOS', timeout: 30000,
}, async t => {
  const pidFile = path.join(home, 'vlm.pids');
  await fakePython(path.join(home, 'mlx-vlm', '.venv', 'bin', 'python'), pidFile);
  const weights = path.join(home, 'mlx-vlm', 'qwen2.5-vl-7b-4bit');
  await mkdir(weights, { recursive: true });
  const size = 21 * 1024 * 1024;
  await writeFile(path.join(weights, '.opendive-manifest.json'), JSON.stringify({ totalBytes: size }));
  await writeFile(path.join(weights, 'model.safetensors'), '');
  await truncate(path.join(weights, 'model.safetensors'), size);

  const registry = new ChildProcessRegistry();
  t.after(() => registry.close());
  const started = await registry.run(() => startLocalVlmServer());
  assert.equal(started.ok, true, started.error);
  let pids = await readPids(pidFile);
  await registry.close();
  await assertReaped(pids);

  await rm(pidFile, { force: true });
  assert.equal((await startLocalVlmServer()).ok, true);
  pids = await readPids(pidFile);
  await stopLocalModelProcesses();
  await assertReaped(pids);
});
