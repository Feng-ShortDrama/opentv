import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { publishSkillCatalogToR2 } from '../scripts/publish-skills-r2.ts';
import { DEFAULT_SKILLS_DIR } from '../scripts/skills-catalog.ts';
import { DEFAULT_HOSTED_SKILLS_CATALOG_URL } from '../shared/skill-catalog.ts';

const commit = 'a'.repeat(40);
const preview = { commit, endpoint: '', bucket: '', dryRun: true };
const offline = {
  execute: async () => assert.fail('dry run called a subprocess'),
  currentMainCommit: async () => assert.fail('dry run queried remote main'),
  fetcher: async () => assert.fail('dry run made an HTTP request'),
};

test('skill publication is manual, main-only and keeps credentials out of the default preview', async () => {
  const url = new URL('../.github/workflows/publish-skill-catalog.yml', import.meta.url);
  const workflow = parse(await readFile(url, 'utf8'));
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  const { inputs } = workflow.on.workflow_dispatch;
  assert.deepEqual(Object.keys(inputs), ['dry_run']);
  assert.equal(inputs.dry_run.type, 'boolean');
  assert.equal(inputs.dry_run.default, true);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const job = workflow.jobs.publish;
  assert.equal(job.if, "github.repository == 'nexu-io/opendesign-tv' && github.ref == 'refs/heads/main'");
  assert.equal(job.env.OPENTV_SKILLS_PREFIX, 'open-tv/skills');
  assert.equal(job.env.OPENTV_SKILLS_PUBLIC_ORIGIN, 'https://releases.open-design.ai');
  const steps: { if?: string; run?: string; env?: Record<string, string> }[] = job.steps;
  const commands = steps.filter(step => step.run?.includes('skills:publish:r2'));
  assert.equal(commands.length, 2);
  const [dry, live] = commands;
  assert.ok(steps.slice(0, steps.indexOf(dry)).some(step => step.run === 'npm run skills:check'));
  assert.equal(dry.if, "github.event.inputs.dry_run != 'false'");
  assert.match(dry.run!, /--channel main --dry-run/);
  assert.equal(live.if, "github.event.inputs.dry_run == 'false'");
  assert.match(live.run!, /test "\$OPENTV_R2_BUCKET" = open-design-releases/);
  assert.match(live.run!, /test "\$RELEASES_ORIGIN" = "\$OPENTV_SKILLS_PUBLIC_ORIGIN"/);
  assert.match(live.run!, /--channel main/);
  assert.doesNotMatch(live.run!, /--dry-run/);
  assert.equal(live.env?.AWS_ACCESS_KEY_ID, '${{ secrets.CLOUDFLARE_R2_RELEASES_AK }}');
  assert.equal(live.env?.AWS_SECRET_ACCESS_KEY, '${{ secrets.CLOUDFLARE_R2_RELEASES_SK }}');
  assert.doesNotMatch(JSON.stringify(workflow, (_, value) => value === live ? undefined : value), /secrets\./);
});

test('offline preview lists exactly the keys and SHA-256 digests verified during promotion', async () => {
  const plan = await publishSkillCatalogToR2(preview, offline);
  assert.equal(plan.pointerUrl, DEFAULT_HOSTED_SKILLS_CATALOG_URL);
  const uploaded: Record<string, string> = {};
  const bytes = new Map<string, Buffer>();
  const options = { commit, endpoint: 'https://mock.r2.cloudflarestorage.com', bucket: 'mock-releases' };
  const deps = {
    currentMainCommit: async () => commit,
    execute: async (command: string, args: string[]) => {
      assert.equal(command, 'aws');
      const key = args[args.indexOf('--key') + 1];
      assert.match(key, /^open-tv\/skills\//);
      const body = await readFile(args[args.indexOf('--body') + 1]);
      uploaded[key] = createHash('sha256').update(body).digest('hex');
      bytes.set(key, body);
      return '';
    },
    fetcher: async (url: string | URL | Request) => {
      const key = new URL(String(url)).pathname.slice(1);
      return new Response(new Uint8Array(bytes.get(key)!));
    },
  };
  const result = await publishSkillCatalogToR2(options, deps);
  assert.deepEqual(result.objectSha256, plan.objectSha256);
  assert.deepEqual(plan.objectSha256, uploaded);
  const snapshot = `open-tv/skills/snapshots/${commit}/catalog.json`;
  const pointer = 'open-tv/skills/main/catalog.json';
  assert.deepEqual(Object.keys(uploaded).slice(-2), [snapshot, pointer]);
  assert.equal(uploaded[snapshot], uploaded[pointer]);
  for (const key of plan.uploadedObjects) assert.equal(key, `open-tv/skills/objects/${uploaded[key]}`);

  for (const [status, error] of [[206, /HTTP 206/], [200, /SHA-256 mismatch/]] as const) {
    await assert.rejects(publishSkillCatalogToR2(options, {
      ...deps,
      fetcher: async url => String(url) === plan.pointerUrl
        ? new Response(status === 200 ? 'stale' : new Uint8Array(bytes.get(pointer)!), { status })
        : deps.fetcher(url),
    }), error);
  }
});

test('offline preview rejects an unregistered MCP tool', async t => {
  const skillsDir = await mkdtemp(path.join(tmpdir(), 'skill-preview-'));
  t.after(() => rm(skillsDir, { recursive: true, force: true }));
  await cp(DEFAULT_SKILLS_DIR, skillsDir, { recursive: true });
  const file = path.join(skillsDir, 'catalog.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.skills[0].mcpTools.push('opentv_missing_tool');
  await writeFile(file, JSON.stringify(manifest));
  await assert.rejects(publishSkillCatalogToR2({ ...preview, skillsDir }, offline), /unknown MCP tool "opentv_missing_tool"/);
});
