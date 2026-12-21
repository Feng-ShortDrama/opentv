import type { ModelDescriptor } from '../../shared/types.ts';
import { validateProviderMediaInput } from '../media/validate-media.ts';

export function isSpeechRequest(mode?: string, track?: string): boolean {
  return (!track || track === 'voiceover') &&
    (!mode?.trim() || /^(?:text-to-speech|tts|speech|voiceover)$/i.test(mode.trim().replaceAll('_', '-')));
}

export function validateSpeechInput(model: ModelDescriptor, input: string): void {
  const protocol = model.compatible?.protocol;
  if (model.providerKind !== 'openai-compatible' || model.modality !== 'audio' || model.available === false ||
      !model.categories.includes('TEXT-TO-SPEECH') || !model.supportedModes?.includes('text-to-speech') ||
      protocol !== 'openai-speech') {
    throw new Error(`Provider "${model.providerId}" does not support compatible TTS for "${model.id}".`);
  }
  if (!input.trim()) throw new Error('Speech text is empty.');
  // Count the exact string sent, including whitespace used for pacing.
  const max = model.capabilities?.maxTextLength ?? 4096;
  if (!Number.isSafeInteger(max) || max < 1 || Array.from(input).length > max) {
    throw new Error(`Compatible TTS input exceeds ${max} characters.`);
  }
}

export async function readSpeechResponse(response: Response, format: string, signal: AbortSignal) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (response.status !== 200 || (type && !type.startsWith('audio/') && type !== 'application/octet-stream')) {
    // Gateway errors can echo the request body and credentials, even on HTTP 200.
    await response.body?.cancel();
    throw new Error(`Compatible TTS failed (HTTP ${response.status}). Expected binary audio.`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  // A proxy may label an error envelope as audio or omit Content-Type entirely.
  await validateProviderMediaInput(buffer, 'audio', { signal, label: 'TTS' });
  const mimeType = type?.startsWith('audio/') ? type : format === 'wav' ? 'audio/wav' : 'audio/mpeg';
  return { buffer, mimeType };
}
