import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ProjectStore } from '../server/projects/store.ts';
import { clearAtlasCloudCaches } from '../server/providers/atlascloud.ts';
import { createWorkflowProviderAdapter, ProviderService } from '../server/providers/store.ts';
import { WorkflowExecutor } from '../server/workflows/executor.ts';
import { speechVoiceState } from '../shared/model-capabilities.ts';

const qwen = 'alibaba/qwen-audio-3.1-tts-flash/text-to-speech';
const eleven = 'elevenlabs/v4-turbo/text-to-speech';

for (const [model, voice, expected] of [
  [qwen, { enum: ['first', 'chosen'], default: 'chosen' }, 'chosen'],
  [eleven, { enum: ['first', 'chosen'] }, 'chosen'],
  [qwen, { type: 'string', default: 'named' }, 'named'],
  [eleven, { type: 'string' }, 'custom'],
] as const) {
  test(`OPEND-7130: Atlas ${model} voice schema ${JSON.stringify(voice)} survives a second take`, async t => {
    clearAtlasCloudCaches();
    const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-voices-'));
    t.after(async () => {
      clearAtlasCloudCaches();
      await rm(root, { recursive: true, force: true });
    });
    const calls: string[] = [];
    const schema = 'https://static.atlascloud.ai/model/schema/test-voice.json';
    const url = 'https://media.example/speech.mp3';
    t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
      if (input.endsWith('/api/v1/models')) return Response.json({ data: [{ model, type: 'audio', schema }] });
      if (input === schema) return Response.json({ components: { schemas: {
        Input: { properties: { voice }, required: ['voice'] },
      } } });
      if (input.endsWith('/api/v1/model/generateAudio')) {
        calls.push(JSON.parse(String(init?.body)).voice);
        return Response.json({ data: { id: 'sample', status: 'completed', outputs: [url] } });
      }
      if (input === url) return new Response('voice', { headers: { 'content-type': 'audio/mpeg' } });
      throw new Error('Unexpected mock URL: ' + input);
    });
    const service = new ProviderService(path.join(root, 'config.json'));
    await service.upsertProvider({ id: 'opendesign-account', enabled: false });
    const providerId = 'atlascloud';
    await service.upsertProvider({ id: providerId, apiKey: 'offline' });
    const entry = (await service.listModels({ providerId, modality: 'audio' })).find(m => m.id === model)!;
    const store = new ProjectStore(root);
    const { project, canvas } = await store.createProject({ name: 'Speech' });
    const { node } = await store.addNode(project.id, canvas.id, {
      type: 'audio', data: { model, providerId, mode: 'text-to-speech', prompt: 'First' },
    });
    const executor = new WorkflowExecutor(store, createWorkflowProviderAdapter(service));
    const run = () => executor.runNode(project.id, canvas.id, node.id);
    if (!('default' in voice)) {
      assert.equal(speechVoiceState(entry, {}).blocked, true);
      await assert.rejects(run(), /supported voice/);
      assert.deepEqual(calls, []);
      await store.updateNode(project.id, canvas.id, node.id, { data: { voiceId: expected, speakerVoice: expected } });
    }
    await run();
    const saved = (await store.getCanvas(project.id, canvas.id)).nodes[0].data;
    assert.equal(saved.takeHistory?.at(-1)?.voiceId, expected);
    assert.equal(speechVoiceState(entry, saved).blocked, false);
    assert.equal(speechVoiceState(entry, saved).voice, expected);
    if ('enum' in voice) assert.deepEqual(speechVoiceState(entry, {}).voices, voice.enum);
    await store.updateNode(project.id, canvas.id, node.id, { data: { prompt: 'Second' } });
    await run();
    assert.deepEqual(calls, [expected, expected]);
  });
}
