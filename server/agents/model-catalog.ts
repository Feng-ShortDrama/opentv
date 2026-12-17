import { isModelAvailable } from '../../shared/model-capabilities.ts';
import type { ModelDescriptor, UserSettingsConfig } from '../../shared/types.ts';

// Rank only the filtered catalog, before applying a tool limit. Provider catalogs
// are cached, and their own isDefault flag is distinct from the user's settings.
export function rankAgentModels(models: ModelDescriptor[], defaults: UserSettingsConfig['defaultModels']) {
  const rank = (m: ModelDescriptor) => !isModelAvailable(m) ? 2 : defaults?.[m.modality] === m.id ? 0 : 1;
  return models.toSorted((a, b) => rank(a) - rank(b)).map(m => ({
    ...m, ...(rank(m) === 0 ? { isUserDefault: true } : {}),
  }));
}
