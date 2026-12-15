import { apiUrl, canOpenEvents, watchApiSession } from './transport';
import type { AppEvent } from '@shared/types';

// EventSource opens immediately and retries automatically. During reauthentication
// keep the same subscription interface without starting a network connection.
export function openApiEvents(): Pick<EventSource, 'readyState' | 'close' | 'addEventListener' | 'onmessage' | 'onerror'> {
  if (canOpenEvents()) return new EventSource(apiUrl('/events'));
  return { readyState: EventSource.CLOSED, close() {}, addEventListener() {}, onmessage: null, onerror: null };
}

export function subscribeEvents(onEvent: (event: AppEvent) => void): () => void {
  let source: ReturnType<typeof openApiEvents> | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    source = openApiEvents();

    const current = source;
    const handleRaw = (raw: string) => {
      if (current !== source) return;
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
    ];

    for (const type of eventTypes) {
      source.addEventListener(type, (evt) => {
        if (evt instanceof MessageEvent) {
          handleRaw(evt.data);
        }
      });
    }

    source.onerror = () => {
      if (current !== source) return;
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

  const disconnect = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    source?.close();
    source = null;
  };

  const unwatch = watchApiSession(() => {
    disconnect();
    connect();
  });
  const cleanup = () => {
    closed = true;
    unwatch();
    disconnect();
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
