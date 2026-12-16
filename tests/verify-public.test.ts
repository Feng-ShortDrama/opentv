import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse, stringify } from 'yaml';
import { plan, sums } from '../scripts/release/manifest.ts';
import { verifyPublic } from '../scripts/release/verify-public.ts';

const version = '1.2.3';
const prefix = 'OpenDesign-TV-' + version + '-';
const dmg = [prefix + 'mac-x64.dmg', prefix + 'mac-arm64.dmg'];
const zips = dmg.map(name => name.replace('.dmg', '.zip'));
const win = prefix + 'win-x64-setup.exe';
const digest = 'a'.repeat(64);

function fixture(prerelease = false, installersOnly = false) {
  const names = [...dmg, win, sums, ...(installersOnly ? [] : [...zips, 'latest-mac.yml', 'latest.yml'])];
  const manifest = plan({
    tag_name: 'v' + version, draft: false, prerelease, published_at: '2026-12-01T00:00:00Z',
    assets: names.map(name => ({ name, size: 107, digest: 'sha256:' + digest })),
  }, 'https://releases.example.org');
  const root = 'https://releases.example.org/opentv/desktop/' + (prerelease ? 'test' : 'stable') + '/';
  const mirror = 'https://mirror.inner.nexu.space/f/opentv/' + (prerelease ? 'prerelease' : 'stable') + '/' + version + '/';
  function readFeed(name: string) {
    const files = (name === 'latest.yml' ? [win] : zips).map(file => ({ url: version + '/' + file }));
    return stringify({ version, files, path: files[0].url });
  }
  const calls: string[] = [];
  const responses = new Map<string, () => Response>();
  for (const name of ['latest-mac.yml', 'latest.yml']) {
    responses.set(root + name, () => new Response(readFeed(name), { headers: { 'Cache-Control': 'public, No-Cache' } }));
  }
  for (const name of [...dmg, win]) {
    responses.set(root + 'latest/' + name.replace('-' + version, ''), () => new Response(null, {
      headers: { 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Length': '107' },
    }));
    responses.set(mirror + name, () => new Response(null, {
      headers: { 'Content-Length': '107', 'X-Mirror-Sha256': digest },
    }));
  }
  for (const name of zips) {
    responses.set(root + version + '/' + name, () => new Response('x', {
      status: 206, headers: { 'Content-Range': 'bytes 0-0/107' },
    }));
  }
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    assert.equal(init?.redirect, 'error');
    assert.ok(init?.signal);
    if (url.endsWith('.zip')) assert.equal(new Headers(init.headers).get('Range'), 'bytes=0-0');
    if (!/\.(zip|yml)$/.test(url)) assert.equal(init.method, 'HEAD');
    return responses.get(url)!();
  };
  return { root, mirror, manifest, calls, responses, options: { request, pointersUpdated: true, readFeed, backoff: [] as number[] } };
}

test('checks both feeds, three aliases, two ZIP ranges and every card mirror on both channels', async () => {
  for (const prerelease of [false, true]) {
    const { manifest, options, calls, responses } = fixture(prerelease);
    assert.equal(await verifyPublic(manifest, options), 10);
    assert.deepEqual(calls.sort(), [...responses.keys()].sort());
  }
});

test('backfills check versioned URLs only and historical test installers need no ZIPs or feeds', async () => {
  const { manifest, options, calls } = fixture();
  assert.equal(await verifyPublic(manifest, { ...options, pointersUpdated: false }), 5);
  assert.ok(calls.every(url => url.includes('/' + version + '/')));
  const legacy = fixture(true, true);
  assert.equal(await verifyPublic(legacy.manifest, legacy.options), 6);
  await assert.rejects(verifyPublic(fixture(false, true).manifest, options), /Missing updater ZIP/);
});

test('rejects incorrect version, path and architecture order even when uploaded YAML matches the CDN', async () => {
  const { manifest, options } = fixture();
  for (const patch of [{ version: '1.2.2' }, { path: zips[0] }, { files: zips.toReversed().map(url => ({ url: version + '/' + url })) }]) {
    const readFeed = (name: string) => stringify({ ...parse(options.readFeed(name)), ...patch });
    await assert.rejects(verifyPublic(manifest, { ...options, readFeed }), /version, path or URL order/);
  }
});

test('rejects cached feeds, stale aliases, invalid ranges and unavailable or stale mirrors', async () => {
  const { manifest, options, responses, root, mirror } = fixture();
  const zip = root + version + '/' + zips[0];
  const cases: [string, () => Response, RegExp][] = [
    [root + 'latest.yml', () => new Response('wrong', { headers: { 'Cache-Control': 'no-cache-foo' } }), /Cache-Control/],
    [root + 'latest-mac.yml', () => new Response('stale', { headers: { 'Cache-Control': 'no-cache' } }), /differs/],
    [root + 'latest/OpenDesign-TV-win-x64-setup.exe', () => new Response(null, {
      headers: { 'Content-Disposition': 'attachment; filename="OpenDesign-TV-1.2.30-win-x64-setup.exe"', 'Content-Length': '107' },
    }), /Content-Disposition/],
    [zip, () => new Response('ignored range'), /HTTP 200/],
    [zip, () => new Response('x', { status: 206, headers: { 'Content-Range': 'bytes 0-0/108' } }), /Content-Range/],
    [zip, () => new Response('xx', { status: 206, headers: { 'Content-Range': 'bytes 0-0/107' } }), /oversized/],
    [mirror + win, () => new Response(null, { status: 403 }), /HTTP 403/],
    [mirror + win, () => new Response(null, { headers: { 'Content-Length': '107', 'X-Mirror-Sha256': 'b'.repeat(64) } }), /SHA-256/],
  ];
  for (const [url, response, error] of cases) {
    const original = responses.get(url)!;
    responses.set(url, response);
    await assert.rejects(verifyPublic(manifest, options), error);
    responses.set(url, original);
  }
});

test('retries only lagging endpoints and stops after the retry budget', async () => {
  const { manifest, options, responses, calls, root } = fixture();
  const url = root + 'latest.yml';
  const good = responses.get(url)!;
  let attempts = 0;
  responses.set(url, () => ++attempts === 1 ? new Response(null, { status: 404 }) : good());
  options.backoff = [1];
  await verifyPublic(manifest, options);
  assert.equal(calls.length, 11);
  calls.length = 0;
  responses.set(url, () => { throw new Error('timeout'); });
  await assert.rejects(verifyPublic(manifest, options), /timeout/);
  assert.equal(calls.filter(call => call === url).length, 2);
});

test('only a verified full sync can prune or notify, and verification runs without credentials', () => {
  const workflow = parse(readFileSync(new URL('../.github/workflows/release-sync.yml', import.meta.url), 'utf8'));
  const steps = workflow.jobs.sync.steps;
  const verify = steps.findIndex((step: { id?: string }) => step.id === 'verify');
  assert.ok(verify > steps.findIndex((step: { id?: string }) => step.id === 'upload'));
  assert.equal(steps[verify].run, 'node scripts/release/verify-public.ts');
  assert.match(steps[verify].if, /DRY_RUN == 'false'.*POINTERS_ONLY != 'true'.*steps.upload.outputs.synced == 'true'/);
  assert.deepEqual(steps[verify].env, { POINTERS_UPDATED: '${{ steps.upload.outputs.pointers_updated }}' });
  for (const action of ['prune', 'notify']) {
    const index = steps.findIndex((step: { run?: string }) => step.run?.endsWith('sync.ts ' + action));
    assert.ok(index > verify);
    assert.match(steps[index].if, /steps.verify.outcome == 'success'/);
  }
});
