import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { detectLiveRuntime } from '../cli/client.ts';
import { runCli } from '../cli/index.ts';
import { integrationConfig } from '../integrations/dsh/config.ts';
import { resolveIsolatedDesktopHome } from '../server/config-path.ts';
import { installManagedCliShim } from '../server/mcp/cli-shim.ts';
import { setupMcpHost } from '../server/mcp/hosts.ts';
import { createDefaultMcpDeps } from '../server/mcp/tools.ts';
import { protectedProjectRoots, requireProjectsLocation, resolveProjectsLocation } from '../server/projects/location.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { rawProcessEnv } from '../server/providers/store.ts';
import { directorySafe, pruneCache } from '../server/storage-maintenance.ts';
import { createServer } from './fixtures/server.ts';

async function fixture(t: TestContext) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'projects location '));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const profile = path.join(home, '.opentv');
  await mkdir(profile);
  const env = { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    OPENTV_HOME: profile, OPENTV_CONFIG_PATH: path.join(profile, 'config.json'), OPENTV_TELEMETRY: '0',
    OPENTV_PROJECTS_DIR: '', OPENTV_PROJECTS_DIR_SOURCE: '', OPENTV_PRISM_ENV: 'off' };
  const file = path.join(profile, 'projects-location.json');
  const active = path.join(home, 'new library');
  const old = path.join(home, 'previous');
  const config = { schemaVersion: 1, revision: 12, active: { path: active, id: 'current', volumeId: 'volume' },
    knownRoots: [{ path: old, id: 'old', label: 'Previous' }], lastStatus: { ok: true } };
  return { home, profile, env, file, active, old, config };
}

function useEnvironment(t: TestContext, env: NodeJS.ProcessEnv) {
  const runtime = rawProcessEnv();
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, runtime[key]]));
  Object.assign(runtime, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete runtime[key];
      else runtime[key] = value;
    }
  });
}

test('missing preference keeps the legacy default and ignores runtime and layout manifests', async t => {
  const { env, profile, file, home } = await fixture(t);
  for (const name of ['layout.json', 'runtime.json']) {
    await writeFile(path.join(profile, name), JSON.stringify({ projectsDir: profile }));
  }
  assert.deepEqual(resolveProjectsLocation(env, { homeDir: home }), {
    ok: true, source: 'default', dir: path.join(home, 'OpenTVProjects'), configPath: file,
    revision: 0, knownRoots: [], overriddenByEnv: false,
  });
  assert.equal(new ProjectStore(undefined, {}, env).projectsRoot, path.join(os.homedir(), 'OpenTVProjects'));
  assert.equal(existsSync(file), false);
});

test('profiles, revisions and retained roots stay separate across stable, candidate and test channel', async t => {
  const { env, home, config, file, active, old } = await fixture(t);
  await writeFile(file, JSON.stringify(config));
  const stable = requireProjectsLocation({ ...env, OPENTV_PROJECTS_DIR: '  ' });
  assert.deepEqual(stable, { ok: true, dir: active, source: 'config', configPath: file, revision: 12,
    activeId: 'current', knownRoots: config.knownRoots, overriddenByEnv: false });
  assert.deepEqual(protectedProjectRoots(active, file), [active, old]);
  for (const desktop of [{ candidate: { home: path.join(home, '.opentv', 'desktop-candidate', 'test') } }, { testChannel: true }]) {
    const configHome = resolveIsolatedDesktopHome(desktop, home)!;
    const location = requireProjectsLocation(env, { configHome });
    assert.equal(location.source, 'default');
    assert.equal(location.configPath, path.join(configHome, 'projects-location.json'));
    await mkdir(configHome, { recursive: true });
    await writeFile(location.configPath, JSON.stringify({ ...config, active: { path: old } }));
    assert.equal(requireProjectsLocation(env, { configHome }).dir, old);
    assert.equal(requireProjectsLocation(env).dir, active);
  }
});

test('explicit roots, user overrides, relative bases and injected origins preserve precedence', async t => {
  const { env, home, profile, file, config, active, old } = await fixture(t);
  await writeFile(file, JSON.stringify(config));
  const user = { ...env, OPENTV_PROJECTS_DIR: '  previous  ' };
  const actual = requireProjectsLocation(user, { baseDir: home });
  assert.equal(actual.dir, old);
  assert.equal(actual.source, 'env');
  assert.equal(actual.overriddenByEnv, true);
  assert.equal(new ProjectStore(undefined, {}, user).projectsRoot, path.resolve('previous'));
  assert.equal(new ProjectStore(profile, { hosted: true }, user).projectsRoot, profile);
  assert.equal(requireProjectsLocation(user, { projectsRoot: profile }).source, 'explicit');
  for (const source of ['config', 'default', 'explicit', 'env']) {
    const child = requireProjectsLocation({ ...env, OPENTV_PROJECTS_DIR: active, OPENTV_PROJECTS_DIR_SOURCE: source });
    assert.equal(child.source, source);
    assert.equal(child.dir, active);
    assert.equal(child.overriddenByEnv, source === 'env');
    if (source === 'config') assert.equal(child.revision, config.revision);
  }
  const invalid = resolveProjectsLocation({ ...env, OPENTV_PROJECTS_DIR: 'bad\0directory' });
  assert.ok(!invalid.ok && invalid.source === 'env' && invalid.errorCode === 'invalid_env');
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(config));
});

