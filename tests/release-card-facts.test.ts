import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { buildCard } from '../scripts/release/feishu-release-card.ts';
import { releaseFacts, withReleaseFacts } from '../scripts/release/feishu-release-facts.ts';
import { inspectRelease } from '../scripts/release/manifest.ts';

const snapshot = readFileSync(new URL('./fixtures/release-v0.1.1.json', import.meta.url), 'utf8');
const published = JSON.parse(snapshot);
const manifest = inspectRelease(published);

test('release facts show rollout scope, approver and Beijing time', () => {
  const at = '2026-12-16T01:48:02Z';
  assert.equal(releaseFacts({ actor: 'heggria', at }), '推送范围：全量\n审批人：heggria · 2026-12-16 09:48 北京时间');
  assert.equal(releaseFacts({ rollout: 100, actor: 'heggria', at }).split('\n')[0], '推送范围：全量');
  assert.equal(releaseFacts({ rollout: 20, actor: 'heggria', at }).split('\n')[0], '推送范围：灰度 20%');
  assert.equal(releaseFacts({ rollout: { mac: 100, windows: 100 }, at }).split('\n')[0], '推送范围：全量');
  assert.equal(releaseFacts({ rollout: { mac: 20, windows: 0 }, at }).split('\n')[0], '推送范围：macOS 20% · Windows 0%');
  // A rollback restores pointers, so the rollout line would be misleading.
  assert.equal(releaseFacts({ rollback: true, actor: 'release-bot', at }), '审批人：release-bot · 2026-12-16 09:48 北京时间');
  // Midnight UTC on New Year's Eve is already the next day and year in Beijing.
  assert.match(releaseFacts({ actor: 'a', at: '2026-12-31T16:05:00Z' }), /2027-01-01 00:05 北京时间/);
});

test('release facts drop untrusted actors and invalid times instead of rendering them', () => {
  for (const actor of ['', 'a b', '<at id=all></at>', '[x](https://example.org)', '-lead', 'x'.repeat(40), 'name\n推送范围：全量']) {
    assert.doesNotMatch(releaseFacts({ actor, at: '2026-12-16T01:48:02Z' }), /审批人：[^·]*[<[\n]/);
    assert.equal(releaseFacts({ actor, at: '2026-12-16T01:48:02Z' }), '推送范围：全量\n审批时间：2026-12-16 09:48 北京时间');
  }
  assert.equal(releaseFacts({ actor: 'heggria', at: 'not a date' }), '推送范围：全量\n审批人：heggria');
  assert.equal(releaseFacts({ actor: 'dependabot[bot]' }), '推送范围：全量\n审批人：dependabot[bot]');
});

test('cards gain a facts block after the highlights only when the workflow supplies them', () => {
  const card = buildCard(manifest, true, published.body);
  assert.deepEqual(withReleaseFacts(card, {}), card);
  assert.deepEqual(withReleaseFacts(card, { at: manifest.publishedAt }), card);
  const enriched = withReleaseFacts(card, { rollout: 20, actor: 'heggria', at: manifest.publishedAt });
  const elements = enriched.card.body.elements;
  assert.equal(elements.length, card.card.body.elements.length + 1);
  assert.deepEqual(elements[0], card.card.body.elements[0]);
  assert.deepEqual(elements[1], {
    tag: 'markdown', text_size: 'notation',
    content: releaseFacts({ rollout: 20, actor: 'heggria', at: manifest.publishedAt }),
  });
  assert.deepEqual(elements.slice(2), card.card.body.elements.slice(1));
  // The input card is not mutated, so previews and deliveries cannot drift.
  assert.equal(card.card.body.elements.length, elements.length - 1);
});

function runCard(env: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'opentv-facts-'));
  try {
    const dir = join(root, 'opentv-release');
    mkdirSync(dir);
    writeFileSync(join(dir, 'latest.json'), JSON.stringify(manifest));
    writeFileSync(join(dir, 'github.json'), snapshot);
    const result = spawnSync(process.execPath, ['scripts/release/sync.ts', 'card'], {
      encoding: 'utf8', env: { RUNNER_TEMP: root, SYNCED: 'true', ...env },
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(readFileSync(join(dir, 'card.json'), 'utf8'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('sync card previews include the triggering actor, rollout and publication time', () => {
  const card = runCard({ RELEASE_ACTOR: 'heggria', MAC_PERCENTAGE: '30', WINDOWS_PERCENTAGE: '0' });
  assert.deepEqual(card, withReleaseFacts(buildCard(manifest, true, published.body), {
    rollout: { mac: 30, windows: 0 }, actor: 'heggria', at: manifest.publishedAt,
  }));
  assert.match(JSON.stringify(card), /推送范围：macOS 30% · Windows 0%/);
  assert.match(JSON.stringify(card), /审批人：heggria · \d{4}-\d{2}-\d{2} \d{2}:\d{2} 北京时间/);
});

test('release sync passes the triggering actor to card previews and Feishu delivery', () => {
  const workflow = parse(readFileSync(new URL('../.github/workflows/release-sync.yml', import.meta.url), 'utf8'));
  const steps: { name?: string; env?: Record<string, string> }[] = workflow.jobs.sync.steps;
  for (const name of ['Preview unsigned Feishu card', 'Notify Feishu if configured']) {
    const step = steps.find(s => s.name === name);
    assert.equal(step?.env?.RELEASE_ACTOR, '${{ github.triggering_actor }}', name);
  }
});
