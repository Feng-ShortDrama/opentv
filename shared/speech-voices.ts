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
