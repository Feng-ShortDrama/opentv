import assert from 'node:assert/strict';
import { access, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { selectQuickVoice } from '../server/projects/account-models.ts';
import { ProviderService } from '../server/providers/store.ts';
import { compatibleCatalog, readCompatibleCatalog } from '../shared/compatible-capabilities.ts';
import { speechVoiceState } from '../shared/speech-voices.ts';
import type { ModelDescriptor } from '../shared/types.ts';
import { VALID_MP3_BUFFER, VALID_WAV_BUFFER } from './fixtures/media.ts';

const providerId = 'speech-studio';
const request = { providerId, model: 'tts-1', prompt: 'Line' };
const audio = () => new Response(new Uint8Array(VALID_MP3_BUFFER), { headers: { 'Content-Type': 'application/octet-stream' } });

function alias(id: string, capabilities: ModelDescriptor['capabilities'] = {}): ModelDescriptor {
  return {
    id, name: id, displayName: id, providerId, providerKind: 'openai-compatible', modality: 'audio',
    categories: ['TEXT-TO-SPEECH'], costTier: 'standard', capabilities,
  };
}

async function setup(t: TestContext, customModels: ModelDescriptor[] = []) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-speech-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const baseUrl = `https://${path.basename(root)}.example/v1`;
  const service = new ProviderService(path.join(root, 'config.json'));
  await service.upsertProvider({ id: 'opendesign-account', enabled: false });
  await service.upsertProvider({ id: providerId, baseUrl, customModels, defaultAudioModel: 'tts-1' });
  const calls: RequestInit[] = [];
  const replies: (Response | Error)[] = [];
  const beforeDispatch = t.mock.fn(async () => {});
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === baseUrl + '/models') {
      const ids = ['tts-1', 'gpt-4o-mini-tts', 'whisper-1', 'mystery', 'audio-unknown', 'music-1', 'gpt-4o-transcribe'];
      return Response.json({ data: ids.map(id => ({ id })) });
    }
    calls.push(options);
    assert.equal(url, baseUrl + '/audio/speech');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    assert.ok(reply, 'unexpected dispatch');
    return reply;
  });
  return { root, service, calls, replies, beforeDispatch };
}

test('explicit speech protocol enables aliases, while conflicting tasks and protocols stay unavailable', () => {
  const channel = {
    providerId, baseUrl: 'https://studio.example',
    customModels: [
      alias('tts-1', { acceptsVoiceId: true, voiceRequired: true }),
      alias('studio-music'), alias('speech-to-text'), alias('speech_to_text'), alias('studio-sfx'),
      alias('transcriber-alias'), alias('other-protocol'), alias('music-mode'),
    ],
  };
  const rows = readCompatibleCatalog([
    { id: 'transcriber-alias', task: 'transcription' },
    { id: 'tts-1-hd', task: 'speech_to_text' }, { id: 'gpt-4o-mini-tts', type: 'transcribe' },
    { id: 'other-protocol', protocol: 'elevenlabs-music' },
    { id: 'music-mode', supported_modes: ['text-to-music'] },
    { id: 'narrator', protocol: 'openai-speech' }, { id: 'unknown', type: 'tts' },
  ]);
  const models = compatibleCatalog(channel, rows);
  assert.deepEqual(models.filter(m => m.available !== false).map(m => m.id), ['tts-1', 'narrator']);
  assert.equal(speechVoiceState(models[0], {}).blocked, true);
  assert.equal(selectQuickVoice(models[0], { voiceId: 'studio-id' }), 'studio-id');
  assert.ok(models.filter(m => m.available === false).every(m => !m.categories.includes('TEXT-TO-SPEECH')));
});

test('output metadata vetoes TTS for known models and aliases in both catalog locations', () => {
  const channel = { providerId, baseUrl: 'https://studio.example', customModels: [alias('narrator')] };
  for (const task of ['speech-to-text', 'speech_to_text', 'transcribe', 'stt', 'asr', 'music', 'sound-effects']) {
    const rows = readCompatibleCatalog([
      { id: 'tts-1', output_modalities: [task] },
      { id: 'gpt-4o-mini-tts', capabilities: { audio_output: false } },
      { id: 'tts-1-hd', architecture: { output_modalities: [task] } },
      { id: 'narrator', task: 'speech', output_modalities: ['audio'], architecture: { output_modalities: [task] } },
    ]);
    for (const model of compatibleCatalog(channel, rows)) {
      assert.equal(model.available, false, task);
      assert.deepEqual(model.supportedModes, []);
      assert.notEqual(model.compatible?.protocol, 'openai-speech');
    }
  }
});

