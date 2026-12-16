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

export function speechVoiceLabel(id: string, isZh: boolean): string {
  const parts = /^(zh|en)_(female|male)_(.+)_uranus_bigtts$/.exec(id);
  if (!parts) return id.length > 16 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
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
