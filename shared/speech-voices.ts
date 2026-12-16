import type { ModelDescriptor } from './types.ts';
import { canUseBuiltInVoice, speechSelection, type SpeechData } from './speech-selection.ts';

export function getSpeechVoices(model?: ModelDescriptor): string[] {
  if (model?.capabilities?.voices?.length) return model.capabilities.voices;
  if (model?.capabilities?.defaultVoice) return [model.capabilities.defaultVoice];
  if (model?.providerKind === 'atlascloud' && model.id.startsWith('google/gemini-') && model.id.endsWith('-tts')) {
    return ['Zephyr', 'Puck', 'Kore', 'Fenrir', 'Aoede'];
  }
  return [];
}

export function resolveSpeechVoice(model?: ModelDescriptor, ...candidates: unknown[]): string | undefined {
  const requested = candidates.find((value): value is string => typeof value === 'string' && !!value.trim());
  const voice = requested?.trim() || model?.capabilities?.defaultVoice?.trim();
  return voice && getSpeechVoices(model).includes(voice) ? voice : undefined;
}

export function speechVoiceState(model: ModelDescriptor | undefined, data: SpeechData) {
  const { requested, conflict, hasNamedVoice, hasHistory, source } = speechSelection(model, data);
  const voices = getSpeechVoices(model);
  const account = model?.providerKind === 'opendesign-account';
  const required = model?.capabilities?.voiceRequired;
  // A model with no voice parameter can record a voiceover without a voice ID on every take.
  const canUseBuiltIn = canUseBuiltInVoice(model);
  const builtIn = model && !voices.length && !required && !account &&
    (!hasNamedVoice || (canUseBuiltIn && data.voiceSource === 'built-in'));
  const acceptsVoiceId = model?.providerKind === 'atlascloud' && !!model.capabilities?.acceptsVoiceId;
  const needsConfirmation = Boolean(conflict || (!requested && hasHistory && !builtIn));
  const verified = needsConfirmation ? undefined : resolveSpeechVoice(model, requested);
  // An omitted enum (even with a default) cannot invalidate an explicit ID. Never carry
  // a different model's selection into an unlisted custom endpoint without confirmation.
  const prior = data.previousVoice;
  const inherited = prior && prior.voiceId === requested && (prior.model !== model?.id || prior.providerId !== model?.providerId);
  const unlisted = !verified && !needsConfirmation && !inherited && requested &&
    !model?.capabilities?.voices?.length && (account || acceptsVoiceId || (!required && model?.providerKind === 'openai-compatible'));
  const voice = verified || (unlisted ? requested : undefined);
  // A new account shot may have only a model ID while its individual schema is unavailable.
  // Defer to dispatch without choosing a voice, never bypass an existing shot's confirmation.
  const blocked = !voice && Boolean(requested || needsConfirmation || voices.length || required);
  const pendingVerification = account && !blocked && (Boolean(unlisted) || !voice);
  return { requested, voice, voices, source, blocked, needsConfirmation, pendingVerification, canUseBuiltIn, acceptsVoiceId } as const;
}

const ELEVENLABS_PRESET_VOICES = new Map<
  string,
  { name: string; gender: 'female' | 'male' | 'neutral' }
>([
  ['21m00Tcm4TlvDq8ikWAM', { name: 'Rachel', gender: 'female' }],
  ['pFZP5JQG7iQjIQuC4Bku', { name: 'Lily', gender: 'female' }],
  ['EXAVITQu4vr4xnSDxMaL', { name: 'Sarah', gender: 'female' }],
  ['9BWtsMINqrJLrRacOk9x', { name: 'Aria', gender: 'female' }],
  ['FGY2WhTYpPnrIDTdsKH5', { name: 'Laura', gender: 'female' }],
  ['XB0fDUnXU5powFXDhCwa', { name: 'Charlotte', gender: 'female' }],
  ['cgSgspJ2msm6clMCkdW9', { name: 'Jessica', gender: 'female' }],
  ['XrExE9yKIg1WjnnlVkGX', { name: 'Matilda', gender: 'female' }],
  ['AZnzlk1XvdvUeBnXmlld', { name: 'Domi', gender: 'female' }],
  ['MF3mGyEYCl7XYWbV9V6O', { name: 'Elli', gender: 'female' }],
  ['SAz9YHcvj6GT2YYXdXww', { name: 'River', gender: 'neutral' }],
  ['ErXwobaYiN019PkySvjV', { name: 'Antoni', gender: 'male' }],
  ['pNInz6obpgDQGcFmaJgB', { name: 'Adam', gender: 'male' }],
  ['TxGEqnHWrfWFTfGW9XjX', { name: 'Josh', gender: 'male' }],
  ['VR6AewLTigWG4xSOukaG', { name: 'Arnold', gender: 'male' }],
  ['yoZ06aMxZJJ28mfd3POQ', { name: 'Sam', gender: 'male' }],
  ['onwK4e9ZLuTAKqWW03F9', { name: 'Daniel', gender: 'male' }],
  ['JBFqnCBsd6RMkjVDRZzb', { name: 'George', gender: 'male' }],
  ['N2lVS1w4EtoT3dr4eOWO', { name: 'Callum', gender: 'male' }],
  ['iP95p4xoKVk53GoZ742B', { name: 'Chris', gender: 'male' }],
  ['nPczCjzI2devNBz1zQrb', { name: 'Brian', gender: 'male' }],
  ['cjVigY5qzO86Huf0OWal', { name: 'Eric', gender: 'male' }],
  ['bIHbv24MWmeRgasZH58o', { name: 'Will', gender: 'male' }],
  ['IKne3meq5aSn9XLyUdCD', { name: 'Charlie', gender: 'male' }],
  ['TX3LPaxmHKxFdv7VOQHJ', { name: 'Liam', gender: 'male' }],
  ['pqHfZKP75CvOlQylNhV4', { name: 'Bill', gender: 'male' }],
]);

