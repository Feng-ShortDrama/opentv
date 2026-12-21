import { createHash } from 'node:crypto';

type Submission = { fingerprint: string; id?: Promise<string> | string };
const maxSubmissions = 10_000;
export type VideoSubmissions = Map<string, Submission>;

export function isSubmissionRejected(status: number) {
  return status >= 400 && status < 500 && status !== 408 && status !== 409;
}

async function fingerprint(payload: string | FormData) {
  const hash = createHash('sha256');
  if (typeof payload === 'string') return hash.update(payload).digest('hex');
  // Multipart boundaries vary across retries. Hash the ordered fields and file bytes instead.
  for (const [field, value] of payload) {
    const digest = typeof value === 'string' ? value
      : createHash('sha256').update(new Uint8Array(await value.arrayBuffer())).digest('hex');
    hash.update(JSON.stringify([field, typeof value, digest]));
  }
  return hash.digest('hex');
}

// Keep accepted IDs and uncertain submissions for the lifetime of this ProviderService.
// Only a definite rejection permits another POST. A changed payload cannot reuse a key.
export async function submitVideoOnce(
  tasks: VideoSubmissions,
  opts: { baseUrl: string; apiKey?: string; idempotencyKey?: string; signal?: AbortSignal; onDispatchRejected?: () => void },
  protocol: 'ark-video' | 'agnes-video' | 'openai-videos' | 'bailian-video',
  payload: string | FormData,
  submit: (rejected: () => void) => Promise<string>,
): Promise<string> {
  if (!opts.idempotencyKey) return submit(() => opts.onDispatchRejected?.());
  const key = createHash('sha256').update(JSON.stringify([
    opts.baseUrl.trim().replace(/\/+$/, ''), opts.apiKey?.trim(), opts.idempotencyKey,
  ])).digest('hex');
  const signature = protocol + ':' + await fingerprint(payload);
  opts.signal?.throwIfAborted();
  const previous = tasks.get(key);
  if (previous) {
    if (!previous.id) throw new Error('Video submission outcome unknown. Check the provider before starting a new order.');
    if (previous.fingerprint !== signature) throw new Error('Video idempotency key already used for a different request.');
    return previous.id;
  }
  // Never evict a receipt or unknown outcome to make room for another paid order.
  if (tasks.size >= maxSubmissions) {
    opts.onDispatchRejected?.();
    throw new Error('Video submission history is full. Check outstanding orders before restarting the server.');
  }
  const entry: Submission = { fingerprint: signature };
  tasks.set(key, entry);
  entry.id = submit(() => {
    tasks.delete(key);
    opts.onDispatchRejected?.();
  });
  try {
    entry.id = await entry.id;
    return entry.id;
  } catch (error) {
    // Do not retain raw errors, request bodies or references to a cancelled run.
    delete entry.id;
    throw error;
  }
}
