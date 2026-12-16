import type { StoreApi } from 'zustand';
import { defaultAgentId, selectCliModels } from '@shared/agent-selection';
import { isSessionSnapshotStale, resolveLegacyCanvasId, sessionBelongsToCanvas, summarizeAgentSession } from '@shared/agent-utils';
import { isModelAvailable } from '@shared/model-capabilities';
import type { AgentSession } from '@shared/types';
import type { ProviderSetupPendingAction } from '../components/modals/ProviderSetupModal';
import { api, ApiError } from '../api/client';
import { selectTextModels } from '../platform/models';
import { trackUiClick } from '../tracking/tracert';
import { needsProviderSetupForAgent } from '../utils/providerReadiness';
import { getTranslations } from '../i18n';
import { canvasKey, currentAgentContext, linkBilling, showsBillingCard, sortTasksDesc, upsertSessionInList, type AppState } from './useAppStore';

type Draft = Parameters<AppState['sendAgentMessage']>[2];
export type SetupDraft = Omit<Draft, 'agentId' | 'modelId' | 'canvasId'>;
type Destination = { session: AgentSession; modelId: string };

export type PendingSelection = {
  sessionId?: string;
  target: { agentId: string; modelId: string };
  result: Promise<AgentSession | null>;
  sending?: boolean;
};

// A setup preview can be shown in a picker but must never become a binding.
// Resolve against the live catalog both on first send and after setup.
function agentDestination(state: AppState, session?: AgentSession, implicitModel?: string, launchAgentId?: string) {
  const { userSettings, providers, accountStatus } = state;
  const defaults = userSettings.defaultAgent;
  const agentId = session?.agentId ?? launchAgentId ?? defaultAgentId(defaults?.agentId);
  const bound = session?.modelId && session.modelId !== 'default' ? session.modelId : undefined;
  if (needsProviderSetupForAgent(agentId, accountStatus, providers, state.bootstrapped)) {
    return { setup: true, agentId, modelId: bound } as const;
  }

  const selected = bound ?? implicitModel ?? (session || launchAgentId ? undefined : defaults?.modelId);
  if (agentId !== 'opentv-native') {
    const cli = state.localAgents.find(agent => agent.id === agentId);
    const modelId = selectCliModels(cli, selected, defaults?.modelId).selectedModelId;
    return { agentId, modelId: bound ?? modelId };
  }
  const selection = selectTextModels(
    state.models.filter(isModelAvailable), providers, accountStatus?.signedIn, userSettings.defaultModels?.text,
    selected, undefined, { agentSession: true, hostDefaults: state.standalone ? undefined : state.modelDefaults },
  );
  return { agentId, modelId: selection.unavailable ? undefined : selection.selectedModelId };
}

type SetupAction = Extract<ProviderSetupPendingAction, { kind: 'home-launch' | 'agent-message' }>;

export type SetupLocation = { projectId: string; canvasId: string; sessionId?: string };

function activeCanvasSession(state: AppState, projectId: string, canvasId: string) {
  const legacy = resolveLegacyCanvasId(state.projects.find(p => p.id === projectId)?.canvases);
  const sessions = (state.sessions[projectId] ?? []).filter(s => sessionBelongsToCanvas(s, canvasId, legacy));
  return sessions.find(s => s.id === state.activeSessionId[canvasKey(projectId, canvasId)]) ?? sessions[0];
}

// Undefined means a new session. Null means the original destination is gone.
export function setupSession(state: AppState, location?: SetupLocation) {
  if (!location) return;
  const { projectId, canvasId, sessionId } = location;
  if (state.activeProjectId !== projectId || state.activeCanvasId !== canvasId) return null;
  const live = activeCanvasSession(state, projectId, canvasId);
  return live?.id === sessionId ? live : null;
}

export function setupModelId(state: AppState, action: SetupAction, location: SetupLocation | undefined) {
  const session = setupSession(state, location);
  if (session === null) return null;
  if (!state.modelsLoaded || state.modelsStatus !== 'ready') return;
  const home = action.kind === 'home-launch';
  const target = agentDestination(state, session, undefined, home ? action.agentId : undefined);
  if (target.setup || target.agentId !== action.agentId) return;
  if (!home && action.modelId && target.modelId !== action.modelId) return;
  return target.modelId;
}

type SendOptions = {
  implicitModelId?: string;
  onSetupAccepted?: () => void;
  launchAgentId?: string;
};

