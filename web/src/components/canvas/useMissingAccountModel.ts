import { useMemo } from 'react';
import { selectTextModels } from '@/platform/models';
import type { CanvasNode } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import {
  evaluateCanvasNodeAvailability,
  type NodeModelAvailability,
} from './nodeModelAvailability';

export function useNodeAvailabilityEvaluator() {
  const models = useAppStore(s => s.models);
  const providers = useAppStore(s => s.providers);
  const accountStatus = useAppStore(s => s.accountStatus);
  const standalone = useAppStore(s => s.standalone);
  const modelsLoaded = useAppStore(s => s.modelsLoaded);
  const modelsStatus = useAppStore(s => s.modelsStatus);
  const modelWarnings = useAppStore(s => s.modelWarnings);
  const defaultTextModel = useAppStore(s => s.userSettings.defaultModels?.text);
  const modelDefaults = useAppStore(s => s.modelDefaults);
  const isZh = useAppStore(s => s.locale === 'zh-CN');

  return useMemo(() => {
    const textSelection = selectTextModels(
      models,
      providers,
      Boolean(accountStatus?.signedIn),
      defaultTextModel,
      undefined,
      undefined,
      { native: true, hostDefaults: standalone ? undefined : modelDefaults },
    );
    return (node: CanvasNode, scope: 'node' | 'workflow' = 'node'): NodeModelAvailability =>
      evaluateCanvasNodeAvailability({
        forExecution: scope === 'workflow',
        node,
        models,
        textModels: textSelection.textModels,
        selectedTextModelId: textSelection.selectedModelId,
        providers,
        accountStatus,
        standalone,
        modelsLoaded,
        modelsStatus,
        modelWarnings,
        isZh,
      });
  }, [
    models,
    providers,
    accountStatus,
    standalone,
    modelsLoaded,
    modelsStatus,
    modelWarnings,
    defaultTextModel,
    modelDefaults,
    isZh,
  ]);
}

export function useMissingAccountModel() {
  const evaluate = useNodeAvailabilityEvaluator();
  return useMemo(
    () => (node: CanvasNode) => {
      const result = evaluate(node);
      return result.ready ? undefined : result.kind;
    },
    [evaluate],
  );
}

export function useNodeModelAvailability(node: CanvasNode): NodeModelAvailability {
  const evaluate = useNodeAvailabilityEvaluator();
  return useMemo(() => evaluate(node), [evaluate, node]);
}
