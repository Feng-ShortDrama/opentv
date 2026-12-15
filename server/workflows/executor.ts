import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { parseWorkflowScope } from '../../shared/workflow-scope.ts';
import { ExecutionReceipt, ExecutionRevision, isGuarded, type ExecutionOptions } from './execution-guard.ts';
import { MissingProviderCredentialsError } from '../providers/errors.ts';
import { markDownstreamStale } from '../../shared/canvas-graph.ts';
import {
  computeEstimatedCostUsd,
  DEFAULT_MODEL_BY_MODALITY,
  resolveModelAlias,
} from '../../shared/model-presets.ts';
import type {
  AspectRatio,
  AssetItem,
  AssetRef,
  CanvasDocument,
  CanvasEdge,
  CanvasNode,
  MaterialPreset,
  NodeStatus,
  NodeTake,
  ProjectMetadata,
  ScriptShot,
  WorkflowJob,
} from '../../shared/types.ts';
import { emitEvent } from '../events.ts';
import {
  buildSrtFromShots,
  ffmpegMedia,
} from '../media/ffmpeg.ts';
import { CanvasRevisionConflictError, type ProjectStore } from '../projects/store.ts';

export interface GeneratedMediaOutput {
  buffer: Buffer;
  filename?: string;
  mimeType?: string;
  url?: string;
}

export interface ProviderGatewayLike {
  /** Adapters with asynchronous discovery check again immediately before submission. */
  checksDispatch?: boolean;
  generateText(input: {
    beforeDispatch?: () => Promise<void>;
    model?: string;
    providerId?: string;
    prompt: string;
    systemPrompt?: string;
    temperature?: number;
    maxTokens?: number;
    responseFormatJson?: boolean;
    signal?: AbortSignal;
  }): Promise<{
    text: string;
    model: string;
    providerId?: string;
    costUsd?: number;
  }>;

  generateImage(input: {
    beforeDispatch?: () => Promise<void>;
    requiredProviderId?: string;
    model?: string;
    providerId?: string;
    prompt: string;
    negativePrompt?: string;
    aspectRatio?: AspectRatio;
    resolution?: string;
    imagePaths?: string[];
    seed?: number;
    mode?: string;
    idempotencyKey?: string;
    signal?: AbortSignal;
  }): Promise<{
    outputs: GeneratedMediaOutput[];
    model: string;
    providerId?: string;
    costUsd?: number;
  }>;

  generateVideo(input: {
    beforeDispatch?: () => Promise<void>;
    requiredProviderId?: string;
    model?: string;
    providerId?: string;
    prompt: string;
    negativePrompt?: string;
    aspectRatio?: AspectRatio;
    resolution?: string;
    durationSec?: number;
    generateAudio?: boolean;
    firstFramePath?: string;
    lastFramePath?: string;
    referenceImagePaths?: string[];
    videoPath?: string;
    audioPath?: string;
    mode?: string;
    seed?: number;
    idempotencyKey?: string;
    signal?: AbortSignal;
  }): Promise<{
    outputs: GeneratedMediaOutput[];
    model: string;
    providerId?: string;
    costUsd?: number;
  }>;

  generateAudio(input: {
    beforeDispatch?: () => Promise<void>;
    requiredProviderId?: string;
    model?: string;
    providerId?: string;
    prompt?: string;
    text?: string;
    voiceId?: string;
    mode?: string;
    durationSec?: number;
    idempotencyKey?: string;
    signal?: AbortSignal;
  }): Promise<{
    outputs: GeneratedMediaOutput[];
    model: string;
    providerId?: string;
    costUsd?: number;
  }>;
}

export interface RunNodeOptions extends ExecutionOptions {
  jobId?: string;
  idempotencyKey?: string;
  autoCreateWorkflow?: boolean;
  signal?: AbortSignal;
  overrides?: {
    model?: string;
    prompt?: string;
    aspectRatio?: AspectRatio;
    resolution?: '480p' | '720p' | '1080p' | '2k' | '4k';
    durationSec?: number;
    generateAudio?: boolean;
    mode?: string;
    voiceId?: string;
    speakerVoice?: string;
    audioTrackKind?: 'voiceover' | 'bgm' | 'sfx';
  };
}

export interface RunWorkflowOptions extends ExecutionOptions {
  all?: boolean;
  idempotencyKey?: string;
  nodeIds?: string[];
  concurrency?: number;
  stopOnError?: boolean;
}

function dimensionsForAspect(
  aspectRatio: AspectRatio | undefined,
  resolution: string | undefined,
): { width: number; height: number } {
  const is1080 = resolution === '1080p' || resolution === '2k' || resolution === '4k';
  switch (aspectRatio) {
    case '16:9':
      return is1080 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '4:3':
      return { width: 1440, height: 1080 };
    case '3:4':
      return { width: 1080, height: 1440 };
    case '9:16':
    case 'auto':
    default:
      return is1080 ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
  }
}

function toAssetRef(item: AssetItem): AssetRef {
  return {
    id: item.id,
    relativePath: item.relativePath,
    url: item.url,
    kind: item.kind,
    category: item.category,
    role: item.role,
    mimeType: item.mimeType,
    name: item.name,
    width: item.width,
    height: item.height,
    durationSec: item.durationSec,
    sizeBytes: item.sizeBytes,
    createdAt: item.createdAt,
  };
}

function extFromMime(mimeType: string | undefined, fallbackExt: string): string {
  if (!mimeType) return fallbackExt;
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('mp4')) return '.mp4';
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('mpeg') || lower.includes('mp3')) return '.mp3';
  if (lower.includes('wav')) return '.wav';
  if (lower.includes('ogg')) return '.ogg';
  return fallbackExt;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    const firstBracket = candidate.indexOf('[');
    const lastBracket = candidate.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return JSON.parse(candidate.slice(firstBracket, lastBracket + 1));
    }
    throw new Error('Director LLM output did not contain valid JSON');
  }
}

function parseShotsFromLlm(raw: string): {
  title?: string;
  shots: ScriptShot[];
} {
  const parsed = extractJsonObject(raw) as
    | { title?: string; shots?: Array<Record<string, unknown>> }
    | Array<Record<string, unknown>>;

  const rawShots = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.shots)
      ? parsed.shots
      : [];

  const shots: ScriptShot[] = rawShots.map((item, idx) => ({
    id: String(item.id || `shot-${idx + 1}`),
    index: Number(item.index ?? idx + 1),
    title: String(item.title || `镜头 ${idx + 1}`),
    scene: String(item.scene || item.description || item.visualPrompt || ''),
    camera: item.camera ? String(item.camera) : undefined,
    lighting: item.lighting ? String(item.lighting) : undefined,
    characters: Array.isArray(item.characters)
      ? item.characters.map(String)
      : undefined,
    visualPrompt: String(
      item.visualPrompt || item.visual_prompt || item.scene || item.prompt || '',
    ),
    motionPrompt: item.motionPrompt
      ? String(item.motionPrompt)
      : item.motion_prompt
        ? String(item.motion_prompt)
        : undefined,
    dialogue: item.dialogue ? String(item.dialogue) : undefined,
    sfxPrompt: item.sfxPrompt
      ? String(item.sfxPrompt)
      : item.sfx_prompt
        ? String(item.sfx_prompt)
        : undefined,
    durationSec: Math.max(2, Math.min(12, Number(item.durationSec ?? item.duration ?? 5) || 5)),
  }));

  if (shots.length === 0) {
    throw new Error('No shots returned in director JSON');
  }

  return {
    title: !Array.isArray(parsed) && parsed.title ? String(parsed.title) : undefined,
    shots,
  };
}

export class NodeValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'NodeValidationError';
  }
}

export class WorkflowExecutor {
  private store: ProjectStore;
  private providers: ProviderGatewayLike;
  private jobs: Map<string, WorkflowJob> = new Map();
  private cancelledJobs: Set<string> = new Set();
  private abortControllers: Map<string, AbortController> = new Map();
  private activeNodeJobs: Map<string, string> = new Map();

  constructor(store: ProjectStore, providers: ProviderGatewayLike) {
    this.store = store;
    this.providers = providers;
  }

  listJobs(projectId?: string): WorkflowJob[] {
    const all = [...this.jobs.values()];
    const filtered = projectId
      ? all.filter((j) => j.projectId === projectId)
      : all;
    return filtered.sort(
      (a, b) =>
        new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );
  }

