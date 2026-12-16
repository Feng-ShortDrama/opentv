import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { DEFAULT_SKILLS_DIR, syncSkillCatalog } from '../scripts/skills-catalog.ts';
import { SkillStore } from '../server/skills/store.ts';
import { DEFAULT_HOSTED_SKILLS_CATALOG_URL, type SkillCatalogManifest } from '../shared/skill-catalog.ts';

const bundled: SkillCatalogManifest = JSON.parse(await readFile(path.join(DEFAULT_SKILLS_DIR, 'catalog.json'), 'utf8'));
const desktop = { OPENTV_DESKTOP_APP: '1', OPENTV_DESKTOP_PACKAGED: '1' };
const hosted = { ...desktop, OPENTV_SKILLS_SOURCE: 'hosted' };
const offline = async () => { throw new Error('offline'); };
const newer = {
  ...bundled,
  generatedAt: new Date(Date.parse(bundled.generatedAt) + 1000).toISOString(),
  catalogVersion: 'new',
};

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-desktop-skills-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { homeDir: path.join(root, '.opentv'), env: { HOME: root, ...hosted } };
}

test('packaged desktop pins the release catalog, while development and repository overrides stay local', async t => {
  const { homeDir } = await fixture(t);
  const requests: string[] = [];
  const fetcher: typeof fetch = async url => {
    requests.push(String(url));
    return Response.json(bundled);
  };
  for (const env of [{}, { ...desktop, OPENTV_DESKTOP_PACKAGED: '0' }, { ...desktop, OPENTV_SKILLS_SOURCE: ' Repository ' }]) {
    assert.equal((await new SkillStore({ homeDir, env, fetcher }).listCatalog()).source.mode, 'repository');
  }
  assert.deepEqual(requests, []);
  for (const env of [desktop, { ...desktop, OPENTV_SKILLS_CATALOG_URL: 'https://other.invalid/catalog.json' }]) {
    const store = new SkillStore({ homeDir, env, fetcher });
    assert.equal((await store.listCatalog()).source.mode, 'hosted');
  }
  assert.deepEqual(requests, [DEFAULT_HOSTED_SKILLS_CATALOG_URL, DEFAULT_HOSTED_SKILLS_CATALOG_URL]);
});

test('cold offline desktop lists every bundled skill and reads its files', async t => {
  const store = new SkillStore({ ...await fixture(t), env: desktop, fetcher: offline });
  const result = await store.listCatalog();
  assert.equal(result.source.mode, 'bundled-fallback');
  assert.deepEqual(result.skills.map(s => s.id), bundled.skills.map(s => s.id));
  assert.ok((await store.readSkillFileBytes(result.skills[0]!.id)).bytes.length);
});

test('slow automatic catalog reads share one short deadline and reuse the fallback', async t => {
  let attempts = 0;
  let aborted = false;
  const store = new SkillStore({ ...await fixture(t), fetcher: async (_, init) => {
    attempts++;
    return new Promise<Response>((_, reject) => {
      const timer = setTimeout(() => reject(new Error('long stall')), 3500);
      init!.signal!.addEventListener('abort', () => {
        clearTimeout(timer);
        aborted = true;
        reject(init!.signal!.reason);
      }, { once: true });
    });
  } });
  const [first, second] = await Promise.all([store.listCatalog(), store.listCatalog()]);
  assert.equal(aborted, true);
  assert.equal(first.source.mode, 'bundled-fallback');
  assert.deepEqual(first.source, second.source);
  await store.listCatalog();
  assert.equal(attempts, 1);
});

test('newer hosted skills survive restart with custom skills, disabled state and local install targets', async t => {
  const options = await fixture(t);
  const store = new SkillStore({ ...options, fetcher: async () => Response.json(newer) });
  assert.equal((await store.listCatalog()).source.catalogVersion, 'new');
  const sourceDir = path.join(options.env.HOME, 'local');
  await mkdir(sourceDir);
  await writeFile(path.join(sourceDir, 'SKILL.md'), '# Local playbook');
  await store.importCustomSkill({ sourceDir });
  await store.setSkillEnabled('local', false);
  const staleResponse = new SkillStore({
    ...options,
    fetcher: async () => Response.json({ ...bundled, generatedAt: '2000-01-01T00:00:00Z' }),
  });
  assert.equal((await staleResponse.listCatalog()).source.mode, 'cached');
  const restarted = new SkillStore({ ...options, fetcher: offline });
  const result = await restarted.listCatalog();
  assert.equal(result.source.mode, 'cached');
  assert.equal(result.source.catalogVersion, 'new');
  assert.equal(result.skills.find(s => s.origin === 'custom')?.enabled, false);
  assert.equal(result.hosts.length, 2);
  await restarted.setSkillEnabled('local', true);
  await restarted.installSkillsToHost({ host: 'agents', skillIds: ['local'] });
  assert.equal(await readFile(path.join(options.env.HOME, '.agents/skills/local/SKILL.md'), 'utf8'), '# Local playbook');
});

