import { useEffect, useMemo, useState } from 'react';
import { agentSelection, modelKey, pinnedKey } from '../platform/models';
import { useAppStore } from './useAppStore';

export function useAgentTextModels(fallback?: string) {
  const models = useAppStore((s) => s.models);
  const preferred = useAppStore((s) => s.userSettings.defaultModels?.text);
  const loaded = useAppStore((s) => s.catalogLoaded);
  const defaultKey = useAppStore((s) => s.modelDefaults.text);
  const saved = useMemo(() => pinnedKey('text', preferred), [preferred, defaultKey]);
  const [initialKey, setInitialKey] = useState<string>();
  const [choice, setModelChoice] = useState<string>();
  const [sessionModel, setSessionModel] = useState<string>();
  // Resolve an implicit choice once. A catalog reorder after sign-in
  // must not move an open composer to a different billing provider.
  useEffect(() => {
    if (!loaded || initialKey || sessionModel) return;
    const initial = models.find((m) => m.modality === 'text' && (!fallback || m.id === fallback));
    if (initial) setInitialKey(modelKey(initial));
  }, [loaded, models, initialKey, fallback, sessionModel]);

  const selection = useMemo(() => {
    const defaultId = fallback ?? models.find((m) => m.modality === 'text')?.id ?? 'deepseek-ai/deepseek-v4.1-flash';
    const pin = sessionModel ? (sessionModel === preferred ? saved : undefined) : saved ?? initialKey;
    return agentSelection(models, choice ?? pin, sessionModel ?? defaultId);
  }, [choice, sessionModel, preferred, saved, initialKey, models, fallback]);

  function restoreSessionModel(id?: string) {
    setSessionModel(id);
    // Older sessions only contain the wire id. Bind it once, without
    // resolving it again against another provider on each catalog refresh.
    const matches = models.filter((m) => m.modality === 'text' && m.id === id);
    setModelChoice(id === preferred && saved ? saved : matches.length === 1 ? modelKey(matches[0]) : undefined);
  }

  function canUseModel() {
    if (!selection.unavailable) return true;
    const { pushToast, locale } = useAppStore.getState();
    pushToast(locale === 'zh-CN'
      ? '该模型不可用，或多个服务商使用了相同的模型 ID。请选择其他模型。'
      : 'This model is unavailable or has multiple providers. Choose another model.', 'error');
    return false;
  }

  return { ...selection, setModelChoice, restoreSessionModel, canUseModel };
}
