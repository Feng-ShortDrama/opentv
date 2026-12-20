import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';
import {
  clearAtlasCloudCaches,
  fetchAtlasCloudModels,
  generateAtlasVideo,
  testAtlasCloudConnection,
} from '../server/providers/atlascloud.ts';
import { atlasVideoTimeoutMs, withDurationSchema } from '../server/providers/atlascloud-durations.ts';
import { CURATED_MODELS } from '../shared/model-presets.ts';

test('OpenDesign fixture keeps SystemRoot and NODE_TEST_CONTEXT by default', async t => {
  const environment = Reflect.get(process, 'env') as NodeJS.ProcessEnv;
  const priorSystemRoot = environment.SystemRoot;
  const priorNodeTestContext = environment.NODE_TEST_CONTEXT;
  t.after(() => {
    if (priorSystemRoot === undefined) delete environment.SystemRoot;
    else environment.SystemRoot = priorSystemRoot;
    if (priorNodeTestContext === undefined) delete environment.NODE_TEST_CONTEXT;
    else environment.NODE_TEST_CONTEXT = priorNodeTestContext;
  });
  environment.SystemRoot = 'fixture-system-root';
  environment.NODE_TEST_CONTEXT = 'fixture-test-context';
  const home = await mkdtemp(path.join(os.tmpdir(), 'opentv-env-'));
  const runtime = manageOpenDesignFixture(t, home);
  runtime.setEnvironment({ HOME: home });
  assert.equal(environment.SystemRoot, 'fixture-system-root');
  assert.equal(environment.NODE_TEST_CONTEXT, 'fixture-test-context');
});

test('AtlasCloud duration schema enters descriptor capabilities', () => {
  const model = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  const out = withDurationSchema(model, { duration: { enum: [2, 20, 45], default: 20 } });
  assert.deepEqual(out.capabilities?.durations, [2, 20, 45]);
  assert.equal(out.capabilities?.defaultDuration, 20);
});

test('AtlasCloud duration schema preserves curated defaults and accepts string defaults', () => {
  const model = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  const stringDefault = withDurationSchema(model, { duration: { enum: [2, 20, 45], default: '20' } });
  assert.equal(stringDefault.capabilities?.defaultDuration, 20);
  assert.equal(stringDefault.defaultParams?.duration, 20);
  const missingDefault = withDurationSchema(model, { duration: { enum: [2, 5, 45] } });
  assert.equal(missingDefault.capabilities?.defaultDuration, 5);
  assert.equal(missingDefault.defaultParams?.duration, 5);
});

test('AtlasCloud duration schema expands bounded integer ranges', () => {
  const model = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  const ranged = withDurationSchema(model, { duration: { type: 'integer', minimum: 4, maximum: 30, default: '5' } });
  assert.deepEqual(ranged.capabilities?.durations, Array.from({ length: 27 }, (_, index) => index + 4));
  assert.equal(ranged.capabilities?.defaultDuration, 5);
});

test('curated HappyWan and Seedance presets expose upstream durations only on AtlasCloud', () => {
  const happy = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/image-to-video')!;
  const happyText = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/text-to-video')!;
  const happyReference = CURATED_MODELS.find(m => m.id === 'alibaba/happywan/reference-to-video')!;
  const seed = CURATED_MODELS.find(m => m.id === 'bytedance/seedance-2.5/image-to-video')!;
  assert.equal(happy.providerId, 'atlascloud');
  assert.equal(seed.providerId, 'atlascloud');
  assert.equal(Math.max(...(happy.capabilities?.durations ?? [])), 45);
  assert.deepEqual(happyText.capabilities?.durations, happy.capabilities?.durations);
  assert.deepEqual(happyReference.capabilities?.durations, happy.capabilities?.durations);
  assert.equal(Math.max(...(seed.capabilities?.durations ?? [])), 30);
  assert.equal(CURATED_MODELS.find(m => m.id === 'opendesign:happywan'), undefined);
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

test('AtlasCloud model schema hydration is bounded and preview skips schema fetches', async t => {
  clearAtlasCloudCaches();
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    clearAtlasCloudCaches();
  });
  let active = 0;
  let maxActive = 0;
  let schemaCalls = 0;
  const rows: Array<Record<string, unknown>> = [
    ...Array.from({ length: 10 }, (_, index) => ({
      model: `vendor/video-${index}`,
      type: 'video',
      schema: `https://schemas.test/video-${index}`,
    })),
    { model: 'alibaba/happywan/image-to-video', type: 'video', schema: 'https://schemas.test/happywan' },
    { model: 'atlascloud/video-upscaler', type: 'video', schema: 'https://schemas.test/upscaler' },
    { model: 'vendor/tts-0', type: 'audio', categories: ['text-to-speech'], schema: 'https://schemas.test/tts' },
    { model: 'opendesign:happywan', type: 'video', schema: 'https://schemas.test/opendesign' },
  ];
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.endsWith('/api/v1/models')) return Response.json({ data: rows });
    if (url.startsWith('https://schemas.test/')) {
      schemaCalls++;
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 2));
      active--;
      if (url.endsWith('/happywan')) return Response.json({ properties: { duration: { enum: [5, 10], default: 5 } } });
      if (url.endsWith('/tts')) return Response.json({ properties: { voice: { enum: ['alloy'], default: 'alloy' } } });
      return Response.json({ properties: { target_resolution: { enum: ['1080p'] } } });
    }
    return Response.json({ data: { choices: [] } });
  };
  const models = await fetchAtlasCloudModels({ baseUrl: 'https://atlas.test', forceRefresh: true });
  assert.ok(models.every(model => model.providerKind === 'atlascloud'));
  assert.equal(models.some(model => model.id.startsWith('opendesign:')), false);
  assert.ok(maxActive <= 8, `schema concurrency was ${maxActive}`);
  assert.equal(schemaCalls, 3);
  assert.deepEqual(
    models.find(model => model.id === 'alibaba/happywan/image-to-video')?.capabilities?.durations,
    [5, 10],
  );
  assert.equal(models.find(model => model.id === 'vendor/video-0')?.capabilities?.durations, undefined);
  schemaCalls = 0;
  await testAtlasCloudConnection({ baseUrl: 'https://atlas.test', apiKey: 'test-key' });
  assert.equal(schemaCalls, 0);
});