export function speechVoiceLabel(id: string, isZh: boolean): string {
  const trimmed = id.trim();
  const eleven = ELEVENLABS_PRESET_VOICES.get(trimmed);
  if (eleven) {
    if (!isZh) return eleven.name;
    const role = eleven.gender === 'female' ? '女声' : eleven.gender === 'male' ? '男声' : '中性';
    return `${eleven.name} (${role})`;
  }
  const parts = /^(zh|en)_(female|male)_(.+)_uranus_bigtts$/.exec(trimmed);
  if (!parts) return trimmed.length > 16 ? `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}` : trimmed;
  const [, language, gender, name] = parts;
  return isZh
    ? `${language === 'zh' ? '中文' : '英语'}${gender === 'female' ? '女声' : '男声'} · ${name}`
    : `${language.toUpperCase()} ${gender} · ${name}`;
}

// Model-specific IDs from the AMR media SDK speech registry. Labels are for display only.
interface SpeechVoice {
  value: string;
  label: string;
  gender: 'female' | 'male';
}

const bytePlus: SpeechVoice[] = [
  { value: 'zh_female_vv_uranus_bigtts', label: 'Vivi', gender: 'female' },
  { value: 'zh_male_m191_uranus_bigtts', label: 'Kian', gender: 'male' },
  { value: 'zh_female_xiaohe_uranus_bigtts', label: 'Mindy', gender: 'female' },
  { value: 'zh_female_xiaoxue_uranus_bigtts', label: 'Lyla', gender: 'female' },
  { value: 'zh_female_liuchangnv_uranus_bigtts', label: 'Pearl', gender: 'female' },
  { value: 'zh_female_tianmeitaozi_uranus_bigtts', label: 'Freya', gender: 'female' },
  { value: 'zh_female_yuanqi_uranus_bigtts', label: 'Daisy', gender: 'female' },
];
const elevenLabs: SpeechVoice[] = [
  { value: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel', gender: 'female' },
  { value: 'JBFqnCBsd6RMkjVDRZzb', label: 'George', gender: 'male' },
  { value: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah', gender: 'female' },
  { value: 'pNInz6obpgDQGcFmaJgB', label: 'Adam', gender: 'male' },
  { value: 'nPczCjzI2devNBz1zQrb', label: 'Brian', gender: 'male' },
];
const gemini: SpeechVoice[] = [
  { value: 'Zephyr', label: 'Zephyr', gender: 'female' },
  { value: 'Puck', label: 'Puck', gender: 'male' },
  { value: 'Kore', label: 'Kore', gender: 'female' },
  { value: 'Fenrir', label: 'Fenrir', gender: 'male' },
  { value: 'Aoede', label: 'Aoede', gender: 'female' },
];

export function speechVoices(model = ''): SpeechVoice[] {
  const id = model.replace(/^opendesign:/, '');
  if (id === 'byteplus-tts-2') return bytePlus;
  if (id === 'elevenlabs-v3') return elevenLabs;
  if (/gemini.*tts/i.test(id)) return gemini;
  return [];
}

const presets = [...bytePlus, ...elevenLabs, ...gemini];

export function voiceLabel(value?: string): string | undefined {
  return presets.find(v => v.value === value)?.label ?? value;
}

// Keep custom IDs, but don't forward a known preset from another model after a switch.
export function compatibleVoice(model: string, voice?: string): string | undefined {
  const value = voice?.trim();
  const choices = speechVoices(model);
  if (!choices.length) return value || undefined;
  const preset = presets.find(v => v.value === value);
  if (preset && !choices.includes(preset)) return undefined;
  return value || undefined;
}

interface Speaker {
  name: string;
  voiceStyle?: string;
  visualPrompt?: string;
  voiceId?: string;
}

export function castVoices(model: string, speakers: Speaker[]): Map<string, string> {
  const options = speechVoices(model);
  const result = new Map<string, string>();
  if (!options.length) return result;
  for (const speaker of speakers) {
    const name = speaker.name.trim();
    if (result.has(name)) continue;
    const hint = [speaker.voiceStyle, speaker.visualPrompt].join(' ');
    const match = hint.match(/女声|女性|男声|男性|\b(female|male|woman|man|girl|boy)\b/i)?.[0];
    const gender = match && (/女|female|woman|girl/i.test(match) ? 'female' : 'male');
    const preferred = gender ? options.filter(v => v.gender === gender) : options;
    const used = [...result.values()];
    const fallback = preferred.find(v => !used.includes(v.value)) ?? preferred[result.size % preferred.length];
    result.set(name, compatibleVoice(model, speaker.voiceId) ?? fallback.value);
  }
  return result;
}
