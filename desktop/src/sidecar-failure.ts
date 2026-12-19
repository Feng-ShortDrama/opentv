import { sidecarErrno } from '../../shared/sidecar-errno.ts';

type Reason = 'entry' | 'port' | 'spawn' | 'exit' | 'disconnect' | 'origin' | 'timeout' | 'cancelled' | 'ipc';
type ExitDetails = { code?: number | null; signal?: string | null; startupErrno?: string };
type Stop = { forced: boolean; code: number | null; signal: string | null };

// Keep the original error (and its existing category) without taking telemetry
// properties from an exception, an IPC payload or the child's output.
const failures = new WeakMap<Error, Record<string, string>>();

export function sidecarFailure(reason: Reason, cause: unknown, { code, signal, startupErrno }: ExitDetails = {}) {
  const error = cause instanceof Error ? cause : new Error('Sidecar startup failed', { cause });
  const facts: Record<string, string> = { sidecar_failure: reason };
  if (reason === 'exit') {
    if (signal) facts.sidecar_exit = ['SIGKILL', 'SIGTERM', 'SIGABRT', 'SIGSEGV'].includes(signal) ? signal : 'other';
    else facts.sidecar_exit = code === 0 ? 'zero' : typeof code === 'number' ? 'nonzero' : 'other';
  }
  const errno = sidecarErrno(startupErrno ?? Object.getOwnPropertyDescriptor(error, 'code')?.value);
  if (errno) facts.sidecar_errno = errno;
  failures.set(error, facts);
  return error;
}

export function sidecarFacts(error: unknown) {
  return error instanceof Error ? failures.get(error) : undefined;
}

export function recordCleanup(error: unknown, stop: Stop | 'unconfirmed' | undefined) {
  const facts = sidecarFacts(error);
  if (facts && stop) facts.sidecar_cleanup = stop === 'unconfirmed' ? stop
    : stop.forced ? 'forced' : stop.code === 0 && !stop.signal ? 'clean' : 'abnormal';
}
