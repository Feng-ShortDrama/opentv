import { apiFetch, apiUrl, canOpenEvents, isApiMounted, watchApiSession } from './transport';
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
  let failures = 0;
  let probe: AbortController | undefined;

  // EventSource hides HTTP status. Occasionally check the same gateway route
  // with the shell transport and close the diagnostic stream after its headers.
  const checkSession = async () => {
    const controller = new AbortController();
    probe = controller;
    try {
      const response = await apiFetch('/events', {
        headers: { Accept: 'text/event-stream' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
      await response.body?.cancel();
    } catch {
      // A network failure leaves the normal reconnect timer in control.
    } finally {
      if (probe === controller) probe = undefined;
    }
  };

  const connect = () => {
    if (closed) return;
    source = openApiEvents();

    const current = source;
    const handleRaw = (raw: string) => {
      if (current !== source) return;
      try {
        const parsed = JSON.parse(raw) as AppEvent;
        if (parsed && parsed.type) {
          failures = 0;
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
        let delay = 2500;
        if (isApiMounted()) {
          // Add jitter even at the cap so tabs do not resynchronize.
          const ceiling = Math.min(30_000, delay * 1.25 * 2 ** failures);
          delay = Math.round(ceiling * (0.8 + Math.random() * 0.2));
          failures++;
          if (failures % 3 === 0 && !probe) void checkSession();
        }
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, delay);
      }
    };
  };

  const disconnect = () => {
    probe?.abort();
    probe = undefined;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    source?.close();
    source = null;
  };

  const unwatch = watchApiSession((event) => {
    if (event === 'dispose') return cleanup();
    disconnect();
    failures = 0;
    connect();
  });
  if (!unwatch) return () => {};
  function cleanup() {
    if (closed) return;
    closed = true;
    unwatch?.();
    disconnect();
    window.removeEventListener('beforeunload', cleanup);
    window.removeEventListener('pagehide', cleanup);
  }
  window.addEventListener('beforeunload', cleanup);
  window.addEventListener('pagehide', cleanup);

  connect();
  return cleanup;
}