export interface AgentContext {
  store: StoreApi<AppState>;
  signal: AbortSignal;
  pendingSelections: Map<string, PendingSelection>;
  bumpSessionLoadSeq: (key: string) => void;
  staleSessionResponse: (existing: AgentSession | undefined, incoming: AgentSession, before?: AgentSession) => boolean | undefined;
  blockingAgentSessions: Map<string, number>;
  refreshRemoteCanvas: (projectId: string, canvasId: string) => void;
}

function agentNotice(store: StoreApi<AppState>, key: 'auth' | 'model' | 'failed') {
  const { pushToast, locale } = store.getState();
  pushToast(getTranslations(locale).agentFeedback[key], key === 'failed' ? 'error' : 'warning');
}

export function hasPendingSelection(key: string) {
  return currentAgentContext().pendingSelections.has(key);
}

export async function saveAgentSelection(
  projectId: string, canvasId: string, sessionId: string | undefined,
  target: { agentId: string; modelId: string },
  save: (id?: string) => Promise<AgentSession | null>,
) {
  const { store, signal, pendingSelections } = currentAgentContext();
  const key = canvasKey(projectId, canvasId);
  if (signal.aborted) return;
  const previous = pendingSelections.get(key);
  const result = Promise.resolve(previous?.result).then(last => signal.aborted ? null : save(sessionId ?? last?.id)).catch(error => {
    if (signal.aborted) return null;
    if (error instanceof Error) store.getState().pushToast(error.message, 'error');
    else agentNotice(store, 'failed');
    return null;
  });
  const pending = { sessionId, target, result };
  pendingSelections.set(key, pending);
  await result;
  if (pendingSelections.get(key) === pending) pendingSelections.delete(key);
}

export function resolveAgentSend(
  projectId: string, canvasId: string, expected: AgentSession | null | undefined,
  draft: Draft, options: SendOptions = {},
) {
  const context = currentAgentContext();
  const pending = context.pendingSelections.get(canvasKey(projectId, canvasId));
  return prepareAgentSend(context, projectId, canvasId, expected, pending, draft, options);
}

// Read the selection captured by the caller, even if its PATCH settled
// while the lazy module was loading.
async function prepareAgentSend(
  { store, signal, pendingSelections }: AgentContext,
  projectId: string, canvasId: string, expected: AgentSession | null | undefined,
  pending: PendingSelection | undefined, draft: Draft, options: SendOptions = {},
): Promise<Destination | undefined> {
  if (signal.aborted || pending?.sending) return;
  if (pending) pending.sending = true;
  const session = pending ? await pending.result : expected;
  if (pending && !session) return;
  const key = canvasKey(projectId, canvasId);
  const latest = pendingSelections.get(key);
  if (signal.aborted || (latest && latest !== pending)) return;
  const state = store.getState();
  if (state.activeProjectId !== projectId || state.activeCanvasId !== canvasId) return;
  const live = activeCanvasSession(state, projectId, canvasId);
  if (live?.id !== session?.id || (expected && expected.id !== live?.id)) return;
  const target = pending?.target ?? expected;
  if ((pending?.sessionId && pending.sessionId !== live?.id) ||
      (target && (live?.agentId !== target.agentId || live.modelId !== target.modelId))) {
    agentNotice(store, 'model');
    return;
  }

  const destination = agentDestination(state, live, pending ? undefined : options.implicitModelId, options.launchAgentId);
  const { agentId, modelId } = destination;
  if (destination.setup) {
    trackUiClick('overlay', 'open_modal', { modal_kind: 'provider-setup', trigger: 'agent_message' });
    // Only a bound model survives setup. Resolve preview IDs against the refreshed catalog.
    const { agentId: _agent, modelId: _model, canvasId: _canvas, ...turn } = draft;
    openAgentSetup(store, signal, {
      kind: 'agent-message', projectId, canvasId, sessionId: live?.id,
      draft: { ...turn, mode: draft.mode ?? live?.mode, reasoning: pending ? live?.reasoning : draft.reasoning },
      agentId, onAccepted: options.onSetupAccepted, ...(modelId ? { modelId } : {}),
    });
    return;
  }
  if (!modelId || (draft.agentId && draft.agentId !== agentId) || (draft.modelId && draft.modelId !== modelId)) {
    const signIn = state.accountStatus?.signedIn === false && live?.modelId?.startsWith('opendesign:');
    agentNotice(store, signIn ? 'auth' : 'model');
    return;
  }
  if (live) return { session: live, modelId };

  const created = await state.createSession(projectId, {
    canvasId, agentId, modelId, mode: draft.mode, permissionMode: draft.permissionMode,
    reasoning: draft.reasoning ?? state.userSettings.defaultAgent?.reasoning,
  });
  const now = store.getState();
  if (signal.aborted || now.activeProjectId !== projectId || now.activeCanvasId !== canvasId ||
      now.activeSessionId[key] !== created.id || pendingSelections.has(key)) return;
  if (created.agentId !== agentId || created.modelId !== modelId) {
    agentNotice(store, 'model');
    return;
  }
  return { session: created, modelId };
}

