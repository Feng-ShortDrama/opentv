import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import { VALID_MP4_BUFFER } from './fixtures/media.ts';
import { estimateModelGenerationCostUsd, quoteModelGenerationCostUsd } from '../shared/model-presets.ts';
import { normalizeOpenDesignRow } from '../server/providers/opendesign.ts';
import { createTv104Fixture, PLUS_MEDIA_MODELS } from './helpers/opendesign-workspace-fixture.ts';

const model = 'doubao-seedance-2-6-261215';
const pricing = {
  unit: '1m_tokens', display: '$3.2–$12.8 / 1M tokens',
  tiers: [
    { label: '1080p / false', rate_usd: 12.8 }, { label: '1080p / true', rate_usd: 7.7 },
    { label: '4k / false', rate_usd: 5.2 }, { label: '4k / true', rate_usd: 3.2 },
    { label: '720p / false', rate_usd: 11.7 }, { label: '720p / true', rate_usd: 7 },
  ],
};
const row = { model, kind: 'video', pricing };
const video = normalizeOpenDesignRow(row)!;
const spec = { durationSec: 10, resolution: '1080p', aspectRatio: '16:9' };

test('Seedance 2.6 keeps both token rates at each resolution and never infers a per-second rate', () => {
  assert.equal(video.priceUnit, '1m-tokens');
  assert.equal(video.priceUsd, undefined);
  for (const tier of pricing.tiers) {
    const [resolution, flag] = tier.label.split(' / ');
    const input = flag === 'true';
    const tokens = { '720p': 21600, '1080p': 48600, '4k': 194400 }[resolution]!;
    const cost = quoteModelGenerationCostUsd(video, {
      ...spec, resolution: resolution.toUpperCase(), hasVideoInput: input, inputVideoSeconds: input ? 5 : 0,
    });
    assert.equal(cost, Number((tokens * (input ? 13 : 10) * tier.rate_usd / 1e6).toFixed(6)));
  }
});

test('Seedance estimates use AMR dimensions, adaptive ratio, input weighting and per-clip flooring', () => {
  assert.equal(estimateModelGenerationCostUsd(video, { ...spec, count: 3 }), 18.6624);
  assert.equal(quoteModelGenerationCostUsd(video, { ...spec, aspectRatio: 'adaptive' }), 6.2208);
  assert.equal(quoteModelGenerationCostUsd(video, { ...spec, aspectRatio: '9:16' }), 6.2208);
  const tokens = Math.floor(1112 * 834 * 24 * (5 + 0.6 * 2) / 1024);
  assert.equal(quoteModelGenerationCostUsd(video, {
    resolution: '720p', aspectRatio: '4:3', durationSec: 5, inputVideoSeconds: 2, count: 2,
  }), tokens * 7 * 2 / 1e6);
  for (const actualCostUsd of [0, 0.12345]) {
    assert.equal(estimateModelGenerationCostUsd(video, { ...spec, actualCostUsd }), actualCostUsd);
  }
});

test('unpriced account videos and unsupported specs stay unknown, including malformed or incomplete tiers', () => {
  for (const tiers of [[], [pricing.tiers[1]], [pricing.tiers[0], pricing.tiers[0]],
    [{ label: '1080p / no', rate_usd: 1 }], [{ label: '1080p / false', rate_usd: -1 }]]) {
    const invalid = normalizeOpenDesignRow({ ...row, description: '$1/s', pricing: { ...pricing, tiers } })!;
    assert.equal(quoteModelGenerationCostUsd(invalid, spec), undefined);
    assert.equal(estimateModelGenerationCostUsd(invalid, spec), 0);
  }
  for (const override of [{ resolution: '480p' }, { aspectRatio: '5:3' }, { durationSec: -1 },
    { hasVideoInput: true }, { inputVideoSeconds: Number.NaN }]) {
    assert.equal(quoteModelGenerationCostUsd(video, { ...spec, ...override }), undefined);
  }
  const unknown = normalizeOpenDesignRow({ model: 'unlisted-video', kind: 'video' })!;
  assert.equal(estimateModelGenerationCostUsd(unknown, spec), 0);
});

test('account video orders keep unknown estimates separate from settled zero and priced takes', async t => {
  const { studio, url, state } = await createTv104Fixture(t);
  const rows = [
    { ...PLUS_MEDIA_MODELS[0], ...row, description: '' },
    { ...PLUS_MEDIA_MODELS[0], model: 'unlisted-video', description: '' },
  ];
  state.plusModels = [...PLUS_MEDIA_MODELS, ...rows];
  await studio.providers.setActiveOpenDesignWorkspace('ws_plus');
  const { project, canvas } = await studio.store.createProject({ name: 'Video pricing' });
  const runs = [model, 'unlisted-video', model];
  for (const [index, id] of runs.entries()) {
    state.videoCost = index === 2 ? 0 : null;
    const nodeId = 'video-' + index;
    await studio.store.addNode(project.id, canvas.id, {
      id: nodeId, type: 'video', data: { ...spec, aspectRatio: '16:9', nodeType: 'video', label: 'Video', status: 'idle',
        model: 'opendesign:' + id, providerId: 'opendesign-account', prompt: 'waves', mode: 'text-to-video' },
    });
    const response = await fetch(url + '/api/projects/' + project.id + '/canvases/' + canvas.id + '/nodes/' + nodeId + '/run?wait=1',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 200);
  }
  const { summary } = await (await fetch(url + '/api/analytics/usage')).json();
  assert.equal(summary.totalCostUsd, 6.2208);
  assert.equal(summary.unknownCostCount, 1);
  assert.equal(summary.settledCostUsd, 0);
  assert.equal(summary.totalGenerations, 3);
  const saved = await studio.store.getCanvas(project.id, canvas.id);
  assert.deepEqual(saved.nodes.map(node => node.data.takeHistory?.[0]?.costUsd), [6.2208, undefined, 0]);
});

test('video-to-video receipts include the probed input seconds, and direct results omit unknown amounts', async t => {
  const binaries = await resolveMediaBinaries();
  assert.ok(binaries.ffprobe);
  const { studio, state } = await createTv104Fixture(t, binaries);
  state.plusModels = [
    { ...row, capabilities: { max_input_videos: 1, resolutions: ['720p'], aspect_ratios: ['4:3'] } },
    { model: 'unlisted-video', kind: 'video' },
  ];
  state.videoCost = null;
  await studio.providers.setActiveOpenDesignWorkspace('ws_plus');
  const estimates: Array<number | undefined> = [];
  const result = await studio.providers.generateVideo({
    model: 'opendesign:' + model, prompt: 'waves', mode: 'video-to-video', resolution: '720p',
    duration: 5, aspectRatio: '4:3', video: VALID_MP4_BUFFER,
    onReceipt: async event => { estimates.push(event.estimatedCostUsd); },
  });
  const cost = Math.floor(1112 * 834 * 24 * 5.6 / 1024) * 7 / 1e6;
  assert.deepEqual(estimates, [cost, cost]);
  assert.equal(result.estimatedCostUsd, cost);
  const unknown = await studio.providers.generateVideo({
    model: 'opendesign:unlisted-video', prompt: 'waves', mode: 'text-to-video', duration: 5,
  });
  assert.equal(unknown.estimatedCostUsd, undefined);
});
