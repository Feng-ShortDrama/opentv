import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';
import { clearAtlasCloudCaches, generateAtlasVideo } from '../server/providers/atlascloud.ts';
import { atlasVideoTimeoutMs } from '../server/providers/atlascloud-durations.ts';
import { CURATED_MODELS } from '../shared/model-presets.ts';

test('OpenDesign fixture restores preserved environment variables last', async t => {
  const environment = Reflect.get(process, 'env') as NodeJS.ProcessEnv;
  const priorSystemRoot = environment.SystemRoot;
  const priorNodeTestContext = environment.NODE_TEST_CONTEXT;
  environment.SystemRoot = 'fixture-system-root';
  environment.NODE_TEST_CONTEXT = 'fixture-test-context';
  const home = await mkdtemp(path.join(os.tmpdir(), 'opentv-env-'));
  const runtime = manageOpenDesignFixture(t, home);
  runtime.setEnvironment({ HOME: home });
  t.after(() => {
    if (priorSystemRoot === undefined) delete environment.SystemRoot;
    else environment.SystemRoot = priorSystemRoot;
    if (priorNodeTestContext === undefined) delete environment.NODE_TEST_CONTEXT;
    else environment.NODE_TEST_CONTEXT = priorNodeTestContext;
  });
  assert.equal(environment.SystemRoot, 'fixture-system-root');
  assert.equal(environment.NODE_TEST_CONTEXT, 'fixture-test-context');
});

test('curated HappyWan and Seedance presets expose upstream durations only on AtlasCloud', () => {
  const happy = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  const happyText = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/text-to-video')!;
  const happyReference = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/reference-to-video')!;
  const seedMini = CURATED_MODELS.find(m => m.id === 'bytedance/seedance-2.0-mini/image-to-video')!;
  const seed = CURATED_MODELS.find(m => m.id === 'bytedance/seedance-2.5/image-to-video')!;
  assert.equal(happy.providerId, 'atlascloud');
  assert.equal(seed.providerId, 'atlascloud');
  assert.deepEqual(happy.capabilities?.durations, Array.from({ length: 44 }, (_, index) => index + 2));
  assert.deepEqual(happyText.capabilities?.durations, happy.capabilities?.durations);
  assert.deepEqual(happyReference.capabilities?.durations, happy.capabilities?.durations);
  assert.deepEqual(seedMini.capabilities?.durations, Array.from({ length: 12 }, (_, index) => index + 4));
  assert.deepEqual(seed.capabilities?.durations, Array.from({ length: 27 }, (_, index) => index + 4));
  assert.equal(happy.capabilities?.defaultDuration, 5);
  assert.equal(seed.capabilities?.defaultDuration, 5);
  assert.equal(CURATED_MODELS.find(m => m.id === 'opendesign:happywan'), undefined);
});

test('AtlasCloud video timeout formula supports long static durations', () => {
  assert.equal(atlasVideoTimeoutMs(5), 300_000);
  assert.ok(atlasVideoTimeoutMs(45) > 300_000);
  assert.equal(atlasVideoTimeoutMs(200), 1_800_000);
});

test('AtlasCloud video polling timeout follows submitted payload duration', async t => {
  clearAtlasCloudCaches();
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    clearAtlasCloudCaches();
  });
  let submitted: Record<string, unknown> | undefined;
  let polling = false;
  const originalNow = Date.now;
  t.after(() => { Date.now = originalNow; });
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/v1/models')) {
      return Response.json({ data: [{ model: 'alibaba/happywan/image-to-video', type: 'video', schema: 'https://schemas.test/happywan' }] });
    }
    if (url === 'https://schemas.test/happywan') {
      return Response.json({ properties: { duration: { enum: [5, 30], default: 5 }, prompt: { type: 'string' } } });
    }
    if (url.endsWith('/api/v1/model/generateVideo')) {
      submitted = JSON.parse(String(init?.body)) as Record<string, unknown>;
      polling = true;
      return Response.json({ data: { id: 'prediction-1' } });
    }
    if (url.endsWith('/api/v1/model/prediction/prediction-1')) {
      return Response.json({ data: { status: 'processing' } });
    }
    throw new Error(`Unexpected mock URL ${url}`);
  };
  let pollingClockReads = 0;
  Date.now = () => polling ? (pollingClockReads++ === 0 ? 0 : 1_000_000) : originalNow();
  await assert.rejects(generateAtlasVideo({
    baseUrl: 'https://atlas.test', apiKey: 'test-key', model: 'alibaba/happywan/image-to-video', prompt: 'waves',
    extraParams: { duration: 30 }, pollIntervalMs: 1,
  }), /timed out after 570s/);
  assert.equal(submitted?.duration, 30);
});