export async function sendMessage(
  context: AgentContext, projectId: string, targetCanvasId: string,
  expected: AgentSession | undefined, pending: PendingSelection | undefined, payload: Draft, onSetupAccepted?: () => void,
) {
  if (!expected && !pending) {
    const { userSettings } = context.store.getState();
    payload = { permissionMode: userSettings.permissionMode, reasoning: userSettings.defaultAgent?.reasoning, ...payload };
  }
  const target = await prepareAgentSend(context, projectId, targetCanvasId, expected, pending, payload, { onSetupAccepted });
  if (!target || context.signal.aborted) return false;
  const { store, bumpSessionLoadSeq, blockingAgentSessions, refreshRemoteCanvas } = context;
  const { getState: get, setState: set } = store;
  const { session, modelId } = target;
  const sessionId = session.id;
  payload = { ...payload, agentId: session.agentId, modelId };
  const now = new Date().toISOString();
  const tempUserId = `msg-u-${Date.now()}`;
  const tempAssistantId = `msg-a-${Date.now() + 1}`;

  set((state) => {
    const list = state.sessions[projectId] ?? [];
    const updated = list.map((s) => {
      if (s.id !== sessionId) return s;
      return {
        ...s,
        agentId: payload.agentId ?? s.agentId,
        modelId: payload.modelId ?? s.modelId,
        mode: payload.mode ?? s.mode,
        messages: [
          ...s.messages,
          {
            id: tempUserId,
            role: 'user' as const,
            content: payload.content,
            createdAt: now,
            mentions: payload.mentions,
            attachments: payload.attachments,
          },
          {
            id: tempAssistantId,
            role: 'assistant' as const,
            content: '',
            createdAt: now,
            agentId: payload.agentId ?? s.agentId,
            modelId: payload.modelId ?? s.modelId,
            streaming: true,
            toolCalls: [],
          },
        ],
      };
    });
    return { sessions: { ...state.sessions, [projectId]: updated } };
  });

  if (targetCanvasId) bumpSessionLoadSeq(canvasKey(projectId, targetCanvasId));
  bumpSessionLoadSeq(`project:${projectId}`);

  blockingAgentSessions.set(sessionId, (blockingAgentSessions.get(sessionId) ?? 0) + 1);
  try {
    const res = await api.sendAgentMessage(projectId, sessionId, {
      ...payload,
      canvasId: targetCanvasId,
    });
    if (res.session) {
      const boundCanvasId = res.session.canvasId?.trim() || targetCanvasId;
      if (boundCanvasId) bumpSessionLoadSeq(canvasKey(projectId, boundCanvasId));
      bumpSessionLoadSeq(`project:${projectId}`);
      const existing = get().sessions[projectId]?.find((s) => s.id === res.session.id);
      if (!isSessionSnapshotStale(existing, res.session)) {
        set((state) => ({
          sessions: {
            ...state.sessions,
            [projectId]: upsertSessionInList(state.sessions[projectId] ?? [], res.session),
          },
        }));
      }
    }
    if (targetCanvasId) {
      refreshRemoteCanvas(projectId, targetCanvasId);
    }
    void get().refreshProjectAssets(projectId);
    return true;
  } catch (err) {
    // Discovery may have replaced the startup catalog while the picker was open.
    // Read its cached result without re-running probes or replaying the user's turn.
    if (payload.agentId && payload.agentId !== 'opentv-native') void get().refreshAgents();
    const msg = err instanceof Error ? err.message : 'Agent request failed';
    const billing = linkBilling(err);
    if (billing) {
      await get().loadSessions(projectId);
      if (showsBillingCard(get(), projectId, sessionId)) return false;
    }
    get().pushToast(msg, 'error', billing);
    set((state) => {
      const list = state.sessions[projectId] ?? [];
      const updated = list.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          messages: s.messages.map((m) =>
            m.id === tempAssistantId ? { ...m, streaming: false, content: m.content || `Error: ${msg}` } : m,
          ),
        };
      });
      return { sessions: { ...state.sessions, [projectId]: updated } };
    });
    return false;
  } finally {
    const remaining = (blockingAgentSessions.get(sessionId) ?? 1) - 1;
    if (remaining <= 0) blockingAgentSessions.delete(sessionId);
    else blockingAgentSessions.set(sessionId, remaining);
  }
}