test('compatible speech keeps an explicit custom voice and counts Unicode code points before dispatch', async t => {
  const model = 'studio-narrator';
  const entry = alias(model, { acceptsVoiceId: true, voiceRequired: true, maxTextLength: 3 });
  const { service, calls, replies, beforeDispatch } = await setup(t, [entry]);
  const input = { ...request, model, mode: 'text_to_speech', prompt: '🌊海风', beforeDispatch };
  assert.equal(speechVoiceState(entry, {}).acceptsVoiceId, true);
  assert.equal(selectQuickVoice(entry, { voiceId: ' private ' }), 'private');
  assert.equal(speechVoiceState(entry, { voiceId: 'private', previousVoice: {
    model, providerId: 'another', voiceId: 'private', source: 'selected',
  } }).blocked, true);
  await assert.rejects(service.generateAudio(input), /voice/);
  await assert.rejects(service.generateAudio({ ...input, voice: 'private', prompt: '🌊海风 ' }), /3 characters/);
  await assert.rejects(service.generateAudio({ ...input, voice: 'private', prompt: '  ' }), /empty/);
  assert.equal(beforeDispatch.mock.callCount(), 0);
  replies.push(audio());
  const result = await service.generateAudio({ ...input, voice: ' private ' });
  assert.equal(beforeDispatch.mock.callCount(), 1);
  assert.equal(result.voiceId, 'private');
  assert.equal(result.outputs[0].mimeType, 'audio/mpeg');
  assert.deepEqual(result.outputs[0].buffer, VALID_MP3_BUFFER);
  assert.deepEqual(calls.map(call => JSON.parse(String(call.body))), [
    { model, input: input.prompt, voice: 'private', response_format: 'mp3' },
  ]);
});

test('compatible speech applies the standard text limit and keeps voice restrictions', async t => {
  const { service, replies, beforeDispatch, calls } = await setup(t, [
    alias('fixed', { voices: ['one'], acceptsVoiceId: true }), alias('built-in', { acceptsVoiceId: false }),
  ]);
  const prompt = '🌊'.repeat(4096);
  for (const model of ['fixed', 'built-in', 'tts-1']) {
    await assert.rejects(service.generateAudio({ ...request, model, voice: 'foreign', beforeDispatch }), /voice/);
  }
  await assert.rejects(service.generateAudio({ ...request, prompt: prompt + 'a', beforeDispatch }), /4096/);
  assert.equal(beforeDispatch.mock.callCount(), 0);
  replies.push(new Response(new Uint8Array(VALID_WAV_BUFFER), { headers: { 'content-type': 'audio/wav; charset=binary' } }));
  const result = await service.generateAudio({ ...request, prompt, beforeDispatch });
  assert.equal(result.outputs[0].mimeType, 'audio/wav');
  assert.deepEqual(result.outputs[0].buffer, VALID_WAV_BUFFER);
  assert.equal(JSON.parse(String(calls[0].body)).voice, 'alloy');
});

test('unknown models and non-speech requests never dispatch, even with a voiceover track or TTS default', async t => {
  const { service, beforeDispatch, calls } = await setup(t, [
    { ...alias('disabled'), available: false },
    { ...alias('other'), compatible: { source: 'manual', protocol: 'openai-transcription', declared: { audioTask: 'transcription' } } },
  ]);
  for (const model of ['mystery', 'audio-unknown', 'absent', 'whisper-1', 'gpt-4o-transcribe', 'music-1', 'disabled', 'other']) {
    await assert.rejects(service.generateAudio({ ...request, model, beforeDispatch }));
  }
  for (const mode of ['transcription', 'speech-to-text', 'text-to-music', 'text-to-sfx', 'unknown']) {
    await assert.rejects(service.generateAudio({ ...request, mode, audioTrackKind: 'voiceover', beforeDispatch }), /TTS|sound effect/i);
  }
  for (const audioTrackKind of ['bgm', 'sfx'] as const) {
    await assert.rejects(service.generateAudio({ ...request, audioTrackKind, mode: 'text-to-speech', beforeDispatch }), /TTS|sound effect/i);
  }
  assert.equal(beforeDispatch.mock.callCount(), 0);
  assert.equal(calls.length, 0);
});

test('compatible speech rejects erroneous responses without saving, leaking the payload or resubmitting', async t => {
  const { root, service, replies, calls, beforeDispatch } = await setup(t);
  const saveToPath = path.join(root, 'speech.mp3');
  const error = { error: { message: 'private dialogue' } };
  for (const response of [
    Response.json(error), Response.json(error, { status: 429 }), new Response(null, { status: 202 }),
    new Response(null), new Response('<html>private dialogue</html>'),
    new Response(JSON.stringify(error), { headers: { 'Content-Type': 'audio/mpeg' } }),
    new Response(JSON.stringify(error), { headers: { 'Content-Type': 'application/octet-stream' } }),
    new DOMException('Timed out', 'TimeoutError'),
  ]) {
    const count = calls.length;
    replies.push(response);
    await assert.rejects(service.generateAudio({ ...request, saveToPath, beforeDispatch }), (err: Error) => {
      assert.doesNotMatch(err.message, /private dialogue/);
      return true;
    });
    assert.equal(calls.length, count + 1);
    assert.equal(beforeDispatch.mock.callCount(), count + 1);
    await assert.rejects(access(saveToPath), { code: 'ENOENT' });
  }
});
