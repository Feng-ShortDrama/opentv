import { faultSummary, type sidecarFaults } from '../shared/desktop-fault.ts';
import type { DiagnosticEvent } from './diagnostics.ts';
import type { Hono } from 'hono';

function send(message: unknown) {
  if (process.env.OPENTV_DESKTOP_APP !== '1' || !process.connected) return;
  try { process.send?.(message, () => {}); } catch { /* Parent already exited. */ }
}

export function desktopConsentChanged() {
  send('opentv:consent-changed');
}

export function desktopFailure(event: DiagnosticEvent) {
  send({ type: 'diagnostic', scope: event.scope, category: event.errorCategory, status: event.status });
}

export function desktopFault(reason: typeof sidecarFaults[number], error: unknown) {
  send({ type: 'fault', reason, fault: faultSummary(error) });
}

export function monitorDesktopFaults() {
  if (process.env.OPENTV_DESKTOP_APP !== '1' || !process.connected) return;
  // Node's default throw mode also reports unhandled rejections here. Preserve
  // its fatal exit semantics and let the parent detect abrupt native exits.
  process.on('uncaughtExceptionMonitor', (error, origin) =>
    desktopFault(origin === 'unhandledRejection' ? 'unhandled_rejection' : 'uncaught_exception', error));
}

export async function desktopRequest(app: Hono, message: unknown) {
  const request = message as { type?: string; id?: string; client?: unknown };
  if (request?.type !== 'diagnostics' || typeof request.id !== 'string') return;
  try {
    const response = await app.request('/api/diagnostics/export', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: request.client }),
    });
    if (response.ok) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length <= 2 * 1024 * 1024) {
        send({ type: 'archive', id: request.id, data: bytes.toString('base64') });
        return;
      }
    }
  } catch { /* The shell can still export its own evidence. */ }
  send({ type: 'archive', id: request.id });
}
