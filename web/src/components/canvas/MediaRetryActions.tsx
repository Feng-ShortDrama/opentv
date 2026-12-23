import { useEffect, useState } from 'react';
import { Button } from 'open-design-ui/button';
import type { CanvasDocument, CanvasNode } from '@shared/types';
import type { MediaChoice, MediaRetry } from '@shared/media-retry';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { useI18n } from '@/store/useI18n';

export function useMediaRetry(node: CanvasNode, canvas: CanvasDocument | undefined, running: boolean) {
  const enabled = useAppStore(s => s.health?.mediaBatches);
  const projectId = useAppStore(s => s.activeProjectId);
  const scope = useAppStore(s => s.accountStatus?.accountScope);
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<{ key: string; retry: MediaRetry | null | 'error' }>();
  const canvasId = canvas?.id;
  const key = enabled && !running && (node.type === 'image' || node.type === 'video') &&
    JSON.stringify([projectId, canvasId, node.id, canvas?.revision, node.data.lastJobId, node.data.status, scope, nonce]);
  useEffect(() => {
    if (!key || !projectId || !canvasId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.mediaRetry(projectId, canvasId, node.id, controller.signal).then(
        ({ retry }) => { if (!controller.signal.aborted) setResult({ key, retry }); },
        () => { if (!controller.signal.aborted) setResult({ key, retry: 'error' }); },
      );
    }, 100);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, projectId, canvasId, node.id]);
  const retry = key && result?.key === key ? result.retry : null;
  return { retry, refresh: () => setNonce(n => n + 1) };
}

export function MediaRetryActions({ retry, refresh, run, cost, blocked }: ReturnType<typeof useMediaRetry> & {
  run: (choice: MediaChoice) => void; cost: (count: number) => string; blocked: boolean;
}) {
  const { mediaRetry: copy } = useI18n();
  if (!retry) return null;
  const { state, remaining, total, version } = retry === 'error'
    ? { state: 'check' as const, remaining: 0, total: 0, version: '' } : retry;
  const saved = total - remaining;
  const action = (type: MediaChoice['action']) => () => run({ action: type, version });
  return (
    <div className="otv-media-retry" data-testid="media-retry" data-state={state} role="status">
      <span>{state === 'partial' ? copy.partial(saved) : copy[state]}</span>
      <div className="otv-media-retry-actions">
        {state === 'partial' && saved > 0 && (
          <Button type="button" size="xs" variant="primary" disabled={blocked} onClick={action('fill')} data-testid="media-fill">
            {copy.fill(remaining)} {cost(remaining)}
          </Button>
        )}
        {(state === 'partial' || state === 'changed') && (
          <Button type="button" size="xs" variant={saved ? 'outline' : 'primary'} disabled={blocked} onClick={action(state === 'partial' && !saved ? 'fill' : 'all')} data-testid="media-all">
            {copy.all(total)} {cost(total)}
          </Button>
        )}
        {(state === 'retry' || state === 'lookup') && (
          <Button type="button" size="xs" variant="outline" onClick={action('recover')} disabled={blocked && state !== 'lookup'}>
            {state === 'lookup' ? copy.recover : copy.replay}
          </Button>
        )}
        {(state === 'check' || state === 'expired') && (
          <Button type="button" size="xs" variant="outline" onClick={refresh}>{copy.refresh}</Button>
        )}
      </div>
    </div>
  );
}
