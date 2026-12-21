import type { CompatibleModelDeclaration, ModelModality } from './types.ts';

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
}

function token(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().replaceAll('_', '-') : '';
}

function modality(value: unknown): ModelModality | undefined {
  switch (token(value)) {
    case 'llm': case 'chat': case 'text': return 'text';
    case 'image': case 'text-to-image': case 'image-to-image': return 'image';
    case 'video': case 'text-to-video': case 'image-to-video': return 'video';
    case 'audio': case 'speech': case 'tts': case 'text-to-speech':
    case 'music': case 'sfx': case 'sound-effects': case 'transcription': case 'asr': return 'audio';
  }
}

function audioTask(value: unknown): CompatibleModelDeclaration['audioTask'] {
  switch (token(value)) {
    case 'speech': case 'tts': case 'text-to-speech': return 'speech';
    case 'music': case 'text-to-music': return 'music';
    case 'sound-effects': case 'sfx': case 'text-to-sfx': return 'sound-effects';
    case 'transcription': case 'asr': case 'stt': return 'transcription';
  }
}

function flag(...values: unknown[]): boolean | undefined {
  return values.includes(false) ? false : values.includes(true) ? true : undefined;
}

function limit(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

// Read only recognized output metadata. Vision inputs do not imply image generation.
export function readCompatibleDeclaration(value: unknown): CompatibleModelDeclaration {
  const row = fields(value);
  const caps = fields(row.capabilities);
  const architecture = fields(row.architecture);
  const outputs = row.output_modalities ?? architecture.output_modalities;
  const output = Array.isArray(outputs) ? outputs.map(modality).find(Boolean) : undefined;
  const task = audioTask(row.task) ?? audioTask(row.type) ?? audioTask(row.modality);
  const modes = caps.supported_modes ?? row.supported_modes;
  return {
    modality: modality(row.modality) ?? modality(row.type) ?? (task ? 'audio' : output),
    audioTask: task,
    available: flag(row.available, row.enabled, caps.available, row.disabled === true ? false : undefined),
    supportedModes: Array.isArray(modes) ? modes.map(token).filter(Boolean) : undefined,
    supportsImageEdits: flag(caps.image_edits, caps.edits, caps.supportsImageEdits),
    supportsFirstFrame: flag(caps.first_frame, caps.input_reference, caps.supportsFirstFrame),
    supportsFirstLastFrame: flag(caps.first_last_frame, caps.supportsFirstLastFrame),
    supportsReferenceImages: flag(caps.reference_images, caps.supportsReferenceImages),
    supportsAudioOutput: flag(caps.audio_output, caps.supportsAudioOutput),
    maxInputImages: limit(caps.max_input_images ?? caps.max_reference_images ?? caps.maxInputImages),
    maxInputVideos: limit(caps.max_input_videos ?? caps.maxInputVideos),
  };
}
