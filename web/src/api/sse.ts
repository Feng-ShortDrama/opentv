import type { AppEvent } from '@shared/types';

export function subscribeEvents(onEvent: (event: AppEvent) => void): () => void {
  if (typeof EventSource === 'undefined') return () => {};
  let source: EventSource | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    source = new EventSource('/api/events');

    const handleRaw = (raw: string) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(raw) as AppEvent;
        if (parsed && parsed.type) {
          onEvent(parsed);
        }
      } catch {
        // ignore malformed heartbeat/non-JSON frames
      }
    };

    source.onmessage = (evt) => handleRaw(evt.data);

    const eventTypes: AppEvent['type'][] = [
      'connected',
      'project:updated',
      'canvas:updated',
      'assets:updated',
      'node:updated',
      'job:progress',
      'agent:delta',
      'agent:tool',
      'agent:done',
      'agent:error',
      'agent:session',
    ];

    for (const type of eventTypes) {
      source.addEventListener(type, (evt) => {
        if (evt instanceof MessageEvent) {
          handleRaw(evt.data);
        }
      });
    }

    source.onerror = () => {
      source?.close();
      source = null;
      if (!closed && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 2500);
      }
    };
  };

  const cleanup = () => {
    closed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    source?.close();
    source = null;
  };

  window.addEventListener('beforeunload', cleanup);
  window.addEventListener('pagehide', cleanup);

  connect();

  return () => {
    window.removeEventListener('beforeunload', cleanup);
    window.removeEventListener('pagehide', cleanup);
    cleanup();
  };
}
