import type { StoreApi } from 'zustand';
import type { LocalAgentInfo } from '@shared/types';
import { api } from '../api/client';
import type { AppState } from './useAppStore';

type InspectHelpers = {
  normalizeAgentId: (id?: string) => string;
  selectableAgents: (agents: LocalAgentInfo[]) => LocalAgentInfo[];
};

const inFlightByStore = new WeakMap<
  StoreApi<AppState>,
  Map<string, { promise: Promise<LocalAgentInfo | null>; controller: AbortController }>
>();

function getInFlight(store: StoreApi<AppState>) {
  let map = inFlightByStore.get(store);
  if (!map) {
    map = new Map();
    inFlightByStore.set(store, map);
  }
  return map;
}

export function runAgentInspect(
  store: StoreApi<AppState>,
  agentId: string,
  helpers: InspectHelpers,
): Promise<LocalAgentInfo | null> {
  const canonical = helpers.normalizeAgentId(agentId);
  const inFlight = getInFlight(store);
  const existing = inFlight.get(canonical);
  if (existing) return existing.promise;

  const controller = new AbortController();
  const run = (async (): Promise<LocalAgentInfo | null> => {
    try {
      const inspected = await api.inspectAgent(canonical, controller.signal);
      store.setState((state) => {
        const allLocalAgents = state.allLocalAgents.some((a) => a.id === inspected.id)
          ? state.allLocalAgents.map((a) => (a.id === inspected.id ? inspected : a))
          : [...state.allLocalAgents, inspected];
        return {
          localAgents: helpers.selectableAgents(allLocalAgents),
          allLocalAgents,
          customAgents: allLocalAgents.filter((a) => a.isCustom),
        };
      });
      return inspected;
    } catch (err) {
      const aborted =
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError');
      const isZh = store.getState().locale === 'zh-CN';
      const message = aborted
        ? isZh
          ? '已取消检测，可随时手动重试。'
          : 'Agent check was cancelled. Retry manually when ready.'
        : err instanceof Error
          ? err.message
          : isZh
            ? '检查 Agent 失败'
            : 'Failed to inspect Agent';
      store.setState((state) => {
        const allLocalAgents = state.allLocalAgents.map((a) =>
          a.id === canonical
            ? {
                ...a,
                probeState: 'failed' as const,
                discoveryError: message,
                checkedAt: new Date().toISOString(),
              }
            : a,
        );
        return {
          localAgents: helpers.selectableAgents(allLocalAgents),
          allLocalAgents,
          customAgents: allLocalAgents.filter((a) => a.isCustom),
        };
      });
      if (!aborted) {
        store.getState().pushToast(message, 'error');
      }
      return null;
    } finally {
      if (inFlight.get(canonical)?.controller === controller) {
        inFlight.delete(canonical);
      }
    }
  })();

  inFlight.set(canonical, { promise: run, controller });
  return run;
}

export function cancelAgentInspect(
  store: StoreApi<AppState>,
  agentId: string,
  normalizeId: (id?: string) => string,
): void {
  const canonical = normalizeId(agentId);
  const active = getInFlight(store).get(canonical);
  if (active && !active.controller.signal.aborted) {
    active.controller.abort();
  }
}
