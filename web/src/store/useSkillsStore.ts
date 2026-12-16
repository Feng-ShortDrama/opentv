import { createStore, useStore, type StoreApi } from 'zustand';
import {
  publicSkillTrackingId,
  type SkillCatalogSourceInfo,
  type SkillCategory,
  type SkillExecutionBoundary,
  type SkillInstallTargetInfo,
  type SkillMediaType,
  type SkillRecord,
} from '@shared/skill-catalog';
import {
  deleteSkill,
  importSkill,
  installAllSkillsToHost,
  installSkillToHost,
  listSkills,
  setSkillEnabled,
  syncSkillsCatalog,
} from '../api/skills';
import type { UiClickElement } from '@shared/tracking-registry';
import { trackUiClick } from '../tracking/tracert';
import { agentDraftScope, currentAgentContext, useAppStore } from './useAppStore';

export interface SkillsState {
  skills: SkillRecord[];
  skillsLoaded: boolean;
  skillsLoading: boolean;
  skillsError: string | null;
  skillSource: SkillCatalogSourceInfo | null;
  skillInstallTargets: SkillInstallTargetInfo[];
  pendingSkillIds: string[];

  refreshSkills: () => Promise<void>;
  syncSkills: () => Promise<void>;
  toggleSkillEnabled: (id: string, enabled: boolean) => Promise<SkillRecord | undefined>;
  installSkill: (id: string, host?: string, force?: boolean) => Promise<boolean>;
  installAllSkills: (host?: string, force?: boolean) => Promise<number>;
  importCustomSkill: (input: {
    sourceDir: string;
    id?: string;
    category?: SkillCategory;
    mediaType?: SkillMediaType;
    executionBoundary?: SkillExecutionBoundary;
    force?: boolean;
  }) => Promise<SkillRecord | undefined>;
  deleteCustomSkill: (id: string) => Promise<boolean>;
  mountSkillForComposer: (id: string, source: 'marketplace' | 'home_slash' | 'agent_slash') => void;
  clearPendingSkills: () => void;
  trackSkillMarketplaceAction: (
    element: UiClickElement<'skill_marketplace'>,
    properties?: Record<string, unknown>,
  ) => void;
}

