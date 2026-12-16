import type { WorkflowJob } from '../../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  body?: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export class JobCancelledError extends Error {}

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

type Request = <T>(url: string, init: RequestInit) => Promise<T>;
type Observer = (job: WorkflowJob, expired?: boolean) => void;

let lifetime = new AbortController();
export function abortJobRequests() {
  lifetime.abort();
  lifetime = new AbortController();
}

export async function pollJob<T>(
  request: Request, url: string, init: RequestInit = {}, report?: Observer, timeoutMs = 60 * 60_000,
  onSubmitted?: () => void,
): Promise<T> {
  const deadline = new AbortController();
  const timeout = setTimeout(() => deadline.abort(new DOMException('Job polling timed out', 'TimeoutError')), timeoutMs);
  const signals = [lifetime.signal, deadline.signal];
  if (init.signal) signals.push(init.signal);
  const signal = AbortSignal.any(signals);
  try {
    signal.throwIfAborted();
    const submitted = await request<{ jobId?: string; job?: WorkflowJob }>(url, { ...init, signal });
    signal.throwIfAborted();
    if (
      !submitted ||
      typeof submitted.jobId !== 'string' ||
      !submitted.job ||
      typeof submitted.job.projectId !== 'string'
    ) {
      throw new Error('Unexpected job submission response (please restart the backend server if it is outdated)');
    }
    const { jobId, job } = submitted;
    onSubmitted?.();
    report?.(job);
    let failures = 0;
    let delay = 100;
    const path = `/jobs/${encodeURIComponent(jobId)}?projectId=${encodeURIComponent(job.projectId)}`;
    for (;;) {
      await pause(delay * (1 + failures), signal);
      signal.throwIfAborted();
      delay = 750;
      let snapshot: { job: WorkflowJob; result?: T };
      try {
        snapshot = await request(path, { cache: 'no-store', signal });
        signal.throwIfAborted();
        failures = 0;
      } catch (error) {
        if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
        if (error instanceof ApiError && error.status === 404) report?.(job, true);
        // Only retry transient reads. Never replay submissions or session aborts.
        if (!(error instanceof TypeError || (error instanceof ApiError && error.status >= 500)) || ++failures > 3) throw error;
        continue;
      }
      report?.(snapshot.job);
      switch (snapshot.job.status) {
        case 'completed':
          if (snapshot.result === undefined) throw new Error('Missing job result');
          return snapshot.result;
        case 'waiting':
        case 'error': {
          const status = (snapshot.result as { status?: number } | undefined)?.status;
          throw new ApiError(snapshot.job.error || snapshot.job.message || 'Job failed',
            status && [400, 401, 402, 403, 409, 429].includes(status) ? status : 500, snapshot.result);
        }
        case 'cancelled':
          throw new JobCancelledError(snapshot.job.message || 'Job cancelled');
      }
    }
  } finally {
    clearTimeout(timeout);
  }
}
