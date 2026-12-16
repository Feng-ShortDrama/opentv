import { cleanupLocalIntegrations } from '../../server/mcp/cleanup.ts';
import { enable, preview } from '../../server/agent-models/engine/index.ts';
import { searchDirs } from '../../server/toolchain.ts';
import { buildExternalAgentEnv } from '../../server/agents/environment.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import fs, { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { parseConfig, lookup } from '../../server/agent-models/engine/patch.ts';
import { buildLocalCliInvocation } from '../../server/agents/runtime.ts';
import { agentInvocation } from '../../server/agents/discovery.ts';
import {
  bootstrapDetectedMcpHosts, detectInstalledMcpHosts, isOwnedEntry, setupMcpHost,
  syncInstalledMcpHosts, uninstallMcpHost,
} from '../../server/mcp/hosts.ts';

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'local integrations-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = path.join(root, '.opentv');
  const env = { HERMES_HOME: path.join(root, '.hermes'), HOME: root, USERPROFILE: root, PATH: '', OPENTV_HOME: home };
  return { root, home, env, platform: process.platform };
}

test('stale configuration directories alone do not opt hosts into startup writes', async t => {
  const opts = await fixture(t);
  for (const dir of ['.codex', '.cursor', '.config/opencode', '.gemini/config', '.config/Claude', '.hermes']) {
    await mkdir(path.join(opts.root, dir), { recursive: true });
  }
  assert.deepEqual(detectInstalledMcpHosts(opts), []);
});

test('one-shot agents shed desktop environment while keeping the explicit MCP URL', () => {
  const baseEnv = { ELECTRON_RUN_AS_NODE: '1', OPENTV_PARENT_PID: '32', OPENTV_DESKTOP_APP: '1', PATH: 'keep' };
  const { env } = buildLocalCliInvocation({
    agentId: 'claude', mode: 'auto', projectRootDir: '.', instructions: '', latestUserMsg: '',
    mcpUrl: 'http://localhost/mcp', baseEnv,
  });
  assert.deepEqual(env, { PATH: 'keep', OPENTV_MCP_URL: 'http://localhost/mcp' });
  assert.equal(baseEnv.ELECTRON_RUN_AS_NODE, '1');
});

test('ownership ignores comments, substrings and unrelated environment values', () => {
  const launcher = '/home/me/run-mcp.mjs';
  for (const entry of [{ args: [launcher + '.other'] }, { env: { OTHER: launcher } },
    '[mcp_servers.opentv]\ncommand = "custom" # "' + launcher + '"']) {
    assert.equal(isOwnedEntry(entry, undefined, launcher, 'http://localhost/mcp', '/repo'), false);
  }
});

test('Codex preserves multiline strings and inline tables across setup and removal', async t => {
  const opts = await fixture(t);
  const configFile = path.join(opts.root, 'config.toml');
  const before = 'description = """\n[mcp_servers.opentv]\nkeep this\n"""\nmcp_servers = { sibling = { command = "mine" } } # keep\n';
  await writeFile(configFile, before);
  await setupMcpHost({ ...opts, host: 'codex', configFile });
  const text = await readFile(configFile, 'utf8');
  assert.equal(lookup(parseConfig('toml', text), ['description']), '[mcp_servers.opentv]\nkeep this\n');
  assert.match(text, /# keep/);
  await uninstallMcpHost({ ...opts, host: 'codex' });
  assert.equal(await readFile(configFile, 'utf8'), before);
});

test('OpenCode JSONC startup and removal preserve comments and later edits', async t => {
  const opts = await fixture(t);
  const dir = path.join(opts.root, '.config/opencode');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'opencode.jsonc');
  await writeFile(file, '{ // keep\n "mcp": { "other": { "enabled": true }, },\n}');
  const result = await bootstrapDetectedMcpHosts({ ...opts, installSkills: false });
  assert.deepEqual(result.connectedHosts, ['opencode']);
  const text = await readFile(file, 'utf8');
  assert.match(text, /run-mcp/);
  assert.ok(!existsSync(path.join(dir, 'opencode.json')));
  await writeFile(file, text.replace('true', 'false'));
  await uninstallMcpHost({ ...opts, host: 'opencode' });
  const after = await readFile(file, 'utf8');
  assert.match(after, /\/\/ keep/);
  assert.deepEqual(parseConfig('jsonc', after), { mcp: { other: { enabled: false } } });
});

test('Hermes uses the active YAML profile', async t => {
  const opts = await fixture(t);
  const dir = path.join(opts.root, '.hermes/profiles/work');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(opts.root, '.hermes/active_profile'), 'work');
  const file = path.join(dir, 'config.yaml');
  await writeFile(file, '# keep\nmcp_servers:\n  other: {command: test}\n');
  const result = await setupMcpHost({ ...opts, host: 'hermes' });
  assert.equal(result.configFile, file);
  const after = await readFile(file, 'utf8');
  assert.match(after, /# keep/);
  assert.deepEqual(lookup(parseConfig('yaml', after), ['mcp_servers', 'opentv', 'args']), [result.launcherPath]);
});

