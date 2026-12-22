import type { AppState } from '../../store/useAppStore';

export function startVoiceTurn(
  state: Pick<AppState, 'startAgentTurn' | 'sendAgentMessage' | 'sessions'>,
  projectId: string,
  sessionId: string | undefined,
  draft: Parameters<AppState['startAgentTurn']>[2],
  watchRef: { current: { active: boolean } },
  setStatus: (status: string) => void,
) {
  const session = state.sessions[projectId]?.find(item => item.id === sessionId);
  if (session?.messages.length || session?.compactedSummary) return state.sendAgentMessage(projectId, sessionId, draft);
  const watch = watchRef.current;
  return state.startAgentTurn(projectId, sessionId, draft, {
    onShortfall() {
      if (watch !== watchRef.current) return;
      watch.active = false;
      setStatus('');
    },
  });
}
