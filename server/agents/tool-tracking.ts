import { randomUUID } from 'node:crypto';
import type { AgentExecutionMode } from '../../shared/types.ts';
import type { TrackingBillingRoute } from '../../shared/tracking-config.ts';
import type { OpenTvTracker, RequestTrackingContext } from '../tracking.ts';
import type { TurnGuard } from './turn-guard.ts';

export type TurnReporter = (result: {
  mountedSkillIds?: readonly string[];
  executionTurnId: string;
  ttftMs?: number;
  workId: string;
  chatId: string;
  turnId: string;
  agentId: string;
  mode: AgentExecutionMode;
  modelId?: string;
  modelProvider?: string;
  billingRoute?: TrackingBillingRoute;
  toolCallCount: number;
  toolFailureCount: number;
  attachmentCount: number;
  isWorkModified: boolean;
  hadChoiceCard: boolean;
  hadApprovalCard: boolean;
  durationMs: number;
  outcome: 'success' | 'failure' | 'cancelled';
  error?: unknown;
}) => void;

export async function reportNativeTool(
  tracker: OpenTvTracker | undefined, projectId: string, guard: TurnGuard | undefined,
  toolName: string, execute: (ctx: RequestTrackingContext) => unknown,
) {
  const started = performance.now();
  const tracking = guard?.trackingContext;
  const ctx: RequestTrackingContext = {
    ...tracking,
    actionId: tracking?.actionId ?? randomUUID(),
    tool: { id: randomUUID(), name: toolName, transport: 'in_process', app: 'opentv-native', caller: 'agent' },
  };
  const report = (outcome: 'success' | 'failure', error?: unknown) => {
    tracker?.trackToolCallFinished({
      ctx, toolName, clientApp: 'opentv-native', transport: 'in_process',
      workId: projectId, turnId: guard?.turnId, chatId: guard?.chatId,
      durationMs: performance.now() - started, outcome, error,
    });
  };
  try {
    const result = await execute(ctx);
    if (result && typeof result === 'object' && 'error' in result && result.error) report('failure', result.error);
    else report('success');
    return result;
  } catch (error) {
    report('failure', error);
    throw error;
  }
}
