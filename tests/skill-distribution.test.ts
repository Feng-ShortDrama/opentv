import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { installBundledSkillsToDirectory, listBundledSkills } from '../server/mcp/hosts.ts';
import { SkillStore } from '../server/skills/store.ts';
import { checkAutomaticSkills, checkNpmSkills, checkSkillBundle, stageSkills } from '../scripts/skill-distribution.ts';
import { DEFAULT_SKILLS_DIR } from '../scripts/skills-catalog.ts';
import { publishSkillCatalogToR2 } from '../scripts/publish-skills-r2.ts';
import type { SkillCatalogManifest } from '../shared/skill-catalog.ts';

const catalog: SkillCatalogManifest = JSON.parse(await readFile(path.join(DEFAULT_SKILLS_DIR, 'catalog.json'), 'utf8'));
const official = catalog.skills.filter(s => s.author?.official === true);
const ids = official.map(s => s.id).sort();

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(tmpdir(), 'skill-distribution-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, home: path.join(root, '.opentv'), env: { HOME: root, USERPROFILE: root, CLAUDE_CONFIG_DIR: path.join(root, '.claude') } };
}

test('MCP installs every official catalog skill and nothing else', async t => {
  const options = await fixture(t);
  assert.ok(ids.length >= 17);
  const result = await installBundledSkillsToDirectory({ ...options, host: 'codex' });
  assert.deepEqual((await readdir(result.skillsDirectory)).sort(), ids);
  assert.deepEqual(result.installedSkills, ids);
  const file = path.join(result.skillsDirectory, ids[0]!, 'SKILL.md');
  await writeFile(file, 'local edits');
  const repeat = await installBundledSkillsToDirectory({ ...options, host: 'codex' });
  assert.deepEqual(repeat.installedSkills, ids.slice(1));
  assert.equal(await readFile(file, 'utf8'), 'local edits');
});

test('absence of a catalog, entry, author or boolean official flag never grants automatic installation', async t => {
  const { root } = await fixture(t);
  const dir = path.join(root, 'skills');
  const skills = [
    { id: 'approved', author: { official: true } },
    { id: 'community', author: { official: false } },
    { id: 'missing-author' },
    { id: 'missing-flag', author: {} },
    { id: 'wrong-type', author: { official: 'true' } },
  ];
  for (const { id } of [...skills, { id: 'unregistered' }]) {
    await mkdir(path.join(dir, id), { recursive: true });
    await writeFile(path.join(dir, id, 'SKILL.md'), id);
  }
  await writeFile(path.join(dir, 'catalog.json'), JSON.stringify({ skills }));
  assert.deepEqual(await listBundledSkills(root), ['approved']);
  await rm(path.join(dir, 'catalog.json'));
  assert.deepEqual(await listBundledSkills(root), []);
});

test('repository, hosted and cached catalogs only expose official entries', async t => {
  const { home, env } = await fixture(t);
  const options = { homeDir: home, env, fetcher: async () => Response.json(catalog) };
  for (const mode of ['repository', 'hosted', 'cached'] as const) {
    const store = new SkillStore({ ...options, sourceMode: mode === 'repository' ? mode : 'hosted' });
    const listed = await store.listCatalog();
    assert.equal(listed.source.mode, mode);
    assert.deepEqual(listed.skills.map(s => s.id).sort(), ids);
    for (const skill of catalog.skills.filter(s => !ids.includes(s.id))) {
      await assert.rejects(store.readSkillFileBytes(skill.id), /not found/i);
    }
    if (mode === 'hosted') options.fetcher = async () => { throw new Error('offline'); };
  }
});

test('publication plan contains only official objects and entries', async () => {
  const plan = await publishSkillCatalogToR2({ commit: 'a'.repeat(40), endpoint: '', bucket: '', dryRun: true });
  const hashes = new Set(official.flatMap(s => s.files.map(file => file.sha256)));
  assert.deepEqual(plan.uploadedObjects.map(key => path.basename(key)).sort(), [...hashes].sort());
  assert.equal(plan.skillCount, ids.length);
});

test('packaging rejects automatic lists containing a non-official or unregistered skill', () => {
  for (const skill of [...catalog.skills.filter(s => !ids.includes(s.id)), { id: 'unregistered' }]) {
    assert.throws(() => checkAutomaticSkills(catalog, [...ids, skill.id].sort()), /Unexpected automatic/);
  }
});

test('packaging rejects an unexpected skill directory even when the auto-install list hides it', async t => {
  const { root } = await fixture(t);
  const manifest = await stageSkills(root);
  const files = ['dist/skills/catalog.json', ...manifest.skills.flatMap(skill =>
    skill.files.map(file => 'dist/skills/' + skill.id + '/' + file.path))];
  checkNpmSkills(manifest, files);
  assert.throws(() => checkNpmSkills(manifest, [...files, 'skills/community/SKILL.md']), /Unexpected skills/);
  const dir = path.join(root, 'skills');
  await cp(path.join(dir, ids[0]!), path.join(dir, 'unexpected'), { recursive: true });
  await assert.rejects(checkSkillBundle(root), /unexpected/);
});
