import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { normalizeProjectList } from '../shared/project-list.ts';
import { createServer } from './fixtures/server.ts';

async function fixture(t: TestContext, hosted = false) {
  const root = await mkdtemp(path.join(tmpdir(), 'opentv-list-'));
  const projectsDir = path.join(root, 'projects');
  const handle = await createServer({
    projectsDir, configPath: path.join(root, 'config.json'), enableWatcher: false, writeRuntimeState: false,
    canAccessProject: hosted ? (_, id) => id === 'allowed' : undefined,
  });
  t.after(async () => {
    await handle.close();
    await rm(root, { recursive: true, force: true });
  });
  const list = () => handle.app.request('/api/projects');
  const metadata = async (id: string, content: string) => {
    await mkdir(path.join(projectsDir, id), { recursive: true });
    await writeFile(path.join(projectsDir, id, 'project.json'), content);
  };
  return { root, projectsDir, store: handle.store, list, metadata, registry: path.join(projectsDir, '.linked-projects.json') };
}

test('unreadable project root fails the request without exposing its path', async t => {
  const { list, projectsDir } = await fixture(t);
  await rm(projectsDir, { recursive: true, force: true });
  await writeFile(projectsDir, 'not a directory');
  const response = await list();
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Could not load projects' });
});

test('managed projects report damaged metadata and schema warnings but ignore unrelated directories', async t => {
  const { list, projectsDir, store, metadata } = await fixture(t);
  await store.createProject({ id: 'ok', name: 'Healthy' });
  await mkdir(path.join(projectsDir, 'unrelated'));
  await metadata('truncated', '{"id":');
  await metadata('future', '{"schemaVersion":999}');
  await mkdir(path.join(projectsDir, 'unreadable', 'project.json'), { recursive: true });
  const { projects, issues, warnings } = await (await list()).json();
  assert.equal(projects.length, 1);
  assert.equal(projects[0].id, 'ok');
  assert.deepEqual(new Set(issues), new Set([
    { entry: 'future', code: 'invalid_schema' },
    { entry: 'truncated', code: 'corrupt_metadata' },
    { entry: 'unreadable', code: 'read_error' },
  ]));
  assert.match(warnings.join(' '), /newer version/);
});

test('linked registry corruption, offline folders and invalid external metadata remain visible', async t => {
  const { list, root, store, registry } = await fixture(t);
  const { project } = await store.linkFolder(path.join(root, 'external'));
  const file = path.join(project.rootDir, 'project.json');
  for (const [raw, code] of [['{', 'corrupt_metadata'], ['{"schemaVersion":0}', 'invalid_schema']]) {
    await writeFile(file, raw);
    assert.deepEqual((await (await list()).json()).issues, [{ code, entry: project.id }]);
  }
  await rm(project.rootDir, { recursive: true });
  assert.deepEqual((await (await list()).json()).issues, [{ code: 'linked_missing', entry: project.id }]);
  for (const raw of ['{', '{}', '[null]']) {
    await writeFile(registry, raw);
    assert.deepEqual((await (await list()).json()).issues, [{ code: 'linked_registry_corrupt' }]);
  }
});

test('scoped listing excludes denied entries and exposes no paths or identifiers in diagnostics', async t => {
  const { list, root, metadata, registry } = await fixture(t, true);
  await metadata('private', '{"schemaVersion":999}');
  await metadata('allowed', '{');
  await writeFile(registry, JSON.stringify([{ id: 'secret', rootDir: path.join(root, 'hidden') }]));
  for (const raw of [undefined, '{']) {
    if (raw) await writeFile(registry, raw);
    const result = await (await list()).json();
    assert.deepEqual(result.projects, []);
    assert.deepEqual(result.issues, [{ code: 'corrupt_metadata' }]);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /Invalid JSON/);
    assert.doesNotMatch(JSON.stringify(result), /private|allowed|secret|hidden|opentv-list-/);
  }
});

test('permission errors are distinct from absent metadata', async t => {
  if (process.platform === 'win32' || process.getuid?.() === 0) return t.skip('Requires POSIX file permissions');
  const { list, projectsDir, metadata } = await fixture(t);
  await metadata('denied', '{}');
  const file = path.join(projectsDir, 'denied', 'project.json');
  await chmod(file, 0);
  try {
    assert.deepEqual((await (await list()).json()).issues, [{ code: 'permission_denied', entry: 'denied' }]);
  } finally {
    await chmod(file, 0o600);
  }
});

test('legacy warnings prevent false empty states without double counting structured issues', () => {
  const data = { projects: [], warnings: ['Invalid JSON'] };
  assert.deepEqual(normalizeProjectList(data).issues, [{ code: 'read_error' }]);
  const issues = [{ code: 'corrupt_metadata' as const }];
  assert.deepEqual(normalizeProjectList({ ...data, issues }).issues, issues);
  assert.deepEqual(normalizeProjectList([]), { projects: [], issues: [] });
});
