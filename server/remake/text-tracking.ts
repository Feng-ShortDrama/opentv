import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { GenerationTrace, currentGeneration } from '../generation-tracking.ts';
import type { OpenTvTracker, RequestTrackingContext } from '../tracking.ts';

type Scope = { tracker: OpenTvTracker; ctx: RequestTrackingContext };
const requests = new AsyncLocalStorage<Scope>();

// Adaptations can run before a project exists. Keep request metadata out of
// saved drafts, shared services and model messages, including during retries.
export function withRemakeRequest<T>(
  tracker: OpenTvTracker | undefined, ctx: RequestTrackingContext | undefined, run: () => T,
): T {
  if (!tracker || !ctx || ctx.dnt) return run();
  return requests.run({ tracker, ctx: { ...ctx, actionId: ctx.actionId ?? randomUUID() } }, run);
}

export async function trackRemakeText<T>(
  model: string, run: () => Promise<T>, workId?: string,
): Promise<T> {
  const scope = requests.getStore();
  if (!scope || currentGeneration()) return run();
  const { tracker, ctx } = scope;
  const trace = new GenerationTrace(tracker, {
    ctx, workId, nodeType: 'remake_text', caller: ctx.tool?.caller ?? 'ui',
  });
  try {
    const result = await trace.run(run);
    trace.finish({ model, outcome: 'success' });
    return result;
  } catch (error) {
    trace.finish({ model, outcome: error instanceof Error && error.name === 'AbortError' ? 'cancelled' : 'failure', error });
    throw error;
  }
}
