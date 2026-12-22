import assert from 'node:assert/strict';
import { json } from 'node:stream/consumers';
import type { SkillCatalogManifest } from '../shared/skill-catalog.ts';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listBundledSkills } from '../server/mcp/hosts.ts';
import { loadCreativeSopBundle } from '../server/remake/creative-sop.ts';
import { DEFAULT_SKILLS_DIR, distributionManifest, validateRepositorySkillCatalog } from './skills-catalog.ts';

const repo = path.dirname(DEFAULT_SKILLS_DIR);
const pluginFile = (host: string) => path.join(repo, '.' + host + '-plugin', 'plugin.json');

export async function syncPluginSkills() {
  const skills = (await listBundledSkills(repo)).map(id => './skills/' + id);
  for (const host of ['codex', 'cursor']) {
    const file = pluginFile(host);
    const plugin = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...plugin, skills }, null, 2) + '\n');
  }
}

export function checkAutomaticSkills(catalog: SkillCatalogManifest, actual: string[]) {
  const expected = catalog.skills.filter(skill => skill.author?.official === true).map(skill => skill.id).sort();
  assert.deepEqual(actual, expected, 'Unexpected automatic skill installation list');
}

async function officialManifest() {
  const result = await validateRepositorySkillCatalog();
  if (!result.ok) throw new Error(result.errors.join('\n'));
  const manifest = distributionManifest(result.manifest);
  const ids = manifest.skills.map(skill => skill.id).sort();
  checkAutomaticSkills(result.manifest, await listBundledSkills(repo));
  checkAutomaticSkills(result.manifest, ids);
  const paths = ids.map(id => './skills/' + id);
  for (const host of ['codex', 'cursor', 'claude']) {
    const { skills } = JSON.parse(await readFile(pluginFile(host), 'utf8'));
    assert.ok(Array.isArray(skills) && skills.every(file => paths.includes(file)), 'Unexpected skill in ' + host + ' plugin');
    if (host !== 'claude') assert.deepEqual(skills, paths, 'Run npm run skills:sync to update plugin skills');
  }
  return manifest;
}

export async function checkSkillBundle(root: string) {
  const expected = await officialManifest();
  const dir = path.join(root, 'skills');
  const ids = expected.skills.map(skill => skill.id).sort();
  assert.deepEqual((await readdir(dir)).sort(), [...ids, 'catalog.json'].sort());
  assert.deepEqual(await listBundledSkills(root), ids);
  const packed = await validateRepositorySkillCatalog(dir);
  if (!packed.ok) throw new Error(packed.errors.join('\n'));
  assert.deepEqual(packed.manifest, expected);
}

export async function stageSkills(root: string) {
  const manifest = await officialManifest();
  const dir = path.join(root, 'skills');
  assert.notEqual(path.resolve(dir), DEFAULT_SKILLS_DIR);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const skill of manifest.skills) {
    for (const file of skill.files) {
      const target = path.join(dir, skill.id, file.path);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(DEFAULT_SKILLS_DIR, skill.id, file.path), target);
    }
  }
  await writeFile(path.join(dir, 'catalog.json'), JSON.stringify(manifest, null, 2) + '\n');
  // The adaptation backend needs its static reference text without installing a skill.
  const { skillDir: _source, ...sop } = loadCreativeSopBundle();
  assert.ok(Object.values(sop).every(Boolean), 'Missing adaptation guidance');
  await writeFile(path.join(root, 'creative-sop.json'), JSON.stringify(sop));
  await checkSkillBundle(root);
  return manifest;
}

export function checkNpmSkills(manifest: SkillCatalogManifest, files: string[]) {
  const expected = ['dist/skills/catalog.json', ...manifest.skills.flatMap(skill =>
    skill.files.map(file => 'dist/skills/' + skill.id + '/' + file.path))];
  const actual = files.filter(file => /^(dist\/)?skills\/|\/SKILL\.md$|\/skills\/catalog\.json$/.test(file));
  assert.deepEqual(actual.sort(), expected.sort(), 'Unexpected skills in npm package');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--check-npm') {
    const [{ files }] = await json(process.stdin) as Array<{ files: Array<{ path: string }> }>;
    checkNpmSkills(await officialManifest(), files.map(file => file.path));
  } else {
    await stageSkills(path.join(repo, 'dist'));
  }
}