test('older, ambiguous and invalid timestamps cannot replace the bundle over the network or from disk', async t => {
  for (const generatedAt of ['2000-01-01T00:00:00Z', bundled.generatedAt, 'invalid']) {
    const options = await fixture(t);
    const old = { ...bundled, generatedAt, skills: bundled.skills.slice(1) };
    const fetcher = async () => Response.json(old);
    // Seed an old disk cache as if the app has just been upgraded.
    await new SkillStore({ ...options, env: {}, sourceMode: 'hosted', fetcher }).listCatalog();
    for (const load of [offline, fetcher]) {
      const result = await new SkillStore({ ...options, fetcher: load }).listCatalog();
      assert.equal(result.source.mode, 'bundled-fallback');
      assert.equal(result.skills.length, bundled.skills.length);
    }
  }
});

test('desktop rejects same-origin prefix changes and cross-origin bases before caching', async t => {
  for (const hostedBaseUrl of ['https://releases.open-design.ai/other', 'https://other.invalid/open-tv/skills']) {
    const options = await fixture(t);
    const store = new SkillStore({ ...options, fetcher: async () => Response.json({ ...newer, hostedBaseUrl }) });
    assert.equal((await store.listCatalog()).source.mode, 'bundled-fallback');
    assert.equal((await new SkillStore({ ...options, fetcher: offline }).listCatalog()).source.mode, 'bundled-fallback');
  }
});

test('install reuses only matching bundled hashes and verifies changed objects before writing', async t => {
  const options = await fixture(t);
  const manifest = structuredClone(newer);
  const skill = manifest.skills[0]!;
  const file = skill.files.find(f => f.path === 'SKILL.md')!;
  const content = '# Online revision';
  file.bytes = Buffer.byteLength(content);
  file.sha256 = createHash('sha256').update(content).digest('hex');
  file.objectKey = 'objects/' + file.sha256;
  const requests: string[] = [];
  let tamper = true;
  const store = new SkillStore({ ...options, fetcher: async url => {
    if (String(url) === DEFAULT_HOSTED_SKILLS_CATALOG_URL) return Response.json(manifest);
    requests.push(String(url));
    return new Response(tamper ? 'tampered' : content);
  } });
  const install = () => store.installSkillsToHost({ host: 'agents', skillIds: [skill.id] });
  await assert.rejects(install, /SHA-256 verification failed/);
  tamper = false;
  const result = await install();
  const target = path.join(result.skillsDirectory, skill.id);
  assert.equal(await readFile(path.join(target, 'SKILL.md'), 'utf8'), content);
  const objectUrl = manifest.hostedBaseUrl + '/' + file.objectKey;
  assert.deepEqual(requests, [objectUrl, objectUrl]);
  assert.deepEqual(await readFile(path.join(target, 'assets/cover.webp')),
    await readFile(path.join(DEFAULT_SKILLS_DIR, skill.id, 'assets/cover.webp')));
});

test('skills sync advances generatedAt on changes and preserves it on repeat runs', async t => {
  const { homeDir } = await fixture(t);
  await cp(DEFAULT_SKILLS_DIR, homeDir, { recursive: true });
  const before = '2000-01-01T00:00:00.000Z';
  await writeFile(path.join(homeDir, 'catalog.json'), JSON.stringify({ ...bundled, generatedAt: before }));
  await writeFile(path.join(homeDir, bundled.skills[0]!.id, 'SKILL.md'), '# Updated');
  const updated = await syncSkillCatalog(homeDir);
  assert.ok(Date.parse(updated.generatedAt) > Date.parse(before));
  assert.equal((await syncSkillCatalog(homeDir)).generatedAt, updated.generatedAt);
});
