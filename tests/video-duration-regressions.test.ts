import assert from 'node:assert/strict';
import test from 'node:test';
import { withDurationSchema } from '../server/providers/atlascloud-durations.ts';
import { CURATED_MODELS, quoteModelGenerationCostUsd } from '../shared/model-presets.ts';

test('AtlasCloud duration schema enters descriptor capabilities', () => {
  const model = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  const out = withDurationSchema(model, { duration: { enum: [2, 20, 45], default: 20 } });
  assert.deepEqual(out.capabilities?.durations, [2, 20, 45]);
  assert.equal(out.capabilities?.defaultDuration, 20);
});

test('curated HappyWan and Seedance presets expose upstream durations only on AtlasCloud', () => {
  const happy = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  const seed = CURATED_MODELS.find(m => m.id === 'bytedance/seedance-2.5/image-to-video')!;
  assert.equal(happy.providerId, 'atlascloud');
  assert.equal(seed.providerId, 'atlascloud');
  assert.equal(Math.max(...(happy.capabilities?.durations ?? [])), 45);
  assert.equal(Math.max(...(seed.capabilities?.durations ?? [])), 30);
  assert.equal(CURATED_MODELS.find(m => m.id === 'opendesign:happywan'), undefined);
});

test('HappyWan quote scales linearly with seconds', () => {
  const model = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  assert.equal(quoteModelGenerationCostUsd(model, { durationSec: 20 }), quoteModelGenerationCostUsd(model, { durationSec: 5 })! * 4);
});

test('AtlasCloud video timeout scales with requested duration and caps at 30 minutes', async () => {
  const { atlasVideoTimeoutMs } = await import('../server/providers/atlascloud-durations.ts');
  assert.equal(atlasVideoTimeoutMs(5), 300_000);
  assert.ok(atlasVideoTimeoutMs(45) > 300_000);
  assert.equal(atlasVideoTimeoutMs(200), 1_800_000);
});

test('HappyWan duration catalog exposes choices beyond the legacy 10 second fallback', () => {
  const model = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  assert.ok(Math.max(...(model.capabilities?.durations ?? [])) > 10);
});