test('AtlasCloud aborts do not populate the catalog cache', async t => {
  clearAtlasCloudCaches();
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    clearAtlasCloudCaches();
  });
  let catalogCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/v1/models')) {
      catalogCalls++;
      return Response.json({ data: [{ model: 'alibaba/happywan/image-to-video', type: 'video', schema: 'https://schemas.test/abort' }] });
    }
    if (url === 'https://schemas.test/abort') {
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
      });
    }
    throw new Error(`Unexpected mock URL ${url}`);
  };
  await assert.rejects(
    fetchAtlasCloudModels({ baseUrl: 'https://atlas.test', forceRefresh: true, signal: AbortSignal.timeout(10) }),
    /aborted|TimeoutError/i,
  );
  await fetchAtlasCloudModels({ baseUrl: 'https://atlas.test', preview: true });
  assert.equal(catalogCalls, 2);
});

test('AtlasCloud catalog schema hydration has a total time budget', { timeout: 15_000 }, async t => {
  clearAtlasCloudCaches();
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    clearAtlasCloudCaches();
  });
  const rows = CURATED_MODELS
    .filter(model => model.providerKind === 'atlascloud' && model.modality === 'video')
    .map(model => ({ model: model.id, type: 'video', schema: `https://schemas.test/slow-${model.id}` }));
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/v1/models')) return Response.json({ data: rows });
    if (url.startsWith('https://schemas.test/slow-')) {
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
      });
    }
    throw new Error(`Unexpected mock URL ${url}`);
  };
  const started = Date.now();
  const models = await fetchAtlasCloudModels({ baseUrl: 'https://atlas.test', forceRefresh: true });
  assert.ok(Date.now() - started < 12_000);
  assert.ok(models.some(model => model.id === 'alibaba/happywan/image-to-video'));
});

test('AtlasCloud generation hydrates only the target schema', async t => {
  clearAtlasCloudCaches();
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  t.after(() => {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    clearAtlasCloudCaches();
  });
  const target = 'alibaba/happywan/image-to-video';
  const other = 'bytedance/seedance-2.5/image-to-video';
  let schemaCalls = 0;
  let polling = false;
  let pollingClockReads = 0;
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.endsWith('/api/v1/models')) {
      return Response.json({ data: [
        { model: target, type: 'video', schema: 'https://schemas.test/target' },
        { model: other, type: 'video', schema: 'https://schemas.test/other' },
      ] });
    }
    if (url.startsWith('https://schemas.test/')) {
      schemaCalls++;
      return Response.json({ properties: { duration: { enum: [5, 30], default: 5 }, prompt: { type: 'string' } } });
    }
    if (url.endsWith('/api/v1/model/generateVideo')) {
      polling = true;
      return Response.json({ data: { id: 'target-prediction' } });
    }
    if (url.endsWith('/api/v1/model/prediction/target-prediction')) return Response.json({ data: { status: 'processing' } });
    throw new Error(`Unexpected mock URL ${url}`);
  };
  Date.now = () => polling ? (pollingClockReads++ === 0 ? 0 : 1_000_000) : originalNow();
  await assert.rejects(generateAtlasVideo({
    baseUrl: 'https://atlas.test', apiKey: 'test-key', model: target, prompt: 'waves',
    extraParams: { duration: 30 }, pollIntervalMs: 1,
  }), /timed out after 570s/);
  assert.equal(schemaCalls, 1);
});

test('AtlasCloud video polling timeout follows submitted duration', async t => {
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
      return Response.json({ properties: { duration: { type: 'integer', minimum: 4, maximum: 30, default: 5 }, prompt: { type: 'string' } } });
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
    extraParams: { duration: 45 }, pollIntervalMs: 1,
  }), /timed out after 570s/);
  assert.deepEqual(submitted?.duration, 30);
  assert.equal(atlasVideoTimeoutMs(30), 570_000);
});