test('official npx.cmd bypasses cmd.exe and only the Electron fallback re-enables Node', async t => {
  const { root } = await fixture(t);
  const cmd = path.join(root, 'npx.cmd');
  const script = path.join(root, 'node_modules/npm/bin/npx-cli.js');
  await mkdir(path.dirname(script), { recursive: true });
  await writeFile(script, '');
  await writeFile(cmd, '"%NODE_EXE%" "%NPX_CLI_JS%" %*');
  const args = ['-p', 'sculta-3d', 'sculta', 'space & %VAR% "literal"'];
  const base = { ELECTRON_RUN_AS_NODE: '1', OPENTV_PARENT_PID: '3', OPENTV_MCP_URL: 'old', PATH: 'keep' };
  t.mock.property(process, 'env', { ...process.env, ...base });
  const fallback = await agentInvocation(cmd, args);
  assert.equal(fallback.bin, process.execPath);
  assert.deepEqual(fallback.args, [script, ...args]);
  assert.deepEqual(buildExternalAgentEnv(base, 'new', fallback.spawnOptions?.env),
    { PATH: 'keep', OPENTV_MCP_URL: 'new', ELECTRON_RUN_AS_NODE: '1' });
  const node = path.join(root, 'node.exe');
  await writeFile(node, '');
  const bundled = await agentInvocation(cmd, args);
  assert.equal(bundled.bin, node);
  assert.deepEqual(buildExternalAgentEnv(base, undefined, bundled.spawnOptions?.env), { PATH: 'keep' });
});

test('tool lookup orders Node versions numerically and includes user package managers', async t => {
  const { root } = await fixture(t);
  for (const version of ['v9.1.0', 'v22.9.2', 'v22.12.0']) {
    await mkdir(path.join(root, '.nvm/versions/node', version, 'bin'), { recursive: true });
  }
  await mkdir(path.join(root, 'fnm/node-versions/v24.1.0/installation/bin'), { recursive: true });
  const dirs = searchDirs({ HOME: root, FNM_DIR: path.join(root, 'fnm') }, process.platform);
  if (process.platform !== 'win32') {
    assert.deepEqual(dirs.filter(d => d.includes('/.nvm/')).map(d => path.basename(path.dirname(d))),
      ['v22.12.0', 'v22.9.2', 'v9.1.0']);
    assert.ok(dirs.includes(path.join(root, 'fnm/node-versions/v24.1.0/installation/bin')));
  }
  const windows = searchDirs({ USERPROFILE: 'C:\\User', APPDATA: 'D:\\AppData', PATH: '.;relative;\\\\server\\bin' }, 'win32');
  assert.ok(windows.includes('D:\\AppData\\npm'));
  assert.ok(windows.includes('C:\\User\\scoop\\shims'));
  assert.ok(windows.every(dir => /^[a-z]:\\/i.test(dir)));
});

test('late state-write failure rolls back host, skills and launcher together', async t => {
  const opts = await fixture(t);
  const configFile = path.join(opts.root, 'mcp.json');
  const original = '{ "existing": 1 }';
  await writeFile(configFile, original);
  const repoRoot = path.join(opts.root, 'repo');
  await mkdir(path.join(repoRoot, 'skills/test'), { recursive: true });
  await writeFile(path.join(repoRoot, 'skills/test/SKILL.md'), 'example');
  const rename = fs.rename;
  const mock = t.mock.method(fs, 'rename', async (src: string, dest: string) => {
    if (dest === path.join(opts.home, 'install-state.json')) throw new Error('Injected state failure');
    await rename(src, dest);
  });
  const setup = { ...opts, host: 'cursor', configFile, repoRoot, installSkills: true };
  await assert.rejects(setupMcpHost(setup), /Injected state failure/);
  mock.mock.restore();
  assert.equal(await readFile(configFile, 'utf8'), original);
  assert.ok(!existsSync(path.join(opts.root, '.agents/skills/test/SKILL.md')));
  assert.ok(!existsSync(path.join(opts.home, 'run-mcp.mjs')));
  await setupMcpHost(setup);
});