export async function startTurn(
  { store, bumpSessionLoadSeq, staleSessionResponse }: AgentContext,
  projectId: string, sessionId: string, payload: Draft,
) {
  const { getState: get, setState: set } = store;
  const targetCanvasId =
    payload.canvasId?.trim() ||
    get().sessions[projectId]?.find((s) => s.id === sessionId)?.canvasId?.trim() ||
    (get().activeProjectId === projectId ? get().activeCanvasId ?? undefined : undefined) ||
    get().projects.find((p) => p.id === projectId)?.activeCanvasId ||
    undefined;
  if (targetCanvasId) bumpSessionLoadSeq(canvasKey(projectId, targetCanvasId));
  bumpSessionLoadSeq(`project:${projectId}`);
  try {
    const before = get().sessions[projectId]?.find(item => item.id === sessionId);
    const res = await api.startAgentTurn(projectId, sessionId, {
      ...payload,
      canvasId: targetCanvasId,
    });
    if (res.session) {
      const boundCanvasId = res.session.canvasId?.trim() || targetCanvasId;
      if (boundCanvasId) bumpSessionLoadSeq(canvasKey(projectId, boundCanvasId));
      bumpSessionLoadSeq(`project:${projectId}`);
      const projectName = get().projects.find((p) => p.id === projectId)?.name;
      set((state) => {
        const prevList = state.sessions[projectId] ?? [];
        const existing = prevList.find((s) => s.id === res.session.id);
        if (staleSessionResponse(existing, res.session, before)) {
          return {};
        }
        const summary = summarizeAgentSession(res.session, projectName);
        return {
          sessions: {
            ...state.sessions,
            [projectId]: upsertSessionInList(prevList, res.session),
          },
          agentTasks: sortTasksDesc([summary, ...state.agentTasks.filter((t) => t.id !== res.session.id)]),
        };
      });
    }
    return true;
  } catch (err) {
    if (err instanceof ApiError && (err.body as { code?: string })?.code === 'session_provider_mismatch') {
      agentNotice(store, 'model');
      void get().loadSessions(projectId, targetCanvasId);
      return false;
    }
    if (payload.agentId && payload.agentId !== 'opentv-native') void get().refreshAgents();
    const msg = err instanceof Error ? err.message : getTranslations(get().locale).agentFeedback.sendFailed;
    get().pushToast(msg, 'error', linkBilling(err));
    return false;
  }
}

// The settings page replaces the modal. Only offer explicit continuation
// when the user returns to the originating canvas after configuring BYOK.
function openAgentSetup(
  store: StoreApi<AppState>,
  signal: AbortSignal,
  pendingAction: Omit<Extract<ProviderSetupPendingAction, { kind: 'agent-message' }>, 'rememberSession'>,
) {
  // The continuation outlives the mounted modal, including after a rejected turn.
  let modal = { kind: 'provider-setup', pendingAction: { ...pendingAction, rememberSession } } as const;
  function rememberSession(sessionId: string) {
    if (store.getState().modal !== modal || modal.pendingAction.sessionId === sessionId) return;
    modal = { ...modal, pendingAction: { ...modal.pendingAction, sessionId } };
    store.setState({ modal });
  }
  store.setState({ modal });
  const unsubscribe = store.subscribe((state, previous) => {
    if (state.modal === modal || state.route === 'settings') return;
    if (previous.route === 'settings' && state.route === 'workspace' &&
        state.activeProjectId === pendingAction.projectId && state.activeCanvasId === pendingAction.canvasId) {
      store.setState({ modal });
      return;
    }
    cleanup();
  });
  function cleanup() {
    unsubscribe();
    signal.removeEventListener('abort', cleanup);
  }
  signal.addEventListener('abort', cleanup, { once: true });
}
