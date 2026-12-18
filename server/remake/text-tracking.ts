import { creationKeys, failureFields } from '../../shared/creation-tracking.ts';
import { toTrackingWorkId } from '../../shared/tracking-config.ts';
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

type StepResult = { analysis?: { id: string }; reused?: boolean; projectId?: string; runId?: string; shots?: unknown[] };
type Stage = NonNullable<NonNullable<RequestTrackingContext['journey']>['stage']>;

// Each attempt has a new step id, even when the same click runs a nested
// draft and build. Reused analyses only acquire their actual id on success.
export async function trackAdaptStep<T extends StepResult>(
  stage: Stage, input: { analysisId?: string; runId?: string }, run: () => Promise<T>,
): Promise<T> {
  const scope = requests.getStore();
  if (!scope) return run();
  const { tracker, ctx } = scope;
  const keys = creationKeys(input.analysisId, input.runId);
  const journey = { ...keys, stage, step_id: randomUUID() };
  const child = { ...ctx, journey };
  const caller = ctx.tool?.caller ?? 'ui';
  const start = performance.now();
  tracker.capture('creation_step_started', { caller }, child);
  const finish = (fields: Record<string, unknown>) => tracker.capture('creation_step_finished', {
    caller, duration_ms: Math.round(performance.now() - start), ...fields,
  }, child);
  try {
    const result = await requests.run({ tracker, ctx: child }, run);
    const actual = creationKeys(result.analysis?.id ?? input.analysisId, result.runId ?? input.runId);
    finish({
      ...actual, outcome: 'success', work_id: toTrackingWorkId(result.projectId),
      submitted_creation_id: result.reused ? keys.creation_id : undefined,
      reused: result.reused, shot_count: result.shots?.length,
      source_script_id: keys.script_id !== actual.script_id ? keys.script_id : undefined,
    });
    return result;
  } catch (error) {
    const fields = failureFields(error);
    finish({ ...fields, outcome: fields.disposition === 'cancelled' ? 'cancelled' : 'failure' });
    throw error;
  }
}

export function createdWorkContext(analysis: string, run: string, fallback?: RequestTrackingContext) {
  const context = requests.getStore()?.ctx ?? fallback;
  return { ...context, journey: { ...context?.journey, ...creationKeys(analysis, run) } };
}
