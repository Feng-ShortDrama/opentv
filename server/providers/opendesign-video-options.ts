import { createHash } from 'node:crypto';
import type { VideoSpec } from '../../shared/workflow-scope.ts';
import type { VideoReceipt } from './opendesign.ts';
import type { OpenDesignVideoQueue } from './opendesign-video-queue.ts';

export type BeforeVideoDispatch = (
  submission?: { workspaceId?: string },
  spec?: Partial<VideoSpec>,
) => Promise<void>;

export interface VideoQueueStateEvent {
  status: 'queued' | 'running';
  queueAhead?: number;
  queueReason?: 'video_slot' | 'workflow';
  reason?: 'slot_wait' | 'rate_limited_requeue' | 'accepted' | 'direct';
}

export interface OpenDesignVideoOptions {
  beforeDispatch?: BeforeVideoDispatch;
  onDispatchRejected?: () => void;
  onTerminalError?: (error: unknown) => void;
  onQueueState?: (state: VideoQueueStateEvent) => Promise<void> | void;
  videoBatch?: import('../workflows/video-batch.ts').VideoBatchItem;
  onReceipt?: (receipt: VideoReceipt, spec: Partial<VideoSpec>) => Promise<void>;
  recoverableOrder?: boolean; // Only persisted receipts with account identity support recovery.
  onProgress?: (progress: number, message?: string) => void;
  model: string;
  mode?: string;
  prompt: string;
  image?: string | Buffer;
  lastImage?: string | Buffer;
  referenceImages?: Array<string | Buffer>;
  video?: string | Buffer;
  duration?: number;
  resolution?: string;
  aspectRatio?: string;
  generateAudio?: boolean;
  idempotencyKey?: string;
  workspaceId?: string;
  workspaceByUser?: Record<string, string>;
  queueTicket?: number;
  queueMaxConcurrency?: number;
  queueAbortSignal?: AbortSignal;
  onQueueEntered?: () => void;
  videoQueue?: OpenDesignVideoQueue;
  signal?: AbortSignal;
}

export function buildRetryIdempotencyKey(baseKey: string, attempt: number): string {
  if (attempt <= 0) return baseKey;
  const suffix = `:q${attempt}`;
  if (baseKey.length + suffix.length <= 128) return `${baseKey}${suffix}`;
  const digest = createHash('sha256').update(baseKey).digest('hex').slice(0, 16);
  const maxPrefix = Math.max(1, 128 - suffix.length - digest.length - 1);
  return `${baseKey.slice(0, maxPrefix)}-${digest}${suffix}`;
}
