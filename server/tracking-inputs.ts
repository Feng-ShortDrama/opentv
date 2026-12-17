import type { TrackingBillingRoute, TrackingCaller, TrackingRunScope } from '../shared/tracking-config.ts';
import type { RequestTrackingContext } from './tracking.ts';

export interface TurnFinished {
  ttftMs?: number;
  executionTurnId?: string;
  workId?: string;
  chatId?: string;
  turnId?: string;
  agentId?: string;
  mode?: string;
  modelId?: string;
  modelProvider?: string;
  billingRoute?: TrackingBillingRoute;
  toolCallCount?: number;
  toolFailureCount?: number;
  attachmentCount?: number;
  isWorkModified?: boolean;
  hadChoiceCard?: boolean;
  hadApprovalCard?: boolean;
  durationMs: number;
  outcome: 'success' | 'failure' | 'cancelled';
  error?: unknown;
  ctx?: RequestTrackingContext;
}

export interface ToolCallFinished {
  clientApp?: string;
  workId?: string;
  chatId?: string;
  turnId?: string;
  toolName: string;
  transport: 'http' | 'stdio';
  durationMs: number;
  outcome: 'success' | 'failure';
  error?: unknown;
  ctx?: RequestTrackingContext;
}

export interface GenerationFinished {
  generationId: string;
  taskId?: string;
  httpStatus: number;
  stages: number[];
  requeues: number;
  workId?: string;
  chatId?: string;
  turnId?: string;
  nodeType?: string;
  model?: string;
  modelProvider?: string;
  providerKind?: string;
  billingRoute?: TrackingBillingRoute;
  attemptNo?: number;
  caller?: TrackingCaller;
  runScope?: TrackingRunScope;
  durationMs: number;
  estimatedCostUsd?: number;
  outcome: 'success' | 'failure' | 'cancelled';
  error?: unknown;
  ctx?: RequestTrackingContext;
}

export interface ExportFinished {
  workId?: string;
  exportKind: 'video_stitch' | 'project_zip';
  format?: 'mp4' | 'zip';
  caller?: TrackingCaller;
  durationMs: number;
  outcome: 'success' | 'failure' | 'cancelled';
  clipCount?: number;
  hasSubtitles?: boolean;
  error?: unknown;
  ctx?: RequestTrackingContext;
}

export interface WorkCreated {
  draftId?: string;
  workId?: string;
  source: 'blank' | 'home_prompt' | 'template' | 'link_folder' | 'import_zip' | 'remake' | 'adapt';
  kind?: string;
  templateId?: string;
  isOfficialTemplate?: boolean;
  aspectRatio?: string;
  caller?: TrackingCaller;
  ctx?: RequestTrackingContext;
}

export interface WorkflowRunFinished {
  workId?: string;
  chatId?: string;
  turnId?: string;
  caller?: TrackingCaller;
  totalNodes: number;
  executedNodes?: number;
  succeededNodes?: number;
  failedNodes?: number;
  cancelledNodes?: number;
  durationMs: number;
  outcome: 'success' | 'failure' | 'cancelled';
  error?: unknown;
  ctx?: RequestTrackingContext;
}
