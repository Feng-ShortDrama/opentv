import assert from 'node:assert/strict';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createServer } from '../server/index.ts';
import type { ProjectMetadata } from '../shared/types.ts';

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-import-'));
  const server = await createServer({
    projectsDir: path.join(root, 'projects'),
    configPath: path.join(root, 'config.json'),
    templatesPath: path.join(root, 'templates.json'),
    enableWatcher: false,
    tracking: { spmA: null },
  });
  t.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });

  async function exportZip(id: string) {
    const response = await server.app.request(`/api/projects/${id}/export?wait=1`);
    assert.equal(response.status, 200);
    return response.arrayBuffer();
  }

  async function importZip(body: ArrayBuffer): Promise<ProjectMetadata> {
    const response = await server.app.request('/api/projects/import?wait=1', { method: 'POST', body });
    assert.equal(response.status, 201);
    const { project, canvas } = await response.json();
    assert.equal(canvas.projectId, project.id);
    return project;
  }

  return { store: server.store, external: path.join(root, 'external'), exportZip, importZip };
}

test('importing an older export keeps the edited linked project visible and independently accessible', async (t) => {
  const { store, external, exportZip, importZip } = await fixture(t);
  const { project } = await store.linkFolder(external, { name: 'External original' });
  const archive = await exportZip(project.id);
  await store.updateProject(project.id, { name: 'External edited' });

  const copy = await importZip(archive);
  const projects = await store.listProjects();
  assert.deepEqual(projects.map(p => p.name).sort(), ['External edited', 'External original']);
  assert.notEqual(copy.id, project.id);
  assert.match(copy.id, /^proj-[a-f0-9]{8}$/);
  const original = await store.getProject(project.id);
  assert.equal(original.rootDir, external);
  assert.equal(original.name, 'External edited');
  const imported = await store.getProject(copy.id);
  assert.equal(imported.rootDir, path.join(store.projectsRoot, copy.id));
  assert.equal(imported.name, 'External original');
  assert.equal(imported.linkedExternal, false);
});

test('a temporarily unavailable linked folder still reserves its ID on import', async (t) => {
  const { store, external, exportZip, importZip } = await fixture(t);
  const { project } = await store.linkFolder(external);
  const archive = await exportZip(project.id);
  await rename(external, external + '-offline');

  const copy = await importZip(archive);
  assert.notEqual(copy.id, project.id);
  await rename(external + '-offline', external);
  assert.equal(await store.resolveProjectRoot(project.id), external);
});

test('repeated imports of a managed project each get a distinct ID', async (t) => {
  const { store, exportZip, importZip } = await fixture(t);
  const { project } = await store.createProject({ name: 'Managed' });
  const archive = await exportZip(project.id);
  const first = await importZip(archive);
  const second = await importZip(archive);
  assert.equal(new Set([project.id, first.id, second.id]).size, 3);
  assert.equal((await store.listProjects()).length, 3);
});

test('only one concurrent import can claim an available archive ID', async (t) => {
  const { store, exportZip, importZip } = await fixture(t);
  const { project } = await store.createProject({ name: 'Free ID' });
  const archive = await exportZip(project.id);
  await store.deleteProject(project.id);

  const copies = await Promise.all([importZip(archive), importZip(archive)]);
  assert.equal(copies.filter(copy => copy.id === project.id).length, 1);
  assert.equal((await store.listProjects()).length, 2);
});