test('invalid preferences stop startup before creating the legacy directory while explicit callers stay independent', async t => {
  const { env, home, file, config, active } = await fixture(t);
  useEnvironment(t, env);
  for (const [value, code] of [
    ['{', 'corrupt_config'], [null, 'invalid_config'], [{ ...config, schemaVersion: 2 }, 'unsupported_version'],
    ...[{ revision: -1 }, { revision: 0.1 }, { active: {} }, { active: { path: '' } }, { active: { path: 'relative' } },
      { knownRoots: null }, { knownRoots: [{ path: 'relative' }] }, { knownRoots: [{ path: active, id: 9 }] }]
      .map(fields => [{ ...config, ...fields }, 'invalid_config']),
  ]) {
    await writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
    const result = resolveProjectsLocation(env);
    assert.ok(!result.ok);
    assert.equal(result.errorCode, code);
    assert.equal(result.configPath, file);
    assert.equal(result.source, 'config');
    assert.throws(() => new ProjectStore(undefined, {}, env), /projects-location.json/);
    assert.equal(new ProjectStore(active, { hosted: true }, env).projectsRoot, active);
    assert.equal(requireProjectsLocation({ ...env, OPENTV_PROJECTS_DIR: active }).dir, active);
    assert.equal(protectedProjectRoots(active, file), null);
  }
  await assert.rejects(createServer({ configPath: env.OPENTV_CONFIG_PATH }), /invalid_config/);
  await rm(file);
  await mkdir(file);
  const result = resolveProjectsLocation(env);
  assert.ok(!result.ok && result.errorCode === 'read_error');
  assert.equal(existsSync(path.join(home, 'OpenTVProjects')), false);
});

test('server, standalone MCP, CLI, managed installations and DSH use the same saved library', async t => {
  const { env, home, profile, file, active, old, config } = await fixture(t);
  await writeFile(file, JSON.stringify(config));
  const configPath = env.OPENTV_CONFIG_PATH;
  const options = { env, configPath, cwd: home, forceLocal: true };
  const created = await runCli(['project', 'create', 'Saved project'], options);
  assert.equal(created.exitCode, 0, created.stderr);
  const { projectStore } = createDefaultMcpDeps({ env, configPath });
  assert.equal(projectStore.projectsRoot, active);
  assert.equal(projectStore.projectsSource, 'config');
  assert.deepEqual((await projectStore.listProjects()).map(p => p.name), ['Saved project']);
  assert.equal(integrationConfig(home, env).projectsDir, active);
  const separate = await runCli(['project', 'create', 'Independent', '--projects-dir', path.relative(home, old)], options);
  assert.equal(separate.exitCode, 0, separate.stderr);
  assert.deepEqual((await new ProjectStore(old).listProjects()).map(p => p.name), ['Independent']);
  await installManagedCliShim({ env, nodeBinary: process.execPath });
  await setupMcpHost({ env, host: 'custom', installSkills: false, nodeBinary: process.execPath });
  for (const state of ['cli-state.json', 'install-state.json']) {
    assert.equal(JSON.parse(await readFile(path.join(profile, state), 'utf8')).projectsDir, active);
  }
  const install = await runCli(['install-shim', '--projects-dir', old], options);
  assert.equal(install.exitCode, 0, install.stderr);
  assert.equal(JSON.parse(await readFile(path.join(profile, 'cli-state.json'), 'utf8')).projectsDir, old);
  useEnvironment(t, env);
  const server = await createServer({ configPath, enableWatcher: false, writeRuntimeState: false });
  t.after(() => server.close());
  assert.equal(server.store.projectsRoot, active);
  const { url, port } = await server.listen(0, '127.0.0.1');
  const runtime = { port, origin: url, mcpUrl: url + '/mcp', projectsDir: old };
  await writeFile(path.join(profile, 'runtime.json'), JSON.stringify(runtime));
  assert.equal(await detectLiveRuntime({ env }), null);
  assert.equal(await detectLiveRuntime({ env, serverUrl: url, projectsRoot: active }), null);
  assert.equal(await detectLiveRuntime({ env, projectsRoot: old }), null);
  await rm(path.join(profile, 'runtime.json'));
  assert.equal((await detectLiveRuntime({ env, serverUrl: url, projectsRoot: active }))?.origin, url);
  assert.equal(await detectLiveRuntime({ env, serverUrl: url, projectsRoot: old }), null);
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(config));
});

test('manual safety checks and automatic pruning protect active, saved and retained libraries under an override', async t => {
  const { home, file, config, env, active, old } = await fixture(t);
  const override = path.join(home, 'override');
  useEnvironment(t, { ...env, OPENTV_PROJECTS_DIR: override });
  const paths = { home, temp: os.tmpdir(), projects: override, projectsConfigPath: file };
  await writeFile(file, JSON.stringify(config));
  const cache = path.join(home, 'cache');
  for (const root of [active, old, override, cache]) {
    const dir = path.join(root, 'nested');
    await mkdir(dir, { recursive: true, mode: 0o700 });
    assert.equal(await directorySafe(dir, paths), root === cache);
    const obsolete = path.join(dir, 'a'.repeat(64) + '.zip');
    await writeFile(obsolete, 'fixture');
    await pruneCache(path.join(dir, 'current'), 'templates', 0);
    assert.equal(existsSync(obsolete), root !== cache);
  }
  assert.equal(await directorySafe(home, paths), false);
  await writeFile(file, '{');
  assert.equal(await directorySafe(cache, paths), false);
});
