import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeGrants, activePeriod, campaignRate, outputCount, confirmedWaiver, equivalentRate, membershipConfig } from '../shared/tv-membership.ts';
import fixture from './fixtures/tv-membership.json' with { type: 'json' };

test('Member campaign dates are half open and each tier shares one resolution cap across intervals', () => {
  const event = membershipConfig.parse(fixture).campaign!;
  assert.ok(activePeriod(event, Date.parse(event.startsAt)));
  assert.ok(!activePeriod(event, Date.parse(event.endsBefore)));
  for (const id of event.models) {
    const caps = event.terms.filter(t => t.model === id).map(t => t.unlimited!);
    assert.deepEqual(caps.map(c => [c.resolution, c.durationSeconds, c.month, c.year]), [
      ['720p', 5, 7, 14], ['720p', 10, 7, 30], ['1080p', 20, 14, 90],
    ]);
  }
});

test('Keep the later expiry, show both benefits, and prefer unlimited', () => {
  const base = { model: 'example', campaignId: 'launch', startsAt: new Date(0).toISOString(), endsBefore: new Date(900).toISOString() };
  const first = { ...base, kind: 'discount' as const, discountPercent: 50 };
  const second = { ...base, kind: 'unlimited' as const, concurrency: 1 };
  assert.deepEqual(activeGrants([first, second, { ...second, endsBefore: new Date(500).toISOString() }], 100), [second, first]);
  assert.deepEqual(activeGrants([first, second], 900), []);
});

test('Zero requires explicit unexpired model and workspace waiver evidence', () => {
  const q = { model: 'm', workspace_id: 'w', exact: true, credits: 0, max_concurrent_tasks: 1,
    quote_expires_at: new Date(2000).toISOString(), waiver_applied: true };
  assert.equal(confirmedWaiver(q, 'w', 'm', 1000)?.costUsd, 0);
  assert.equal(confirmedWaiver(q, 'x', 'm', 1000), undefined);
  assert.equal(confirmedWaiver(q, 'w', 'm-other', 1000), undefined);
  assert.equal(confirmedWaiver(q, 'w', 'm', 2000), undefined);
  assert.equal(confirmedWaiver({ ...q, waiver_applied: false }, 'w', 'm', 1000), undefined);
});

test('Compute with media credits only and omit missing denominators', () => {
  const offer = { tier: 'example', action: 'purchase', interval: 'year' as const, dueUsd: 1200, renewalUsd: 2400 };
  const quote = { model: 'm', campaignId: 'launch', verified: true as const, expiresAt: new Date().toISOString(),
    resolution: '1080p', specification: '16:9', officialPerSecondUsd: 0.6, memberPerSecondUsd: 0.3, durationSeconds: 10 };
  assert.equal(equivalentRate(offer, quote), undefined);
  assert.equal(campaignRate(offer, quote, 50), undefined);
  const max = { ...offer, mediaUsd: 300 };
  assert.equal(campaignRate(max, quote, 40), undefined);
  assert.equal(campaignRate({ ...max, dueUsd: 0 }, quote, 50), undefined);
  assert.equal(campaignRate(max, quote, 50)?.savings, 83.3);
  assert.equal(campaignRate({ ...max, interval: 'month', dueUsd: 160, renewalUsd: 200 }, quote, 50)?.renewal, 0.2);
  assert.equal(equivalentRate({ ...offer, mediaUsd: 300 }, quote), 0.1);
});

test('Monthly output uses the regular unit rate, never the effective cash cost', () => {
  assert.equal(outputCount(300, 602640), 497);
  assert.equal(outputCount(300, 301320), 995);
  assert.equal(outputCount(300, 33600), 8928);
  assert.equal(outputCount(undefined, 602640), undefined);
  assert.equal(outputCount(0, 602640), undefined);
  assert.equal(outputCount(300, 0), undefined);
});

test('Shared plan perks keep exact variant durations and specs, excluding text models', async () => {
  const { readPlanPerks } = await import('../server/plan-perks.ts');
  const models = ['text', 'image', 'video'].map(kind => ({ id: kind, kind, name: kind }));
  const variants = [90, 365].map((yearlyUnlimitedDays, i) => ({
    id: 'ultra_' + (i ? 400 : 200), yearlyUnlimitedDays, monthlyUnlimitedDays: i ? 30 : 14,
    seriesDiscountPct: i ? 35 : 25, imageSpec: i ? '4K' : '2K', videoSpec: i ? '1080p·45s' : '1080p·20s',
  }));
  const campaign = { enabled: true, startsAt: fixture.campaign.startsAt, endsAt: fixture.campaign.endsBefore,
    unlimitedPerks: { highlightModelIds: ['text', 'image', 'video', 'video', 'unknown'] } };
  const access = models.map(m => ({ modelId: m.id, available: true, perk: 'unlimited',
    ultraSpecBind: m.kind === 'image' ? 'imgSpec' : m.kind === 'video' ? 'happywanSpec' : undefined }));
  const sample = { models, campaign, plans: [{ id: 'ultra', variants, campaignPerks: { eligible: true },
    modelGroups: [{ models: access }] }] };
  const perks = readPlanPerks(sample)!;
  assert.deepEqual(perks.plans[0].unlimited.map(row => row.spec), ['1080p·20s', '2K']);
  assert.deepEqual(perks.plans.map(p => [p.tier, p.unlimited[0].month, p.unlimited[0].year]),
    [['ultra_200', 14, 90], ['ultra_400', 30, 365]]);
  assert.equal(readPlanPerks({ ...sample, campaign: { ...campaign, enabled: false } }), undefined);
  assert.equal(readPlanPerks({}), undefined);
});