test('cleanup restores models and only installer-owned files, and prevents re-bootstrap', async t => {
  const opts = await fixture(t);
  const file = path.join(opts.root, 'model.json');
  const plan = async () => [{ file, format: 'json' as const, edits: [{ path: ['model'], value: 'test' }] }];
  const { signature } = await preview(opts.root, 'codex', plan, 'test');
  await enable(opts.root, 'codex', 'test', plan, 'test', signature, async () => true);
  const repoRoot = path.join(opts.root, 'repo');
  await mkdir(path.join(repoRoot, 'skills/sample'), { recursive: true });
  await writeFile(path.join(repoRoot, 'skills/sample/SKILL.md'), 'sample');
  const configFile = path.join(opts.root, 'codex.toml');
  await writeFile(configFile, 'model = "keep"\n');
  const result = await setupMcpHost({ ...opts, host: 'codex', repoRoot, configFile, installSkills: true });
  const userFile = path.join(result.skillsDirectory!, 'sample/user.md');
  await writeFile(userFile, 'mine');
  const state = JSON.parse(await readFile(path.join(opts.home, 'install-state.json'), 'utf8'));
  assert.match(state.hosts.codex.snapshot, /^[a-f0-9]{64}-[a-f0-9]{64}$/);
  assert.deepEqual(await cleanupLocalIntegrations(opts.env), { ok: true, failedHosts: [] });
  assert.ok(!existsSync(result.launcherPath));
  assert.ok(!existsSync(file));
  assert.equal(await readFile(configFile, 'utf8'), 'model = "keep"\n');
  assert.equal(await readFile(userFile, 'utf8'), 'mine');
  assert.ok(!existsSync(path.join(result.skillsDirectory!, 'sample/SKILL.md')));
  await mkdir(path.join(opts.root, '.cursor'), { recursive: true });
  await writeFile(path.join(opts.root, '.cursor/mcp.json'), '{}');
  assert.deepEqual((await bootstrapDetectedMcpHosts(opts)).connectedHosts, []);
  assert.equal((await cleanupLocalIntegrations(opts.env)).ok, true);
});

test('cleanup preserves a customized entry, reports its host and allows retry', async t => {
  const opts = await fixture(t);
  const { configFile, launcherPath } = await setupMcpHost({ ...opts, host: 'cursor' });
  const managed = await readFile(configFile!, 'utf8');
  const json = JSON.parse(managed);
  json.mcpServers.opentv.args.push('--custom');
  await writeFile(configFile!, JSON.stringify(json));
  assert.deepEqual(await cleanupLocalIntegrations(opts.env), { ok: false, failedHosts: ['cursor'] });
  assert.deepEqual(JSON.parse(await readFile(configFile!, 'utf8')), json);
  assert.ok(existsSync(launcherPath));
  await writeFile(configFile!, managed);
  assert.equal((await cleanupLocalIntegrations(opts.env)).ok, true);
  assert.ok(!existsSync(launcherPath));
});

test('runtime repair preserves flags and reports invalid host documents', async t => {
  const opts = await fixture(t);
  const old = path.join(opts.root, 'removed');
  const a = await setupMcpHost({ ...opts, host: 'cursor', nodeBinary: old });
  const b = await setupMcpHost({ ...opts, host: 'codex', nodeBinary: old });
  const config = JSON.parse(await readFile(a.configFile!, 'utf8'));
  config.mcpServers.opentv.args.unshift('--no-warnings');
  config.mcpServers.opentv.env.USER_OPTION = 'keep';
  await writeFile(a.configFile!, JSON.stringify(config));
  await writeFile(b.configFile!, 'bad = [');
  const result = await syncInstalledMcpHosts({ ...opts, nodeBinary: process.execPath });
  assert.deepEqual(result.failedHosts, ['codex']);
  const entry = JSON.parse(await readFile(a.configFile!, 'utf8')).mcpServers.opentv;
  assert.deepEqual(entry.args, ['--no-warnings', a.launcherPath]);
  assert.deepEqual(entry.env, { USER_OPTION: 'keep' });
  assert.equal(entry.command, process.execPath);
});

test('forced replacement restores the previous entry without undoing subsequent user changes', async t => {
  const opts = await fixture(t);
  const configFile = path.join(opts.root, 'managed.jsonc');
  const original = { type: 'remote', url: 'https://user.invalid/mcp' };
  await writeFile(configFile, JSON.stringify({ mcp: { opentv: original }, theme: 'old' }));
  await setupMcpHost({ ...opts, host: 'opencode', configFile, force: true });
  const current = JSON.parse(await readFile(configFile, 'utf8'));
  current.theme = 'new';
  await writeFile(configFile, JSON.stringify(current));
  await setupMcpHost({ ...opts, host: 'opencode', transport: 'http' });
  assert.equal((await cleanupLocalIntegrations(opts.env)).ok, true);
  assert.deepEqual(JSON.parse(await readFile(configFile, 'utf8')), { mcp: { opentv: original }, theme: 'new' });
});

test('cleanup leaves a foreign installation and a modified launcher untouched', async t => {
  const opts = await fixture(t);
  const { launcherPath, configFile } = await setupMcpHost({ ...opts, host: 'cursor' });
  const statePath = path.join(opts.home, 'install-state.json');
  const state = await readFile(statePath, 'utf8');
  await writeFile(statePath, state.replace('@opentv/installer', 'other'));
  assert.equal((await cleanupLocalIntegrations(opts.env)).ok, false);
  assert.ok(existsSync(configFile!));
  await writeFile(statePath, state);
  await writeFile(launcherPath, '// mine');
  assert.deepEqual((await cleanupLocalIntegrations(opts.env)).failedHosts, ['launcher']);
  assert.equal(await readFile(launcherPath, 'utf8'), '// mine');
});