  getJob(jobId: string): WorkflowJob | undefined {
    return this.jobs.get(jobId);
  }

  cancelJob(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job || job.status === 'completed' || job.status === 'error' || job.status === 'cancelled') {
      return false;
    }
    this.cancelledJobs.add(jobId);
    const controller = this.abortControllers.get(jobId);
    if (controller && !controller.signal.aborted) {
      controller.abort(new Error('Job cancelled by user'));
    }
    const updated: WorkflowJob = {
      ...job,
      status: 'cancelled',
      finishedAt: new Date().toISOString(),
      message: '已取消',
    };
    this.jobs.set(jobId, updated);
    emitEvent({
      type: 'job:progress',
      projectId: job.projectId,
      canvasId: job.canvasId,
      nodeId: job.nodeId,
      jobId,
      payload: { job: updated },
    });
    return true;
  }

  private upsertJob(job: WorkflowJob): WorkflowJob {
    this.jobs.set(job.id, job);
    emitEvent({
      type: 'job:progress',
      projectId: job.projectId,
      canvasId: job.canvasId,
      nodeId: job.nodeId,
      jobId: job.id,
      payload: { job },
    });
    return job;
  }

  private nodeExecutionKey(projectId: string, canvasId: string, nodeId: string): string {
    return `${projectId}:${canvasId}:${nodeId}`;
  }

  isNodeRunning(projectId: string, canvasId: string, nodeId: string): boolean {
    return this.activeNodeJobs.has(this.nodeExecutionKey(projectId, canvasId, nodeId));
  }

  mergeClientCanvasNodes(existing: CanvasDocument, incomingNodes: CanvasNode[]): CanvasNode[] {
    const existingById = new Map(existing.nodes.map((n) => [n.id, n]));
    return incomingNodes.map((incoming) => {
      const prev = existingById.get(incoming.id);
      if (!prev) return incoming;
      const incomingClaimsActive =
        incoming.data.status === 'running' || incoming.data.status === 'queued';
      if (incomingClaimsActive && !this.isNodeRunning(existing.projectId, existing.id, incoming.id)) {
        const recoveredStatus: NodeStatus =
          prev.data.status === 'running' || prev.data.status === 'queued'
            ? 'idle'
            : prev.data.status;
        return {
          ...incoming,
          data: {
            ...incoming.data,
            status: recoveredStatus,
            errorMessage: prev.data.errorMessage,
            lastJobId: prev.data.lastJobId,
            ...(prev.data.outputAssets !== undefined ? { outputAssets: prev.data.outputAssets } : {}),
            ...(prev.data.outputText !== undefined ? { outputText: prev.data.outputText } : {}),
            ...(prev.data.takeHistory !== undefined ? { takeHistory: prev.data.takeHistory } : {}),
            ...(prev.data.activeTakeIndex !== undefined ? { activeTakeIndex: prev.data.activeTakeIndex } : {}),
            ...(prev.data.lastCostUsd !== undefined ? { lastCostUsd: prev.data.lastCostUsd } : {}),
            ...(prev.data.lastDurationMs !== undefined ? { lastDurationMs: prev.data.lastDurationMs } : {}),
          },
        };
      }
      return incoming;
    });
  }

  async reconcileCanvasExecutionState(canvas: CanvasDocument): Promise<CanvasDocument> {
    const stuckIds = canvas.nodes
      .filter(
        (n) =>
          (n.data.status === 'running' || n.data.status === 'queued') &&
          !this.isNodeRunning(canvas.projectId, canvas.id, n.id),
      )
      .map((n) => n.id);
    if (stuckIds.length === 0) return canvas;

    const stuckSet = new Set(stuckIds);
    const { canvas: repaired } = await this.store.mutateCanvas(
      canvas.projectId,
      canvas.id,
      (latest) => ({
        patch: {
          nodes: latest.nodes.map((n) => {
            if (
              !stuckSet.has(n.id) ||
              (n.data.status !== 'running' && n.data.status !== 'queued') ||
              this.isNodeRunning(latest.projectId, latest.id, n.id)
            ) {
              return n;
            }
            const lastJob = n.data.lastJobId ? this.jobs.get(n.data.lastJobId) : undefined;
            if (lastJob?.status === 'error') {
              return {
                ...n,
                data: {
                  ...n.data,
                  status: 'error' as NodeStatus,
                  errorMessage: lastJob.error || lastJob.message || n.data.errorMessage,
                },
              };
            }
            if (lastJob?.status === 'completed') {
              return {
                ...n,
                data: {
                  ...n.data,
                  status: 'completed' as NodeStatus,
                  errorMessage: undefined,
                },
              };
            }
            return {
              ...n,
              data: {
                ...n.data,
                status: 'idle' as NodeStatus,
                errorMessage: undefined,
              },
            };
          }),
        },
        meta: undefined,
      }),
    );
    return repaired;
  }

  private async setNodeStatus(
    projectId: string,
    canvasId: string,
    nodeId: string,
    status: NodeStatus,
    extra: Partial<CanvasNode['data']> = {},
    expectedJobId?: string,
    revision = new ExecutionRevision(),
  ): Promise<CanvasDocument> {
    const { canvas, meta: updatedNode } = await revision.write(expectedRevision => this.store.mutateCanvas<CanvasNode | null>(
      projectId,
      canvasId,
      (latest) => {
        const idx = latest.nodes.findIndex((n) => n.id === nodeId);
        if (idx === -1) {
          throw new Error(`Node not found: ${nodeId}`);
        }
        const existing = latest.nodes[idx];
        if (
          expectedJobId &&
          existing.data.lastJobId &&
          existing.data.lastJobId !== expectedJobId
        ) {
          return { patch: {}, meta: null };
        }
        const merged: CanvasNode = {
          ...existing,
          data: {
            ...existing.data,
            status,
            ...extra,
          },
        };
        const nodes = [...latest.nodes];
        nodes[idx] = merged;
        return { patch: { nodes }, meta: merged };
      },
      { expectedRevision },
    ));
    if (updatedNode) {
      emitEvent({
        type: 'node:updated',
        projectId,
        canvasId,
        nodeId,
        payload: { node: updatedNode },
      });
      emitEvent({
        type: 'canvas:updated',
        projectId,
        canvasId,
        payload: { canvas },
      });
    }
    return canvas;
  }

  private async propagateDownstreamStale(
    projectId: string,
    canvas: CanvasDocument,
    sourceNodeId: string,
    reason: string,
    revision = new ExecutionRevision(),
  ): Promise<{ canvas: CanvasDocument; staleIds: string[] }> {
    const preview = markDownstreamStale(
      canvas.nodes,
      canvas.edges,
      [sourceNodeId],
      reason,
    );
    if (preview.staleIds.length === 0) {
      return { canvas, staleIds: [] };
    }

    const { canvas: updatedCanvas, meta: staleIds } = await revision.write(expectedRevision => this.store.mutateCanvas(
      projectId,
      canvas.id,
      (latestCanvas) => {
        const marked = markDownstreamStale(
          latestCanvas.nodes,
          latestCanvas.edges,
          [sourceNodeId],
          reason,
        );
        return {
          patch: marked.staleIds.length > 0 ? { nodes: marked.nodes } : {},
          meta: marked.staleIds,
        };
      },
      { expectedRevision },
    ));

    for (const staleId of staleIds) {
      const staleNode = updatedCanvas.nodes.find((n) => n.id === staleId);
      if (staleNode) {
        emitEvent({
          type: 'node:updated',
          projectId,
          canvasId: updatedCanvas.id,
          nodeId: staleId,
          payload: { node: staleNode },
        });
      }
    }

    return { canvas: updatedCanvas, staleIds };
  }

  private async resolvePresetSnippets(node: CanvasNode): Promise<string[]> {
    const presets = node.data.presets;
    if (!presets) return [];
    const ids = [
      presets.styleId,
      presets.paletteId,
      presets.compositionId,
      presets.rhythmId,
      presets.cameraId,
      ...(presets.characterIds ?? []),
    ].filter((id): id is string => Boolean(id));
    if (ids.length === 0) return [];
    const materials = await this.store.listMaterials();
    const byId = new Map<string, MaterialPreset>(materials.map((m) => [m.id, m]));
    return ids
      .map((id) => byId.get(id)?.promptSnippet)
      .filter((s): s is string => Boolean(s));
  }

  private async resolveConsistencyContext(
    project: ProjectMetadata,
    canvas: CanvasDocument,
    node: CanvasNode,
  ): Promise<{ promptSnippets: string[]; refImagePaths: string[] }> {
    const lock = canvas.consistencyLock;
    if (!lock?.locked || (node.type !== 'image' && node.type !== 'video')) {
      return { promptSnippets: [], refImagePaths: [] };
    }

    const promptSnippets: string[] = [];
    const refImagePaths: string[] = [];
    const seenPaths = new Set<string>();

    const pushAssetPath = async (relativePath?: string) => {
      if (!relativePath) return;
      try {
        const abs = await this.store.resolveAssetAbsolutePath(
          project.id,
          relativePath,
        );
        if (!seenPaths.has(abs)) {
          seenPaths.add(abs);
          refImagePaths.push(abs);
        }
      } catch {
        // Ignore missing/invalid ref path
      }
    };

    const materials = await this.store.listMaterials();
    const materialById = new Map<string, MaterialPreset>(
      materials.map((m) => [m.id, m]),
    );

    if (lock.stylePrompt?.trim()) {
      promptSnippets.push(lock.stylePrompt.trim());
    }
    if (lock.styleId && materialById.get(lock.styleId)?.promptSnippet) {
      promptSnippets.push(materialById.get(lock.styleId)!.promptSnippet);
    }
    if (lock.paletteId && materialById.get(lock.paletteId)?.promptSnippet) {
      promptSnippets.push(materialById.get(lock.paletteId)!.promptSnippet);
    }

    const entitiesById = new Map(
      (project.entities ?? []).map((e) => [e.id, e]),
    );
    const canvasNodesById = new Map(canvas.nodes.map((n) => [n.id, n]));

    for (const charId of lock.characterIds ?? []) {
      const entity = entitiesById.get(charId);
      if (entity) {
        if (entity.visualPrompt?.trim()) {
          promptSnippets.push(`${entity.name}: ${entity.visualPrompt.trim()}`);
        }
        await pushAssetPath(entity.refAssetPath);
        if (entity.refNodeId) {
          const refNode = canvasNodesById.get(entity.refNodeId);
          for (const out of refNode?.data.outputAssets ?? []) {
            if (out.kind === 'image') {
              await pushAssetPath(out.relativePath);
            }
          }
        }
        continue;
      }

      const mat = materialById.get(charId);
      if (mat?.promptSnippet) {
        promptSnippets.push(mat.promptSnippet);
      }
    }

    return { promptSnippets, refImagePaths };
  }

  private async collectUpstreamInputs(
    project: ProjectMetadata,
    canvas: CanvasDocument,
    node: CanvasNode,
  ): Promise<{
    promptParts: string[];
    shots: ScriptShot[];
    firstFramePath?: string;
    lastFramePath?: string;
    referenceImagePaths: string[];
    videoClipPaths: Array<{ path: string; durationSec?: number }>;
    audioTracks: Array<{
      path: string;
      role?: 'voiceover' | 'bgm' | 'sfx';
      startSec?: number;
      volume?: number;
    }>;
  }> {
    const projectId = project.id;
    const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
    const incomingEntries = canvas.edges
      .filter((e) => e.target === node.id)
      .map((edge) => ({ edge, source: byId.get(edge.source) }))
      .filter((entry): entry is { edge: CanvasEdge; source: CanvasNode } => Boolean(entry.source))
      .sort((a, b) => {
        const dy = a.source.position.y - b.source.position.y;
        if (Math.abs(dy) > 20) return dy;
        const dx = a.source.position.x - b.source.position.x;
        if (dx !== 0) return dx;
        return a.edge.id.localeCompare(b.edge.id);
      });

    const promptParts: string[] = [];
    const shots: ScriptShot[] = [];
    const imageEntries: Array<{ ref: AssetRef; targetHandle?: string }> = [];
    const videoAssets: Array<{ ref: AssetRef; node: CanvasNode }> = [];
    const audioAssets: Array<{ ref: AssetRef; node: CanvasNode }> = [];
    const seenTextNodeIds = new Set<string>();
    const seenVideoKeys = new Set<string>();
    const seenAudioKeys = new Set<string>();

    for (const { edge, source: up } of incomingEntries) {
      const targetHandle = edge.targetHandle?.trim() || undefined;

      if (up.type === 'text' || up.type === 'script' || up.type === 'director') {
        if (!seenTextNodeIds.has(up.id)) {
          seenTextNodeIds.add(up.id);
          const txt = (up.data.outputText || up.data.prompt || '').trim();
          if (txt) {
            promptParts.push(txt);
          }
          if (up.data.scriptShots?.length) {
            shots.push(...up.data.scriptShots);
          }
        }
      }
      if (up.type === 'image') {
        const refs = up.data.outputAssets?.length
          ? up.data.outputAssets
          : up.data.inputAssets ?? [];
        for (const r of refs) {
          if (r.kind === 'image') {
            imageEntries.push({ ref: r, targetHandle });
          }
        }
      }
      if (up.type === 'video' || up.type === 'editor') {
        const refs = up.data.outputAssets?.length
          ? up.data.outputAssets
          : up.data.inputAssets ?? [];
        for (const r of refs) {
          if (r.kind === 'video') {
            const key = `${up.id}:${r.id}:${r.relativePath}`;
            if (!seenVideoKeys.has(key)) {
              seenVideoKeys.add(key);
              videoAssets.push({ ref: r, node: up });
            }
          }
        }
      }
      if (up.type === 'audio') {
        const refs = up.data.outputAssets?.length
          ? up.data.outputAssets
          : up.data.inputAssets ?? [];
        for (const r of refs) {
          if (r.kind === 'audio') {
            const key = `${up.id}:${r.id}:${r.relativePath}`;
            if (!seenAudioKeys.has(key)) {
              seenAudioKeys.add(key);
              audioAssets.push({ ref: r, node: up });
            }
          }
        }
      }
    }

    for (const ownRef of node.data.inputAssets ?? []) {
      if (ownRef.kind === 'image') imageEntries.push({ ref: ownRef });
      if (ownRef.kind === 'video') videoAssets.push({ ref: ownRef, node });
      if (ownRef.kind === 'audio') audioAssets.push({ ref: ownRef, node });
    }

    const resolvedImages: Array<{ path: string; ref: AssetRef; targetHandle?: string }> = [];
    for (const entry of imageEntries) {
      try {
        const abs = await this.store.resolveAssetAbsolutePath(
          projectId,
          entry.ref.relativePath,
        );
        resolvedImages.push({
          path: abs,
          ref: entry.ref,
          targetHandle: entry.targetHandle,
        });
      } catch {
        // Skip invalid asset path
      }
    }

    const handleFirstFrame = resolvedImages.find((i) => i.targetHandle === 'first_frame');
    const handleLastFrame = resolvedImages.find((i) => i.targetHandle === 'last_frame');
    const handleRefImages = resolvedImages.filter((i) => i.targetHandle === 'ref_image');
    const legacyImages = resolvedImages.filter(
      (i) => !i.targetHandle || i.targetHandle === 'in',
    );
    const nonLastImages = resolvedImages.filter(
      (i) => i.targetHandle !== 'last_frame',
    );

    const firstFrame =
      handleFirstFrame ??
      legacyImages.find((i) => i.ref.role === 'first_frame') ??
      legacyImages[0] ??
      nonLastImages.find((i) => i.ref.role === 'first_frame') ??
      nonLastImages[0];
    const roleEndFrame = resolvedImages.find(
      (i) => i.ref.role === 'end_frame' && i !== firstFrame,
    );
    const lastFrame =
      handleLastFrame ??
      roleEndFrame ??
      (firstFrame ? legacyImages.find((i) => i !== firstFrame) : undefined);

    const videoClipPaths: Array<{ path: string; durationSec?: number }> = [];
    const videoNodeIdToClipIndex = new Map<string, number>();
    for (const entry of videoAssets) {
      try {
        const abs = await this.store.resolveAssetAbsolutePath(
          projectId,
          entry.ref.relativePath,
        );
        if (!videoNodeIdToClipIndex.has(entry.node.id)) {
          videoNodeIdToClipIndex.set(entry.node.id, videoClipPaths.length);
        }
        videoClipPaths.push({
          path: abs,
          durationSec: entry.ref.durationSec ?? entry.node.data.durationSec,
        });
      } catch {
        // Skip missing video path
      }
    }

    const clipsForTiming =
      videoClipPaths.length > 0
        ? videoClipPaths
        : resolvedImages.map((i) => ({ path: i.path, durationSec: 3 }));

    const allCanvasShots =
      shots.length > 0 ? shots : canvas.nodes.flatMap((n) => n.data.scriptShots ?? []);
    const audioNodeIdToClipIndex = new Map<string, number>();
    for (let sIdx = 0; sIdx < allCanvasShots.length; sIdx++) {
      const shot = allCanvasShots[sIdx];
      if (!shot.audioNodeId) continue;
      if (shot.videoNodeId && videoNodeIdToClipIndex.has(shot.videoNodeId)) {
        audioNodeIdToClipIndex.set(shot.audioNodeId, videoNodeIdToClipIndex.get(shot.videoNodeId)!);
      } else if (sIdx < clipsForTiming.length) {
        audioNodeIdToClipIndex.set(shot.audioNodeId, sIdx);
      }
    }

    const rawAudioTracks: Array<{
      path: string;
      role?: 'voiceover' | 'bgm' | 'sfx';
      startSec?: number;
      clipIndex?: number;
      volume?: number;
    }> = [];
    for (const entry of audioAssets) {
      try {
        const abs = await this.store.resolveAssetAbsolutePath(
          projectId,
          entry.ref.relativePath,
        );
        const modeLower = (entry.node.data.mode || '').toLowerCase();
        const explicitKind = entry.node.data.audioTrackKind;
        const role: 'voiceover' | 'bgm' | 'sfx' =
          explicitKind ??
          (entry.ref.role === 'bgm' || modeLower.includes('music')
            ? 'bgm'
            : entry.ref.role === 'sfx' || modeLower.includes('sfx')
              ? 'sfx'
              : 'voiceover');
        const clipIndex = audioNodeIdToClipIndex.get(entry.node.id);
        rawAudioTracks.push({
          path: abs,
          role,
          ...(clipIndex !== undefined ? { clipIndex } : {}),
          volume: role === 'bgm' ? 0.25 : 1.0,
        });
      } catch {
        // Skip missing audio path
      }
    }

    const audioTracks = await ffmpegMedia.alignSequentialAudioTracks(
      clipsForTiming,
      rawAudioTracks,
    );

    const consistency = await this.resolveConsistencyContext(
      project,
      canvas,
      node,
    );
    const mergedRefPaths = [...consistency.refImagePaths];
    for (const img of handleRefImages) {
      if (!mergedRefPaths.includes(img.path)) {
        mergedRefPaths.push(img.path);
      }
    }
    for (const img of resolvedImages) {
      if (!mergedRefPaths.includes(img.path)) {
        mergedRefPaths.push(img.path);
      }
    }

    return {
      promptParts: [...promptParts, ...consistency.promptSnippets],
      shots,
      firstFramePath: firstFrame?.path ?? consistency.refImagePaths[0],
      lastFramePath: lastFrame?.path,
      referenceImagePaths: mergedRefPaths,
      videoClipPaths,
      audioTracks,
    };
  }

  private async composePrompt(
    node: CanvasNode,
    upstreamPromptParts: string[],
  ): Promise<string> {
    // Visual style/palette/composition/camera presets must never pollute audio dialogue/SFX prompts.
    const presetSnippets =
      node.type === 'audio' ? [] : await this.resolvePresetSnippets(node);
    const parts = [
      node.data.prompt?.trim(),
      ...upstreamPromptParts,
      ...presetSnippets,
    ].filter((p): p is string => Boolean(p && p.length > 0));
    return parts.join('\n\n');
  }

  async runNode(
    projectId: string,
    canvasId: string | undefined,
    nodeId: string,
    options: RunNodeOptions = {},
    workflowRevision?: ExecutionRevision,
  ): Promise<{ node: CanvasNode; canvas: CanvasDocument; job: WorkflowJob }> {
    const project = await this.store.getProject(projectId);
    let canvas = await this.store.getCanvas(projectId, canvasId);
    const guarded = isGuarded(options);
    const revision = workflowRevision ?? new ExecutionRevision(options.expectedRevision ?? (guarded ? canvas.revision : undefined));
    const readCanvas = () => this.store.getCanvas(project.id, canvas.id);
    if (!workflowRevision && options.expectedRevision !== undefined && options.expectedRevision !== canvas.revision) {
      throw new CanvasRevisionConflictError(options.expectedRevision, canvas.revision ?? '');
    }
    if (options.authorizedNodeIds && !options.authorizedNodeIds.includes(nodeId)) {
      throw new NodeValidationError(`Node is outside the authorized scope: ${nodeId}`);
    }
    const targetNode = canvas.nodes.find((n) => n.id === nodeId);
    if (!targetNode) {
      throw new Error(`Node not found: ${nodeId}`);
    }

    // Validate empty text node BEFORE creating a job or setting status to running.
    const preflightNode: CanvasNode = {
      ...targetNode,
      data: {
        ...targetNode.data,
        ...(options.overrides ?? {}),
      },
    };
    if (preflightNode.type === 'text') {
      const preflightUpstream = await this.collectUpstreamInputs(
        project,
        canvas,
        preflightNode,
      );
      const preflightPrompt = await this.composePrompt(
        preflightNode,
        preflightUpstream.promptParts,
      );
      if (!preflightPrompt.trim()) {
        throw new NodeValidationError(
          '文本节点缺少有效输入，请先填写正文/提示词、选择预设或连接有内容的上游节点。',
        );
      }
    }

    const jobId = options.jobId ?? `job-${randomUUID().slice(0, 8)}`;
    const nodeExecKey = this.nodeExecutionKey(project.id, canvas.id, nodeId);
    const receipt = new ExecutionReceipt(project.rootDir, canvas.id, nodeId, options.idempotencyKey?.trim());
    if (guarded) await receipt.check();
    const priorPending = guarded ? undefined : await receipt.pendingJob();
    const active = this.activeNodeJobs.get(nodeExecKey);
    if (active && (guarded || !options.jobId)) {
      throw new NodeValidationError(`Node ${nodeId} is already running as job ${active}. Check that job before retrying.`);
    }
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const controller = new AbortController();
    this.abortControllers.set(jobId, controller);
    this.activeNodeJobs.set(nodeExecKey, jobId);
    const onParentAbort = () => controller.abort(options.signal?.reason);
    if (options.signal) {
      if (options.signal.aborted) {
        controller.abort(options.signal.reason);
      } else {
        options.signal.addEventListener('abort', onParentAbort, { once: true });
      }
    }

    let job = this.upsertJob({
      id: jobId,
      projectId: project.id,
      canvasId: canvas.id,
      nodeId,
      kind: targetNode.type === 'director' ? 'director' : targetNode.type === 'editor' ? 'stitch' : 'node',
      status: 'running',
      progress: 10,
      message: `正在执行 ${targetNode.data.label || targetNode.type}...`,
      startedAt,
    });

    let claimed = false;
    let dispatched = false;
    let started = false;
    const checkCurrent = async () => {
      await revision.check(readCanvas);
      controller.signal.throwIfAborted();
    };
    const beforeDispatch = async () => {
      await checkCurrent();
      dispatched = true;
    };
    try {
      if (guarded) {
        await receipt.claim(jobId);
        claimed = true;
      }
      canvas = await this.setNodeStatus(project.id, canvas.id, nodeId, 'running', {
        lastJobId: jobId,
        errorMessage: undefined,
        stale: false,
        staleReason: undefined,
        staleSince: undefined,
      }, undefined, revision);
      started = true;
      if (controller.signal.aborted || this.cancelledJobs.has(jobId)) {
        throw new Error('Job cancelled');
      }

      const currentNode = canvas.nodes.find((n) => n.id === nodeId)!;
      const effectiveNode: CanvasNode = {
        ...currentNode,
        data: {
          ...currentNode.data,
          ...(options.overrides ?? {}),
        },
      };

      const upstream = await this.collectUpstreamInputs(
        project,
        canvas,
        effectiveNode,
      );
      const combinedPrompt = await this.composePrompt(
        effectiveNode,
        upstream.promptParts,
      );

      let costUsd = 0;
      let usedModel = effectiveNode.data.model;
      let usedProviderId = effectiveNode.data.providerId;
      const updatePatch: Partial<CanvasNode['data']> = {};
      const modeLower = (effectiveNode.data.mode || '').toLowerCase();
      const executionIdempotencyKey =
        options.idempotencyKey?.trim() || `${jobId}:${effectiveNode.id}`;

      const type = effectiveNode.type;
      const required = type === 'image' || type === 'video' || type === 'audio'
        ? options.requiredProviderIds?.[type] ?? options.requiredProviderId
        : undefined;
      const requiredProviderId = required === 'opendesign' ? 'opendesign-account' : required;
      if (requiredProviderId !== undefined && !requiredProviderId.trim()) {
        throw new NodeValidationError('An explicit provider ID cannot be empty.');
      }
      const mediaRoute = { requiredProviderId, providerId: requiredProviderId ?? effectiveNode.data.providerId };
      await checkCurrent();
      if (effectiveNode.type === 'text') {
        if (!combinedPrompt.trim()) {
          throw new NodeValidationError(
            '文本节点缺少有效输入，请先填写正文/提示词、选择预设或连接有内容的上游节点。',
          );
        }
        if (effectiveNode.data.model || modeLower === 'llm') {
          const model = effectiveNode.data.model ? resolveModelAlias(effectiveNode.data.model) : undefined;
          dispatched = !this.providers.checksDispatch;
          const res = await this.providers.generateText({
            beforeDispatch,
            model,
            providerId: effectiveNode.data.providerId,
            prompt: combinedPrompt,
            systemPrompt:
              '你是 OpenTV 资深影视创意文案，请输出精炼、画面感强的提示词或故事梗概。',
            signal: controller.signal,
          });
          updatePatch.outputText = res.text;
          usedModel = res.model;
          usedProviderId = res.providerId ?? usedProviderId;
          costUsd = res.costUsd ?? computeEstimatedCostUsd(res.model);
        } else {
          updatePatch.outputText = combinedPrompt;
        }
      } else if (effectiveNode.type === 'script') {
        if (
          effectiveNode.data.scriptShots?.length &&
          modeLower === 'manual'
        ) {
          updatePatch.outputText =
            effectiveNode.data.outputText || combinedPrompt;
        } else {
          const model = effectiveNode.data.model ? resolveModelAlias(effectiveNode.data.model) : undefined;
          dispatched = !this.providers.checksDispatch;
          const res = await this.providers.generateText({
            beforeDispatch,
            model,
            providerId: effectiveNode.data.providerId,
            prompt: `请把以下故事或创意拆解为 3-5 个适合竖屏短剧/漫剧制作的分镜 JSON：\n\n${combinedPrompt || '霓虹雨夜，侦探在街头追寻失踪线索。'}\n\n严格返回 JSON 格式：{"title":"剧名","shots":[{"index":1,"title":"镜头标题","scene":"中文场景描述","camera":"运镜","visualPrompt":"detailed English visual prompt for keyframe image generation","motionPrompt":"camera and subject motion prompt for I2V","dialogue":"中文台词","durationSec":5}]}`,
            systemPrompt:
              '你是专业短剧与漫剧分镜编剧。只输出合法 JSON，不要多余解释。',
            responseFormatJson: true,
            signal: controller.signal,
          });
          const parsed = parseShotsFromLlm(res.text);
          updatePatch.scriptShots = parsed.shots;
          updatePatch.outputText = parsed.shots
            .map(
              (s) =>
                `Shot ${s.index} [${s.title}] (${s.durationSec}s): ${s.scene}${s.dialogue ? ` | 台词: "${s.dialogue}"` : ''}`,
            )
            .join('\n');
          usedModel = res.model;
          usedProviderId = res.providerId ?? usedProviderId;
          costUsd = res.costUsd ?? computeEstimatedCostUsd(res.model);
        }
      } else if (effectiveNode.type === 'director') {
        const model = effectiveNode.data.model ? resolveModelAlias(effectiveNode.data.model) : undefined;
        dispatched = !this.providers.checksDispatch;
        const res = await this.providers.generateText({
          beforeDispatch,
          model,
          providerId: effectiveNode.data.providerId,
          prompt: `请作为 AI 导演把以下剧情拆解为 3 个紧凑、戏剧冲突强烈的分镜，并给出角色一致的英文视觉提示词与中文配音台词：\n\n${combinedPrompt || '霓虹雨夜，男主林夜在雨中接起神秘电话，随后转身奔入巷道，最终发现线索。'}\n\n严格返回 JSON：{"title":"短剧分镜","shots":[{"index":1,"title":"镜头标题","scene":"场景描述","camera":"镜头运动","visualPrompt":"consistent cinematic English prompt","motionPrompt":"dynamic I2V motion prompt","dialogue":"角色台词","durationSec":5}]}`,
          systemPrompt:
            '你是 OpenTV AI 导演台。只返回严格合法的 JSON 对象，包含 title 和 shots 数组。',
          responseFormatJson: true,
          signal: controller.signal,
        });
        const parsed = parseShotsFromLlm(res.text);
        updatePatch.scriptShots = parsed.shots;
        updatePatch.outputText = parsed.shots
          .map((s) => `Shot ${s.index}: ${s.title} — ${s.scene}`)
          .join('\n');
        usedModel = res.model;
        usedProviderId = res.providerId ?? usedProviderId;
        costUsd = res.costUsd ?? computeEstimatedCostUsd(res.model);

        const shouldAutoWire =
          options.autoCreateWorkflow ?? effectiveNode.data.autoCreateWorkflow ?? true;
        if (shouldAutoWire && !options.authorizedNodeIds) {
          canvas = await this.autoWireDirectorShots(
            project.id,
            canvas.id,
            effectiveNode,
            parsed.shots,
            revision,
          );
          updatePatch.scriptShots = parsed.shots;
        }
      } else if (effectiveNode.type === 'image') {
        const defaultImgModel =
          modeLower === 'upscale'
            ? 'atlascloud/image-upscaler'
            : (modeLower === 'multi_ref_i2i' || modeLower === 'edit' || modeLower === 'image-to-image') &&
                upstream.referenceImagePaths.length > 0
              ? 'google/nano-banana-3/edit'
              : DEFAULT_MODEL_BY_MODALITY.image;
        const model = resolveModelAlias(
          effectiveNode.data.model || defaultImgModel,
        );
        usedModel = model;
        const aspectRatio = effectiveNode.data.aspectRatio ?? project.aspectRatio ?? '9:16';
        dispatched = !this.providers.checksDispatch;
        const res = await this.providers.generateImage({
          beforeDispatch,
          model,
          ...mediaRoute,
          prompt:
            combinedPrompt ||
            'cinematic vertical 9:16 keyframe still, atmospheric lighting, high detail',
          negativePrompt: effectiveNode.data.negativePrompt,
          aspectRatio,
          resolution: effectiveNode.data.resolution,
          imagePaths: upstream.referenceImagePaths,
          seed: effectiveNode.data.seed,
          mode: effectiveNode.data.mode,
          idempotencyKey: executionIdempotencyKey,
          signal: controller.signal,
        });
        usedModel = res.model || model;
        usedProviderId = res.providerId || usedProviderId;

        const savedRefs: AssetRef[] = [];
        for (let i = 0; i < res.outputs.length; i++) {
          const out = res.outputs[i];
          const ext = extFromMime(out.mimeType, '.png');
          const saved = await this.store.saveAssetBuffer(project.id, {
            buffer: out.buffer,
            filename: out.filename || `${effectiveNode.id}-${i + 1}${ext}`,
            kind: 'image',
            category: 'image',
            role: i === 0 ? 'first_frame' : 'reference',
            mimeType: out.mimeType,
            canvasId: canvas.id,
            nodeId: effectiveNode.id,
            model,
            prompt: combinedPrompt,
            source: 'generated',
          });
          savedRefs.push(toAssetRef(saved));
          emitEvent({
            type: 'assets:updated',
            projectId: project.id,
            canvasId: canvas.id,
            payload: { asset: saved },
          });
        }
        updatePatch.outputAssets = savedRefs;
        costUsd =
          res.costUsd ??
          computeEstimatedCostUsd(model, { count: Math.max(1, savedRefs.length) });
      } else if (effectiveNode.type === 'video') {
        const isLipsync =
          modeLower === 'lipsync' || modeLower === 'lip-sync' || (effectiveNode.data.model || '').includes('lipsync');
        const isUpscale =
          modeLower === 'upscale' || (effectiveNode.data.model || '').includes('video-upscaler');
        const isExtend =
          modeLower === 'extend' || modeLower === 'video-extend' || modeLower === 'video_extend' || (effectiveNode.data.model || '').includes('video-extend');
        const isFirstLast =
          modeLower === 'first-last-frame' || modeLower === 'first_last_frame';
        const isRef2V =
          modeLower === 'reference-to-video' || modeLower === 'reference_to_video' || modeLower === 'ref2v';

        const upstreamVideoPath = upstream.videoClipPaths[0]?.path;
        const upstreamAudioPath = upstream.audioTracks[0]?.path;

        if (isLipsync && (!upstreamVideoPath || !upstreamAudioPath)) {
          throw new Error('Lip-Sync 模式需要上游同时连接视频片段与音频/配音节点');
        }
        if ((isUpscale || isExtend) && !upstreamVideoPath) {
          throw new Error(`${isUpscale ? '视频超分' : '视频续写'}模式需要上游连接至少一个视频片段`);
        }

        const hasFirstFrame = Boolean(upstream.firstFramePath);
        const defaultVideoModel = isLipsync
          ? 'veed/lipsync'
          : isUpscale
            ? 'atlascloud/video-upscaler'
            : isExtend
              ? 'alibaba/happywan/video-extend'
              : isFirstLast
                ? 'black-forest-labs/flux-3/first-last-frame-to-video'
                : isRef2V
                  ? 'minimax/h3-fast/reference-to-video'
                  : hasFirstFrame
                    ? DEFAULT_MODEL_BY_MODALITY.video
                    : 'minimax/h3-developer/text-to-video';

        const model = resolveModelAlias(
          effectiveNode.data.model || defaultVideoModel,
        );
        usedModel = model;
        const durationSec = effectiveNode.data.durationSec ?? 5;
        const aspectRatio = effectiveNode.data.aspectRatio ?? project.aspectRatio ?? '9:16';

        dispatched = !this.providers.checksDispatch;
        const res = await this.providers.generateVideo({
          beforeDispatch,
          model,
          ...mediaRoute,
          prompt:
            combinedPrompt ||
            'smooth cinematic camera movement, natural atmospheric motion',
          negativePrompt: effectiveNode.data.negativePrompt,
          aspectRatio,
          resolution: effectiveNode.data.resolution ?? '720p',
          durationSec,
          generateAudio: effectiveNode.data.generateAudio ?? false,
          firstFramePath: upstream.firstFramePath,
          lastFramePath: upstream.lastFramePath,
          referenceImagePaths: upstream.referenceImagePaths,
          videoPath: upstreamVideoPath,
          audioPath: upstreamAudioPath,
          mode: effectiveNode.data.mode,
          seed: effectiveNode.data.seed,
          idempotencyKey: executionIdempotencyKey,
          signal: controller.signal,
        });
        usedModel = res.model || model;
        usedProviderId = res.providerId || usedProviderId;

        const savedRefs: AssetRef[] = [];
        for (let i = 0; i < res.outputs.length; i++) {
          const out = res.outputs[i];
          const ext = extFromMime(out.mimeType, '.mp4');
          const saved = await this.store.saveAssetBuffer(project.id, {
            buffer: out.buffer,
            filename: out.filename || `${effectiveNode.id}-${i + 1}${ext}`,
            kind: 'video',
            category: 'video',
            role: 'clip',
            mimeType: out.mimeType,
            canvasId: canvas.id,
            nodeId: effectiveNode.id,
            model,
            prompt: combinedPrompt,
            source: 'generated',
            durationSec,
          });
          try {
            const abs = await this.store.resolveAssetAbsolutePath(
              project.id,
              saved.relativePath,
            );
            const probe = await ffmpegMedia.probeMedia(abs);
            const enriched = await this.store.registerExistingAsset(
              project.id,
              saved.relativePath,
              {
                ...saved,
                durationSec: probe.durationSec || durationSec,
                width: probe.width || undefined,
                height: probe.height || undefined,
              },
            );
            savedRefs.push(toAssetRef(enriched));
          } catch {
            savedRefs.push(toAssetRef(saved));
          }
          emitEvent({
            type: 'assets:updated',
            projectId: project.id,
            canvasId: canvas.id,
            payload: { asset: saved },
          });
        }
        updatePatch.outputAssets = savedRefs;
        costUsd =
          res.costUsd ?? computeEstimatedCostUsd(model, { durationSec });
      } else if (effectiveNode.type === 'audio') {
        const model = resolveModelAlias(
          effectiveNode.data.model || DEFAULT_MODEL_BY_MODALITY.audio,
        );
        usedModel = model;
        const textOrPrompt =
          effectiveNode.data.dialogueText?.trim() ||
          combinedPrompt ||
          '欢迎来到 OpenTV 智能短剧工作室。';
        const effectiveVoiceId =
          effectiveNode.data.speakerVoice || effectiveNode.data.voiceId;

        dispatched = !this.providers.checksDispatch;
        const res = await this.providers.generateAudio({
          beforeDispatch,
          model,
          ...mediaRoute,
          text: textOrPrompt,
          prompt: textOrPrompt,
          voiceId: effectiveVoiceId,
          mode: effectiveNode.data.mode,
          durationSec: effectiveNode.data.durationSec,
          idempotencyKey: executionIdempotencyKey,
          signal: controller.signal,
        });
        usedModel = res.model || model;
        usedProviderId = res.providerId || usedProviderId;

        const savedRefs: AssetRef[] = [];
        for (let i = 0; i < res.outputs.length; i++) {
          const out = res.outputs[i];
          const ext = extFromMime(out.mimeType, '.mp3');
          const role =
            effectiveNode.data.audioTrackKind ??
            (modeLower.includes('music')
              ? 'bgm'
              : modeLower.includes('sfx')
                ? 'sfx'
                : 'voiceover');
          const saved = await this.store.saveAssetBuffer(project.id, {
            buffer: out.buffer,
            filename: out.filename || `${effectiveNode.id}-${i + 1}${ext}`,
            kind: 'audio',
            category: 'audio',
            role,
            mimeType: out.mimeType,
            canvasId: canvas.id,
            nodeId: effectiveNode.id,
            model,
            prompt: textOrPrompt,
            source: 'generated',
          });
          try {
            const abs = await this.store.resolveAssetAbsolutePath(
              project.id,
              saved.relativePath,
            );
            const probe = await ffmpegMedia.probeMedia(abs);
            const enriched = await this.store.registerExistingAsset(
              project.id,
              saved.relativePath,
              {
                ...saved,
                durationSec: probe.durationSec || undefined,
              },
            );
            savedRefs.push(toAssetRef(enriched));
          } catch {
            savedRefs.push(toAssetRef(saved));
          }
          emitEvent({
            type: 'assets:updated',
            projectId: project.id,
            canvasId: canvas.id,
            payload: { asset: saved },
          });
        }
        updatePatch.outputAssets = savedRefs;
        costUsd = res.costUsd ?? computeEstimatedCostUsd(model);
      } else if (effectiveNode.type === 'editor') {
        const clips =
          upstream.videoClipPaths.length > 0
            ? upstream.videoClipPaths
            : upstream.referenceImagePaths.map((p) => ({ path: p, durationSec: 3 }));
        if (clips.length === 0) {
          throw new Error('剪辑器节点缺少上游视频或图片片段');
        }
        const dims = dimensionsForAspect(
          effectiveNode.data.aspectRatio ?? project.aspectRatio,
          effectiveNode.data.resolution ?? '1080p',
        );
        const filename = `final-${Date.now()}.mp4`;
        const relativePath = `assets/videos/${filename}`;
        const absOutputPath = path.join(project.rootDir, relativePath);

        const canvasShots =
          upstream.shots.length > 0
            ? upstream.shots
            : canvas.nodes.flatMap((n) => n.data.scriptShots ?? []);
        const subtitlesSrt =
          canvasShots.length > 0
            ? buildSrtFromShots(
                canvasShots,
                clips.map((c) => c.durationSec ?? 5),
              )
            : undefined;

        const stitched = await ffmpegMedia.stitchClips({
          clips,
          audioTracks: upstream.audioTracks,
          outputPath: absOutputPath,
          width: effectiveNode.data.width ?? dims.width,
          height: effectiveNode.data.height ?? dims.height,
          fps: effectiveNode.data.fps ?? 24,
          subtitlesSrt,
        });

        const registered = await this.store.registerExistingAsset(
          project.id,
          relativePath,
          {
            kind: 'video',
            category: 'final',
            role: 'final',
            name: filename,
            width: stitched.width,
            height: stitched.height,
            durationSec: stitched.durationSec,
            canvasId: canvas.id,
            nodeId: effectiveNode.id,
            source: 'generated',
          },
        );
        updatePatch.outputAssets = [toAssetRef(registered)];
        emitEvent({
          type: 'assets:updated',
          projectId: project.id,
          canvasId: canvas.id,
          payload: { asset: registered },
        });
      }

      controller.signal.throwIfAborted();
      const durationMs = Date.now() - startMs;
      const latestNode = canvas.nodes.find((n) => n.id === nodeId) ?? currentNode;
      const take: NodeTake = {
        id: `take-${randomUUID().slice(0, 6)}`,
        createdAt: new Date().toISOString(),
        modelId: usedModel,
        providerId: usedProviderId,
        prompt: combinedPrompt,
        costUsd,
        durationMs,
        ...(updatePatch.outputText !== undefined
          ? { textContent: updatePatch.outputText }
          : {}),
        ...(updatePatch.outputAssets
          ? { outputAssets: updatePatch.outputAssets }
          : {}),
      };
      const nextTakes = [...(latestNode.data.takeHistory ?? []), take];
      updatePatch.takeHistory = nextTakes;
      updatePatch.activeTakeIndex = nextTakes.length - 1;

      canvas = await this.setNodeStatus(
        project.id,
        canvas.id,
        nodeId,
        'completed',
        {
          ...updatePatch,
          lastCostUsd: costUsd,
          lastDurationMs: durationMs,
          errorMessage: undefined,
          stale: false,
          staleReason: undefined,
          staleSince: undefined,
        },
        jobId,
        revision,
      );

      const nodeLabel = latestNode.data.label || effectiveNode.type;
      const stalePropagated = await this.propagateDownstreamStale(
        project.id,
        canvas,
        nodeId,
        `上游节点「${nodeLabel}」已更新`,
        revision,
      );
      if (stalePropagated.staleIds.length > 0) {
        canvas = stalePropagated.canvas;
        emitEvent({
          type: 'canvas:updated',
          projectId: project.id,
          canvasId: canvas.id,
          payload: { canvas },
        });
      }

      if (costUsd > 0) {
        const updatedProject = await this.store.addProjectCost(project.id, costUsd);
        emitEvent({
          type: 'project:updated',
          projectId: project.id,
          payload: { project: updatedProject },
        });
      }

      if (guarded) await receipt.finish();
      else if (priorPending) await receipt.clearAfterManualRun(priorPending);
      job = this.upsertJob({
        ...job,
        status: 'completed',
        progress: 100,
        message: '生成完成',
        totalCostUsd: costUsd,
        finishedAt: new Date().toISOString(),
      });

      const finalNode = canvas.nodes.find((n) => n.id === nodeId)!;
      return { node: finalNode, canvas, job };
    } catch (error) {
      const isCancelled =
        this.cancelledJobs.has(jobId) || controller.signal.aborted;
      const msg = isCancelled
        ? '已取消'
        : error instanceof Error
          ? error.message
          : String(error);
      if (claimed && (!dispatched || error instanceof MissingProviderCredentialsError)) {
        await receipt.release();
      }
      this.upsertJob({
        ...job,
        status: isCancelled ? 'cancelled' : 'error',
        progress: 100,
        ...(isCancelled ? {} : { error: msg }),
        message: msg,
        finishedAt: new Date().toISOString(),
      });
      if (started && !(error instanceof CanvasRevisionConflictError)) {
        await this.setNodeStatus(
          project.id,
          canvas.id,
          nodeId,
          isCancelled ? 'idle' : 'error',
          {
            errorMessage: isCancelled ? undefined : msg,
            lastDurationMs: Date.now() - startMs,
            stale: false,
            staleReason: undefined,
            staleSince: undefined,
          },
          jobId,
          revision,
        );
      }
      throw error;
    } finally {
      if (this.activeNodeJobs.get(nodeExecKey) === jobId) {
        this.activeNodeJobs.delete(nodeExecKey);
      }
      this.abortControllers.delete(jobId);
      if (options.signal) {
        options.signal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  async selectNodeTake(
    projectId: string,
    canvasId: string | undefined,
    nodeId: string,
    takeIndex: number,
    expectedRevision?: string,
  ): Promise<{ node: CanvasNode; canvas: CanvasDocument }> {
    const canvas = await this.store.getCanvas(projectId, canvasId);
    const node = canvas.nodes.find((n) => n.id === nodeId);
    if (!node) {
      throw new Error(`Node not found: ${nodeId}`);
    }
    const takes = node.data.takeHistory ?? [];
    if (takeIndex < 0 || takeIndex >= takes.length) {
      throw new Error(`Invalid take index: ${takeIndex}`);
    }
    const chosen = takes[takeIndex];
    const updated = await this.store.updateNode(projectId, canvas.id, nodeId, {
      data: {
        activeTakeIndex: takeIndex,
        ...(chosen.outputAssets ? { outputAssets: chosen.outputAssets } : {}),
        ...(chosen.textContent !== undefined ? { outputText: chosen.textContent } : {}),
        ...(chosen.modelId ? { model: chosen.modelId } : {}),
        ...(chosen.costUsd !== undefined ? { lastCostUsd: chosen.costUsd } : {}),
        ...(chosen.durationMs !== undefined ? { lastDurationMs: chosen.durationMs } : {}),
      },
    }, { expectedRevision: expectedRevision ?? canvas.revision });
    const nodeLabel = updated.node.data.label || updated.node.type;
    const stalePropagated = await this.propagateDownstreamStale(
      projectId,
      updated.canvas,
      nodeId,
      `上游节点「${nodeLabel}」已切换至版本 v${takeIndex + 1}`,
      new ExecutionRevision(updated.canvas.revision),
    );
    const nextCanvas = stalePropagated.canvas;
    const nextNode = nextCanvas.nodes.find((n) => n.id === nodeId) ?? updated.node;
    emitEvent({
      type: 'node:updated',
      projectId,
      canvasId: nextCanvas.id,
      nodeId,
      payload: { node: nextNode },
    });
    emitEvent({
      type: 'canvas:updated',
      projectId,
      canvasId: nextCanvas.id,
      payload: { canvas: nextCanvas },
    });
    return { node: nextNode, canvas: nextCanvas };
  }

  private async autoWireDirectorShots(
    projectId: string,
    canvasId: string,
    directorNode: CanvasNode,
    shots: ScriptShot[],
    revision: ExecutionRevision,
  ): Promise<CanvasDocument> {
    const canvas = await this.store.getCanvas(projectId, canvasId);
    const baseX = directorNode.position.x + 360;
    const baseY = directorNode.position.y;
    const newNodes: CanvasNode[] = [];
    const newEdges: CanvasEdge[] = [];

    const editorId = `editor-${directorNode.id.slice(-6)}-${randomUUID().slice(0, 4)}`;
    const videoNodeIds: string[] = [];
    const audioNodeIds: string[] = [];

    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i];
      const y = baseY + i * 280;
      const imgId = `shot-img-${i + 1}-${randomUUID().slice(0, 4)}`;
      const vidId = `shot-vid-${i + 1}-${randomUUID().slice(0, 4)}`;

      shot.imageNodeId = imgId;
      shot.videoNodeId = vidId;

      newNodes.push({
        id: imgId,
        type: 'image',
        position: { x: baseX, y },
        data: {
          label: `分镜 ${shot.index} 画面 · ${shot.title}`,
          nodeType: 'image',
          status: 'idle',
          prompt: shot.visualPrompt,
          model: DEFAULT_MODEL_BY_MODALITY.image,
          aspectRatio: directorNode.data.aspectRatio ?? '9:16',
        },
      });

      newEdges.push({
        id: `edge-${directorNode.id}-${imgId}`,
        source: directorNode.id,
        target: imgId,
      });

      newNodes.push({
        id: vidId,
        type: 'video',
        position: { x: baseX + 340, y },
        data: {
          label: `分镜 ${shot.index} 视频`,
          nodeType: 'video',
          status: 'idle',
          prompt: shot.motionPrompt || shot.visualPrompt,
          model: DEFAULT_MODEL_BY_MODALITY.video,
          durationSec: shot.durationSec || 5,
          aspectRatio: directorNode.data.aspectRatio ?? '9:16',
        },
      });

      newEdges.push({
        id: `edge-${imgId}-${vidId}`,
        source: imgId,
        target: vidId,
      });

      videoNodeIds.push(vidId);

      if (shot.dialogue && shot.dialogue.trim()) {
        const audId = `shot-aud-${i + 1}-${randomUUID().slice(0, 4)}`;
        shot.audioNodeId = audId;
        newNodes.push({
          id: audId,
          type: 'audio',
          position: { x: baseX + 340, y: y + 140 },
          data: {
            label: `分镜 ${shot.index} 配音`,
            nodeType: 'audio',
            status: 'idle',
            dialogueText: shot.dialogue,
            prompt: shot.dialogue,
            model: DEFAULT_MODEL_BY_MODALITY.audio,
            mode: 'text-to-speech',
          },
        });
        newEdges.push({
          id: `edge-${directorNode.id}-${audId}`,
          source: directorNode.id,
          target: audId,
        });
        audioNodeIds.push(audId);
      }
    }

    newNodes.push({
      id: editorId,
      type: 'editor',
      position: {
        x: baseX + 720,
        y: baseY + Math.max(0, ((shots.length - 1) * 280) / 2),
      },
      data: {
        label: '成片剪辑合成',
        nodeType: 'editor',
        status: 'idle',
        aspectRatio: directorNode.data.aspectRatio ?? '9:16',
        resolution: '1080p',
      },
    });

    for (const vidId of videoNodeIds) {
      newEdges.push({
        id: `edge-${vidId}-${editorId}`,
        source: vidId,
        target: editorId,
      });
    }
    for (const audId of audioNodeIds) {
      newEdges.push({
        id: `edge-${audId}-${editorId}`,
        source: audId,
        target: editorId,
      });
    }

    const result = await revision.write(async expectedRevision => ({
      canvas: await this.store.updateCanvas(projectId, canvasId, {
        nodes: [...canvas.nodes, ...newNodes],
        edges: [...canvas.edges, ...newEdges],
      }, { expectedRevision }),
    }));
    return result.canvas;
  }

  private computeTopologicalLevels(
    canvas: CanvasDocument,
    targetIds?: Set<string>,
  ): CanvasNode[][] {
    const nodes = targetIds
      ? canvas.nodes.filter((n) => targetIds.has(n.id))
      : canvas.nodes;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const inDegree = new Map<string, number>();
    const outgoing = new Map<string, string[]>();

    for (const n of nodes) {
      inDegree.set(n.id, 0);
      outgoing.set(n.id, []);
    }

    for (const edge of canvas.edges) {
      if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) continue;
      outgoing.get(edge.source)!.push(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }

    const levels: CanvasNode[][] = [];
    let queue = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0);
    let visited = 0;

    while (queue.length > 0) {
      levels.push(queue);
      visited += queue.length;
      const nextQueue: CanvasNode[] = [];
      for (const n of queue) {
        for (const targetId of outgoing.get(n.id) ?? []) {
          const deg = (inDegree.get(targetId) ?? 1) - 1;
          inDegree.set(targetId, deg);
          if (deg === 0) {
            const target = nodeMap.get(targetId);
            if (target) nextQueue.push(target);
          }
        }
      }
      queue = nextQueue;
    }

    if (visited < nodes.length) {
      throw new Error('Workflow graph contains a cycle; please remove circular edges');
    }
    return levels;
  }

  async runWorkflow(
    projectId: string,
    canvasId?: string,
    options: RunWorkflowOptions = {},
  ): Promise<{ canvas: CanvasDocument; job: WorkflowJob }> {
    const project = await this.store.getProject(projectId);
    const initialCanvas = await this.store.getCanvas(projectId, canvasId);
    const scope = parseWorkflowScope(options);
    const targetIds = 'nodeIds' in scope ? new Set(scope.nodeIds) : undefined;
    const guarded = isGuarded(options);
    if (options.expectedRevision !== undefined && options.expectedRevision !== initialCanvas.revision) {
      throw new CanvasRevisionConflictError(options.expectedRevision, initialCanvas.revision ?? '');
    }
    const revision = new ExecutionRevision(options.expectedRevision ?? (guarded ? initialCanvas.revision : undefined));
    const known = new Set(initialCanvas.nodes.map(n => n.id));
    for (const id of targetIds ?? known) {
      if (!known.has(id)) throw new NodeValidationError(`Node not found: ${id}`);
      if (options.authorizedNodeIds && !options.authorizedNodeIds.includes(id)) {
        throw new NodeValidationError(`Node is outside the authorized scope: ${id}`);
      }
      if (guarded) {
        const key = options.idempotencyKey?.trim();
        await new ExecutionReceipt(project.rootDir, initialCanvas.id, id, key ? `${key}:${id}` : undefined).check();
      }
    }
    const levels = this.computeTopologicalLevels(initialCanvas, targetIds);
    const totalNodes = levels.reduce((acc, lvl) => acc + lvl.length, 0);

    const jobId = `wf-${randomUUID().slice(0, 8)}`;
    const workflowIdempotencyKey = options.idempotencyKey?.trim() || jobId;
    const startedAt = new Date().toISOString();
    const wfController = new AbortController();
    this.abortControllers.set(jobId, wfController);

    let job = this.upsertJob({
      id: jobId,
      projectId: project.id,
      canvasId: initialCanvas.id,
      kind: 'workflow',
      status: 'running',
      progress: 0,
      message: `开始运行工作流（共 ${totalNodes} 个节点）`,
      startedAt,
    });

    if (totalNodes === 0) {
      this.abortControllers.delete(jobId);
      job = this.upsertJob({
        ...job,
        status: 'completed',
        progress: 100,
        message: '画布中没有可运行的节点',
        finishedAt: new Date().toISOString(),
      });
      return { canvas: initialCanvas, job };
    }

    const requestedConcurrency = options.concurrency ?? 3;
    const concurrency = Number.isInteger(requestedConcurrency) ? Math.max(1, Math.min(4, requestedConcurrency)) : 3;
    let completedCount = 0;
    let totalCostUsd = 0;

    try {
      for (const level of levels) {
        if (this.cancelledJobs.has(jobId) || wfController.signal.aborted) {
          throw new Error('工作流已取消');
        }

        for (let i = 0; i < level.length; i += concurrency) {
          const batch = level.slice(i, i + concurrency);
          const results = await Promise.allSettled(
            batch.map((node) =>
              this.runNode(project.id, initialCanvas.id, node.id, {
                guarded,
                authorizedNodeIds: options.authorizedNodeIds,
                requiredProviderId: options.requiredProviderId,
                requiredProviderIds: options.requiredProviderIds,
                autoCreateWorkflow: false,
                idempotencyKey: `${workflowIdempotencyKey}:${node.id}`,
                signal: wfController.signal,
              }, revision),
            ),
          );

          for (const res of results) {
            completedCount += 1;
            if (res.status === 'fulfilled') {
              totalCostUsd += res.value.node.data.lastCostUsd ?? 0;
            } else if (guarded || res.reason instanceof CanvasRevisionConflictError || (options.stopOnError ?? true)) {
              throw res.reason;
            }
          }

          job = this.upsertJob({
            ...job,
            progress: Math.round((completedCount / totalNodes) * 100),
            message: `已完成 ${completedCount}/${totalNodes} 个节点`,
            totalCostUsd: Number(totalCostUsd.toFixed(5)),
          });
        }
      }

      const finalCanvas = await this.store.getCanvas(project.id, initialCanvas.id);
      await revision.check(async () => finalCanvas);
      job = this.upsertJob({
        ...job,
        status: 'completed',
        progress: 100,
        message: `工作流执行完成 (${totalNodes}/${totalNodes})`,
        totalCostUsd: Number(totalCostUsd.toFixed(5)),
        finishedAt: new Date().toISOString(),
      });
      return { canvas: finalCanvas, job };
    } catch (error) {
      const isCancelled =
        this.cancelledJobs.has(jobId) || wfController.signal.aborted;
      const msg = isCancelled
        ? '工作流已取消'
        : error instanceof Error
          ? error.message
          : String(error);
      this.upsertJob({
        ...job,
        status: isCancelled ? 'cancelled' : 'error',
        progress: Math.round((completedCount / totalNodes) * 100),
        ...(isCancelled ? {} : { error: msg }),
        message: msg,
        finishedAt: new Date().toISOString(),
      });
      throw error;
    } finally {
      this.abortControllers.delete(jobId);
    }
  }
}
