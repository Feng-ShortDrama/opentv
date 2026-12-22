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
const bundled = [...ids, 'opentv-drama-adaptation'].sort();

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(tmpdir(), 'skill-distribution-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, home: path.join(root, '.opentv'), env: { HOME: root, USERPROFILE: root, CLAUDE_CONFIG_DIR: path.join(root, '.claude') } };
}

test('MCP installs the 17 official catalog skills plus the first-party adaptation skill', async t => {
  const options = await fixture(t);
  assert.equal(bundled.length, 18);
  assert.ok(!bundled.includes('romance-reaction-pacing'));
  const result = await installBundledSkillsToDirectory({ ...options, host: 'codex' });
  assert.deepEqual((await readdir(result.skillsDirectory)).sort(), bundled);
  assert.deepEqual(result.installedSkills, bundled);
  const file = path.join(result.skillsDirectory, ids[0]!, 'SKILL.md');
  await writeFile(file, 'local edits');
  const repeat = await installBundledSkillsToDirectory({ ...options, host: 'codex' });
  assert.deepEqual(repeat.installedSkills, bundled.slice(1));
  assert.equal(await readFile(file, 'utf8'), 'local edits');
});

test('adaptation stays available through Codex and Cursor without expanding the Claude plugin', async () => {
  for (const host of ['codex', 'cursor', 'claude']) {
    const plugin = JSON.parse(await readFile(path.join('.' + host + '-plugin', 'plugin.json'), 'utf8'));
    assert.equal(plugin.skills.includes('./skills/opentv-drama-adaptation'), host !== 'claude');
    assert.ok(!plugin.skills.includes('./skills/romance-reaction-pacing'));
  }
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
  const hosted = structuredClone(catalog);
  hosted.skills.push({ ...official[0]!, id: 'opentv-drama-adaptation', resourceSlug: 'drama-adaptation', slashCommand: '/adapt' });
  const options = { homeDir: home, env, fetcher: async () => Response.json(hosted) };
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
    assert.throws(() => checkAutomaticSkills(catalog, [...bundled, skill.id].sort()), /Unexpected automatic/);
  }
});

test('packaging rejects an unexpected skill directory even when the auto-install list hides it', async t => {
  const { root } = await fixture(t);
  const manifest = await stageSkills(root);
  assert.deepEqual(await listBundledSkills(root), bundled);
  assert.deepEqual(manifest.skills.map(s => s.id).sort(), ids);
  const files = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile())
    .map(entry => 'dist/' + path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  await checkNpmSkills(files);
  await assert.rejects(checkNpmSkills([...files, 'skills/community/SKILL.md']), /Unexpected skills/);
  const dir = path.join(root, 'skills');
  await cp(path.join(dir, ids[0]!), path.join(dir, 'unexpected'), { recursive: true });
  await assert.rejects(checkSkillBundle(root), /unexpected/);
  await rm(path.join(dir, 'unexpected'), { recursive: true });
  await writeFile(path.join(dir, 'opentv-drama-adaptation', 'SKILL.md'), 'changed');
  await assert.rejects(checkSkillBundle(root), { code: 'ERR_ASSERTION' });
});
