import type { ModelCatalog } from '@opendesignai/contracts';
import type { ModelDescriptor, ModelModality, UserSettingsConfig } from '../../../shared/types.ts';

type ModelRef = Pick<ModelDescriptor, 'id' | 'providerId'>;
type Defaults = UserSettingsConfig['defaultModels'];

// The local id may itself contain a prefix (opendesign:, fal:, …). Keep it
// intact for the OpenTV API. Only the catalog and picker use the composite id.
export function modelKey(model: ModelRef): string {
  return `${model.providerId}:${model.id}`;
}

// Settings v1 stores a single wire id per modality. Remember its provider
// separately and ignore the pin if another client changes the wire id.
const pins = new Map<ModelModality, ModelRef>();
const storageKey = (kind: ModelModality) => `od.opentv.v1.defaultModel.${kind}`;

export function rememberProvider(model: ModelDescriptor) {
  const pin = { id: model.id, providerId: model.providerId };
  pins.set(model.modality, pin);
  try {
    localStorage.setItem(storageKey(model.modality), JSON.stringify(pin));
  } catch {
    // Storage may be disabled. The current window still retains its choice.
  }
}

export function pinnedKey(kind: ModelModality, id?: string): string | undefined {
  if (!id) return;
  let pin = pins.get(kind);
  if (!pin) {
    try {
      pin = JSON.parse(localStorage.getItem(storageKey(kind)) ?? 'null');
    } catch {
      return;
    }
  }
  if (pin?.id === id && typeof pin.providerId === 'string' && pin.providerId) return modelKey(pin);
}

export function modelDefaults(models: ModelDescriptor[], preferred: Defaults): ModelCatalog['defaults'] {
  const defaults: Record<string, string> = {};
  for (const kind of ['text', 'image', 'video', 'audio'] as const) {
    const id = preferred?.[kind];
    const key = pinnedKey(kind, id);
    const candidates = models.filter((m) => m.modality === kind);
    const matches = candidates.filter((m) => key ? modelKey(m) === key : m.id === id);
    const selected = id ? (matches.length === 1 ? matches[0] : undefined) : candidates[0];
    if (selected) defaults[kind] = modelKey(selected);
  }
  return defaults;
}

// The agent endpoint accepts only a wire id. Never dispatch an ambiguous
// choice or replace a missing provider with another one after a refresh.
export function agentSelection(models: ModelDescriptor[], choice: string | undefined, fallback: string) {
  const textModels = models.filter((m) => m.modality === 'text');
  const selected = choice
    ? textModels.find((m) => modelKey(m) === choice)
    : textModels.find((m) => m.id === fallback);
  const selectedModelId = selected?.id ?? choice ?? fallback;
  const ambiguous = textModels.filter((m) => m.id === selectedModelId).length > 1;
  return {
    textModels,
    selectedModelId,
    selectedKey: selected ? modelKey(selected) : selectedModelId,
    unavailable: ambiguous || Boolean(choice && !selected),
  };
}
