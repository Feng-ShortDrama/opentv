import { useMemo } from 'react';
import { accountModality, missingAccountRequirement } from '@shared/account-models';
import type { CanvasNode } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';

export function useMissingAccountModel() {
  const signedIn = useAppStore(s => s.accountStatus?.signedIn);
  const providers = useAppStore(s => s.providers);
  const loaded = useAppStore(s => s.modelsLoaded);
  const models = useAppStore(s => s.models);
  const warnings = useAppStore(s => s.modelWarnings);
  return useMemo(() => {
    const enabled = loaded && signedIn && providers.some(p => p.kind === 'opendesign-account' && p.enabled);
    const atlas = providers.some(p => p.kind === 'atlascloud' && p.enabled && p.hasApiKey);
    return ({ type, data }: CanvasNode) => {
      if (!enabled || (atlas && !data.model?.startsWith('opendesign:'))) return;
      const modality = accountModality(type, data);
      if (!modality) return;
      if (warnings.some(w => modality === 'text' ? w.code !== 'media_catalog_failed' : w.code === 'media_catalog_failed')) return;
      return missingAccountRequirement(modality, data, models, providers);
    };
  }, [signedIn, providers, loaded, models, warnings]);
}