function createSkillsStore(
  appStore: ReturnType<typeof currentAgentContext>['store'],
  signal: AbortSignal,
): StoreApi<SkillsState> {
  const isZh = () => appStore.getState().locale === 'zh-CN';
  const pushToast = (message: string, kind: 'success' | 'error' | 'info') => {
    if (!signal.aborted) appStore.getState().pushToast(message, kind);
  };

  let completedSyncs = 0;
  return createStore<SkillsState>((set, get) => ({
    skills: [],
    skillsLoaded: false,
    skillsLoading: false,
    skillsError: null,
    skillSource: null,
    skillInstallTargets: [],
    pendingSkillIds: [],

    refreshSkills: async () => {
      if (get().skillsLoading) return;
      const syncsAtStart = completedSyncs;
      set({ skillsLoading: true, skillsError: null });
      try {
        const res = await listSkills();
        if (signal.aborted || completedSyncs !== syncsAtStart) return;
        set({
          skills: res.skills,
          skillsLoaded: true,
          skillsLoading: false,
          skillSource: res.source,
          skillInstallTargets: res.hosts,
        });
      } catch (err) {
        if (signal.aborted || completedSyncs !== syncsAtStart) return;
        set({
          skillsLoading: false,
          skillsError: err instanceof Error ? err.message : 'Failed to load skills',
        });
      }
    },

    syncSkills: async () => {
      set({ skillsLoading: true, skillsError: null });
      try {
        const res = await syncSkillsCatalog();
        if (signal.aborted) return;
        completedSyncs++;
        set({
          skills: res.skills,
          skillsLoaded: true,
          skillsLoading: false,
          skillSource: res.source,
          skillInstallTargets: res.hosts,
        });
        if (res.source.stale) {
          const cached = res.source.mode === 'cached';
          pushToast(isZh()
            ? (cached ? '刷新失败，已显示缓存技能' : '刷新失败，已显示内置技能')
            : (cached ? 'Refresh failed. Showing cached skills.' : 'Refresh failed. Showing bundled skills.'), 'info');
        } else {
          pushToast(isZh() ? '技能目录已同步' : 'Skills catalog synced', 'success');
        }
      } catch (err) {
        if (signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Sync failed';
        set({ skillsLoading: false, skillsError: msg });
        pushToast(msg, 'error');
      }
    },

    toggleSkillEnabled: async (id, enabled) => {
      try {
        const updated = await setSkillEnabled(id, enabled);
        if (signal.aborted) return undefined;
        set((state) => ({
          skills: state.skills.map((s) => (s.id === updated.id ? updated : s)),
        }));
        trackUiClick('skill_marketplace', 'toggle_skill', {
          skill_id: publicSkillTrackingId(updated),
          enabled,
        });
        return updated;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Update failed', 'error');
        return undefined;
      }
    },

    installSkill: async (id, host = 'agents', force = false) => {
      try {
        const res = await installSkillToHost(id, host, force);
        if (signal.aborted) return false;
        const existing = get().skills.find((s) => s.id === id);
        trackUiClick('skill_marketplace', 'install_skill', {
          skill_id: publicSkillTrackingId(existing),
          host: res.host,
          scope: 'single',
        });
        await get().refreshSkills();
        pushToast(
          isZh() ? `已安装到 ${res.skillsDirectory}` : `Installed to ${res.skillsDirectory}`,
          'success',
        );
        return true;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Install failed', 'error');
        return false;
      }
    },

    installAllSkills: async (host = 'agents', force = false) => {
      try {
        const res = await installAllSkillsToHost(host, force);
        if (signal.aborted) return 0;
        trackUiClick('skill_marketplace', 'install_skill', {
          skill_id: 'all',
          host: res.host,
          scope: 'all',
        });
        await get().refreshSkills();
        pushToast(
          isZh()
            ? `已同步 ${res.installedSkills.length} 个技能到 ${res.skillsDirectory}`
            : `Synced ${res.installedSkills.length} skills to ${res.skillsDirectory}`,
          'success',
        );
        return res.installedSkills.length;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Sync failed', 'error');
        return 0;
      }
    },

    importCustomSkill: async (input) => {
      try {
        const imported = await importSkill(input);
        if (signal.aborted) return undefined;
        set((state) => ({
          skills: [...state.skills.filter((s) => s.id !== imported.id), imported],
          skillsLoaded: true,
        }));
        trackUiClick('skill_marketplace', 'import_custom_skill', {
          category: imported.category,
          file_count: imported.files.length,
        });
        pushToast(
          isZh() ? `已导入「${imported.titleZh}」` : `Imported "${imported.titleEn}"`,
          'success',
        );
        return imported;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Import failed', 'error');
        return undefined;
      }
    },

    deleteCustomSkill: async (id) => {
      try {
        await deleteSkill(id);
        if (signal.aborted) return false;
        set((state) => ({
          skills: state.skills.filter((s) => s.id !== id),
        }));
        pushToast(isZh() ? '已删除自定义技能' : 'Custom skill removed', 'success');
        return true;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Delete failed', 'error');
        return false;
      }
    },

    mountSkillForComposer: (id, source) => {
      const skill = get().skills.find((s) => s.id === id);
      if (skill) {
        trackUiClick('skill_marketplace', 'mount_skill', {
          skill_id: publicSkillTrackingId(skill),
          source,
        });
      }
      set((state) => ({
        pendingSkillIds: state.pendingSkillIds.includes(id)
          ? state.pendingSkillIds
          : [...state.pendingSkillIds, id],
      }));
    },

    clearPendingSkills: () => set({ pendingSkillIds: [] }),

    trackSkillMarketplaceAction: (element, properties) => {
      trackUiClick('skill_marketplace', element, properties);
    },
  }));
}

const storesBySignal = new WeakMap<AbortSignal, StoreApi<SkillsState>>();

function currentSkillsStore(): StoreApi<SkillsState> {
  const { store, signal } = currentAgentContext();
  let existing = storesBySignal.get(signal);
  if (!existing) {
    existing = createSkillsStore(store, signal);
    storesBySignal.set(signal, existing);
  }
  return existing;
}

export function useSkillsStore<T>(selector: (state: SkillsState) => T): T {
  // Re-subscribe when account or workspace switches (useAppStore rotates accountLifetime.signal).
  useAppStore((s) => `${agentDraftScope(s.accountStatus)}:${s.accountStatus?.accountScope ?? ''}`);
  return useStore(currentSkillsStore(), selector);
}

useSkillsStore.getState = () => currentSkillsStore().getState();
