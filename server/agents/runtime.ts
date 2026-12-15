import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AgentApproval,
  AgentChoiceCardResponse,
  AgentFileOperation,
  AgentFollowUpMode,
  AgentMessagePhase,
  AgentPermissionMode,
  AgentPlanEntry,
  AgentToolEvent,
  AgentTurnActivity,
  AgentTurnFeedback,
  AgentUsage,
} from '../../shared/agent-types.ts';
import {
  buildUnifiedDiffPreview,
  classifyAgentErrorCode,
  classifyAgentTool,
  extractChoiceCardFromText,
  hasStreamingChoiceCardFence,
  normalizeOpenTvToolName,
  stripStreamingChoiceCardFence,
  summarizeAgentSession,
} from '../../shared/agent-utils.ts';
import { DEFAULT_MODEL_BY_MODALITY, resolveModelAlias } from '../../shared/model-presets.ts';
import type {
  AgentExecutionMode,
  AgentMessage,
  AgentQueuedMessage,
  AgentSession,
  AgentTaskSummary,
  AgentToolCall,
  AspectRatio,
  AssetRef,
  CanvasNode,
  MentionItem,
  NodeType,
  StoryEntity,
} from '../../shared/types.ts';
import { emitEvent } from '../events.ts';
import { ffmpegMedia } from '../media/ffmpeg.ts';
import { ProjectStore, sanitizeId, writeJsonAtomic } from '../projects/store.ts';
import type { ChatMessage, ChatToolDefinition } from '../providers/atlascloud.ts';
import { getProviderService, ProviderService } from '../providers/store.ts';
import { WorkflowExecutor } from '../workflows/executor.ts';
import {
  AcpBootstrapError,
  runAcpAdapter,
  runAgyStreamJsonAdapter,
  runClaudeStreamAdapter,
  runCliFallbackAdapter,
  runCodexTurnAdapter,
  runPiRpcAdapter,
  type AcpMcpServerEntry,
  type AdapterLiveHandle,
  type ProviderAdapterCallbacks,
} from './adapters.ts';
import {
  discoverLocalAgents,
  getBuiltinAgentDef,
  resolveAgentIdAlias,
  resolveDiscoveredAgentBinary,
} from './discovery.ts';

export const NATIVE_AGENT_ID = 'opentv-native';

const DEFAULT_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface AgentRuntimeDeps {
  projectStore: ProjectStore;
  providers?: ProviderService;
  executor?: WorkflowExecutor;
  mcpUrl?: string;
  repoRoot?: string;
}

export interface CreateSessionInput {
  id?: string;
  title?: string;
  agentId?: string;
  modelId?: string;
  reasoning?: string;
  mode?: AgentExecutionMode;
  permissionMode?: AgentPermissionMode;
  canvasId?: string;
}

export interface SendAgentMessageInput {
  content: string;
  canvasId?: string;
  agentId?: string;
  modelId?: string;
  reasoning?: string;
  mode?: AgentExecutionMode;
  permissionMode?: AgentPermissionMode;
  followUpMode?: AgentFollowUpMode;
  mentions?: MentionItem[];
  attachments?: AssetRef[];
  selectedNodeIds?: string[];
  choiceCardResponse?: AgentChoiceCardResponse;
  requestId?: string;
  mcpUrl?: string;
  signal?: AbortSignal;
}

export interface UpdateAgentSessionPatch {
  title?: string;
  pinned?: boolean;
  agentId?: string;
  modelId?: string;
  reasoning?: string;
  mode?: AgentExecutionMode;
  permissionMode?: AgentPermissionMode;
}

interface ResolvedMentions {
  contextLines: string[];
  textModelOverride?: string;
  preferredMediaModels: string[];
}

interface ActiveRunEntry {
  sessionId: string;
  projectId: string;
  abortController: AbortController;
  liveHandle?: AdapterLiveHandle;
  pendingApprovals: Map<string, (approved: boolean) => void>;
  promise: Promise<{ session: AgentSession; assistantMessage?: AgentMessage }>;
  stopped: boolean;
}

const NATIVE_AGENT_TOOLS: ChatToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_project_snapshot',
      description:
        'Read the current OpenTV project metadata, story entities (characters/scenes/props), active canvas nodes, edges, and workspace files.',
      parameters: {
        type: 'object',
        properties: {
          canvasId: { type: 'string', description: 'Optional canvas ID, defaults to active canvas' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_plan',
      description: 'Update the structured multi-step execution plan shown live in the timeline.',
      parameters: {
        type: 'object',
        properties: {
          entries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                content: { type: 'string' },
                status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
              },
              required: ['content', 'status'],
            },
          },
        },
        required: ['entries'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_canvas_node',
      description: 'Create a node on the project canvas (script/text, image, video, audio, or editor).',
      parameters: {
        type: 'object',
        properties: {
          canvasId: { type: 'string' },
          type: { type: 'string', enum: ['text', 'script', 'image', 'video', 'audio', 'editor', 'director'] },
          title: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          prompt: { type: 'string' },
          dialogueText: { type: 'string' },
          model: { type: 'string' },
          aspectRatio: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:3', '3:4'] },
          durationSec: { type: 'number' },
          resolution: { type: 'string', enum: ['480p', '720p', '1080p', '2k', '4k'] },
        },
        required: ['type', 'title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_canvas_node',
      description: 'Update an existing node prompt, title, model, parameters, or dialogue.',
      parameters: {
        type: 'object',
        properties: {
          canvasId: { type: 'string' },
          nodeId: { type: 'string' },
          title: { type: 'string' },
          prompt: { type: 'string' },
          dialogueText: { type: 'string' },
          model: { type: 'string' },
          aspectRatio: { type: 'string' },
          durationSec: { type: 'number' },
          resolution: { type: 'string' },
        },
        required: ['nodeId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connect_nodes',
      description: 'Connect an upstream source node to a downstream target node (prompt / image / video / audio flow).',
      parameters: {
        type: 'object',
        properties: {
          canvasId: { type: 'string' },
          sourceNodeId: { type: 'string' },
          targetNodeId: { type: 'string' },
          label: { type: 'string' },
        },
        required: ['sourceNodeId', 'targetNodeId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_story_entity',
      description: 'Save a reusable character, scene, or prop bible entity for consistent multi-shot creation.',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['character', 'scene', 'prop'] },
          name: { type: 'string' },
          description: { type: 'string' },
          visualPrompt: { type: 'string' },
          voiceId: { type: 'string' },
        },
        required: ['kind', 'name', 'description'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_node',
      description: 'Execute a single generation node (script/text, image, video, audio, or editor stitch) immediately.',
      parameters: {
        type: 'object',
        properties: {
          canvasId: { type: 'string' },
          nodeId: { type: 'string' },
        },
        required: ['nodeId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_workflow',
      description: 'Execute the full topological workflow DAG of nodes on the canvas.',
      parameters: {
        type: 'object',
        properties: {
          canvasId: { type: 'string' },
          nodeIds: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'stitch_video_clips',
      description: 'Concatenate multiple generated video clips and optional voiceover/BGM audio using FFmpeg into a final MP4.',
      parameters: {
        type: 'object',
        properties: {
          clipUrlsOrPaths: { type: 'array', items: { type: 'string' } },
          audioUrlOrPath: { type: 'string' },
          outputTitle: { type: 'string' },
        },
        required: ['clipUrlsOrPaths'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_canvas_file',
      description: 'Read any project workspace file (e.g. project.json, canvases/canvas-1.canvas.json, assets/scripts/...).',
      parameters: {
        type: 'object',
        properties: {
          relativePath: { type: 'string' },
        },
        required: ['relativePath'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_canvas_file',
      description: 'Create or update a text/Markdown/JSON file inside the project workspace.',
      parameters: {
        type: 'object',
        properties: {
          relativePath: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['relativePath', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_project_files',
      description: 'List files inside the OpenTV project folder.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

function summarizeConversationDigest(messages: AgentMessage[], maxItems = 12): string {
  const relevant = messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
    .slice(-maxItems);
  return relevant
    .map((m) => {
      const label = m.role === 'user' ? 'User' : `Assistant (${m.agentId || 'agent'})`;
      const trimmed = m.content.trim().slice(0, 600);
      return `- **${label}**: ${trimmed}`;
    })
    .join('\n');
}

function summarizeChangedFilesForMessage(session: AgentSession, msg: AgentMessage): AgentFileOperation[] | undefined {
  const byTurn = session.turnChangedFiles?.[msg.id];
  if (byTurn?.length) return byTurn;
  return undefined;
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export class AgentRuntime {
  private readonly projectStore: ProjectStore;
  private readonly providers: ProviderService;
  private readonly executor?: WorkflowExecutor;
  private readonly defaultMcpUrl?: string;
  private readonly repoRoot: string;
  private readonly activeRuns = new Map<string, ActiveRunEntry>();
  private readonly sessionListeners = new Map<string, Set<(session: AgentSession) => void>>();
  private readonly lastEmitAt = new Map<string, number>();

  constructor(deps: AgentRuntimeDeps) {
    this.projectStore = deps.projectStore;
    this.providers = deps.providers ?? getProviderService();
    this.executor = deps.executor;
    this.defaultMcpUrl = deps.mcpUrl;
    this.repoRoot = deps.repoRoot ?? DEFAULT_REPO_ROOT;
  }

  private async resolveProjectDir(projectId: string): Promise<string> {
    return this.projectStore.resolveProjectRoot(projectId);
  }

  private async sessionsDir(projectId: string): Promise<string> {
    const rootDir = await this.resolveProjectDir(projectId);
    return path.join(rootDir, 'agent', 'sessions');
  }

  private async sessionFile(projectId: string, sessionId: string): Promise<string> {
    const dir = await this.sessionsDir(projectId);
    return path.join(dir, `${sanitizeId(sessionId)}.json`);
  }

  subscribeSession(sessionId: string, listener: (session: AgentSession) => void): () => void {
    let set = this.sessionListeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.sessionListeners.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set?.size === 0) this.sessionListeners.delete(sessionId);
    };
  }

  private emitSessionSnapshot(session: AgentSession, immediate = true): void {
    const now = Date.now();
    const prev = this.lastEmitAt.get(session.id) ?? 0;
    if (!immediate && now - prev < 80) {
      return;
    }
    this.lastEmitAt.set(session.id, now);
    emitEvent({
      type: 'agent:session',
      projectId: session.projectId,
      canvasId: session.canvasId,
      payload: { session },
    });
    const listeners = this.sessionListeners.get(session.id);
    if (listeners) {
      for (const listener of listeners) {
        try {
          listener(session);
        } catch {
          // ignore listener errors
        }
      }
    }
  }

  private async normalizeSession(session: AgentSession): Promise<AgentSession> {
    let dirty = false;
    const resolvedAgent = resolveAgentIdAlias(session.agentId || NATIVE_AGENT_ID);
    if (resolvedAgent !== session.agentId) {
      session.agentId = resolvedAgent;
      dirty = true;
    }
    if (!session.state) {
      session.state = 'idle';
      dirty = true;
    }
    if (!session.permissionMode) {
      session.permissionMode = 'auto';
      dirty = true;
    }

    // Recover orphaned `running` / `waiting` sessions across server restarts
    if ((session.state === 'running' || session.state === 'waiting') && !this.activeRuns.has(session.id)) {
      session.state = 'cancelled';
      session.turnActivity = undefined;
      session.approvals = undefined;
      session.messages = session.messages.map((m) => {
        if (m.status === 'streaming' || m.streaming) {
          return { ...m, status: 'completed', streaming: false };
        }
        if (m.toolEvent && m.toolEvent.status === 'running') {
          return {
            ...m,
            toolEvent: { ...m.toolEvent, status: 'failed', finishedAt: Date.now() },
          };
        }
        return m;
      });
      session.error = '服务重启或连接断开，上次执行已安全中断，可继续发送消息。';
      session.errorCode = 'PROCESS_EXITED';
      session.updatedAt = new Date().toISOString();
      dirty = true;
    }

    if (dirty) {
      await this.saveSession(session);
    }
    return session;
  }

  async listSessions(projectId: string): Promise<AgentSession[]> {
    let dir: string;
    try {
      dir = await this.sessionsDir(projectId);
    } catch {
      return [];
    }
    try {
      const files = await readdir(dir);
      const list: AgentSession[] = [];
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        try {
          const raw = await readFile(path.join(dir, file), 'utf8');
          const parsed = JSON.parse(raw) as AgentSession;
          list.push(await this.normalizeSession(parsed));
        } catch {
          // ignore malformed session file
        }
      }
      return list.sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
    } catch {
      return [];
    }
  }

  async listAllTaskSummaries(): Promise<AgentTaskSummary[]> {
    const projects = await this.projectStore.listProjects();
    const tasks: AgentTaskSummary[] = [];
    for (const proj of projects) {
      const sessions = await this.listSessions(proj.id);
      for (const s of sessions) {
        tasks.push(summarizeAgentSession(s, proj.name));
      }
    }
    return tasks.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }

  async getSession(projectId: string, sessionId: string): Promise<AgentSession | null> {
    try {
      const file = await this.sessionFile(projectId, sessionId);
      const raw = await readFile(file, 'utf8');
      return await this.normalizeSession(JSON.parse(raw) as AgentSession);
    } catch {
      return null;
    }
  }

  async saveSession(session: AgentSession): Promise<AgentSession> {
    const dir = await this.sessionsDir(session.projectId);
    await mkdir(dir, { recursive: true });
    const file = await this.sessionFile(session.projectId, session.id);
    await writeJsonAtomic(file, session);
    return session;
  }

  async createSession(projectId: string, input: CreateSessionInput = {}): Promise<AgentSession> {
    const now = new Date().toISOString();
    const agentId = resolveAgentIdAlias(input.agentId || NATIVE_AGENT_ID);
    const id = input.id ? sanitizeId(input.id) : `sess-${randomUUID().slice(0, 8)}`;
    const session: AgentSession = {
      id,
      projectId,
      canvasId: input.canvasId,
      title: input.title || '新导演对话',
      agentId,
      modelId: input.modelId || DEFAULT_MODEL_BY_MODALITY.text,
      reasoning: input.reasoning,
      mode: input.mode || 'auto',
      permissionMode: input.permissionMode || 'auto',
      state: 'idle',
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    return this.saveSession(session);
  }

  async updateSession(
    projectId: string,
    sessionId: string,
    patch: UpdateAgentSessionPatch,
  ): Promise<AgentSession | null> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;

    if (typeof patch.title === 'string' && patch.title.trim()) {
      session.title = patch.title.trim().slice(0, 120);
      session.titleCustomized = true;
    }
    if (typeof patch.pinned === 'boolean') {
      session.pinned = patch.pinned;
    }
    if (typeof patch.mode === 'string') {
      session.mode = patch.mode;
    }
    if (typeof patch.permissionMode === 'string') {
      session.permissionMode = patch.permissionMode;
    }
    if (typeof patch.reasoning === 'string') {
      session.reasoning = patch.reasoning || undefined;
    }
    if (typeof patch.modelId === 'string' && patch.modelId.trim()) {
      session.modelId = patch.modelId.trim();
    }
    if (typeof patch.agentId === 'string' && patch.agentId.trim()) {
      const nextAgent = resolveAgentIdAlias(patch.agentId.trim());
      if (nextAgent !== session.agentId) {
        if (session.messages.length > 0) {
          const digest = summarizeConversationDigest(session.messages);
          session.engineSwitchHistory = digest
            ? `此前由 ${session.agentId} 执行的对话摘要：\n${digest}`
            : session.engineSwitchHistory;
          session.threadId = undefined;
        }
        session.agentId = nextAgent;
      }
    }

    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  async deleteSession(projectId: string, sessionId: string): Promise<boolean> {
    const active = this.activeRuns.get(sessionId);
    if (active) {
      active.stopped = true;
      active.abortController.abort();
      for (const resolve of active.pendingApprovals.values()) resolve(false);
      this.activeRuns.delete(sessionId);
    }
    try {
      const file = await this.sessionFile(projectId, sessionId);
      await rm(file, { force: true });
      emitEvent({
        type: 'agent:session',
        projectId,
        payload: { sessionId, deleted: true },
      });
      return true;
    } catch {
      return false;
    }
  }

  async resolveMentions(
    projectId: string,
    canvasId: string | undefined,
    content: string,
    mentions: MentionItem[] = [],
    selectedNodeIds: string[] = [],
  ): Promise<ResolvedMentions> {
    const project = await this.projectStore.getProject(projectId).catch(() => null);
    const targetCanvasId = canvasId || project?.activeCanvasId;
    const canvas = targetCanvasId ? await this.projectStore.getCanvas(projectId, targetCanvasId).catch(() => null) : null;
    const allModels = await this.providers.listModels({}).catch(() => []);

    const contextLines: string[] = [];
    const preferredMediaModels: string[] = [];
    let textModelOverride: string | undefined;

    const seenNodeIds = new Set<string>();
    const seenModels = new Set<string>();
    const seenEntities = new Set<string>();

    const recordModelMention = (modelRef: string, label?: string, modalityHint?: string) => {
      const clean = modelRef.trim();
      if (!clean || seenModels.has(clean)) return;
      seenModels.add(clean);
      const resolved = resolveModelAlias(clean);
      const found =
        allModels.find((m) => m.id === resolved || m.id === clean) ??
        allModels.find((m) => m.aliases?.some((a) => a.toLowerCase() === clean.toLowerCase()));
      const mod = modalityHint || found?.modality || 'unknown';
      const targetId = found?.id ?? resolved;
      if (mod === 'text') {
        textModelOverride = targetId;
      } else {
        preferredMediaModels.push(targetId);
      }
      contextLines.push(`- 提及模型 @model:${label || clean} (${targetId}, modality=${mod})`);
    };

    const recordEntityMention = (entityRef: string, label?: string) => {
      const entity = project?.entities?.find((e) => e.id === entityRef || e.name === entityRef || e.name === label);
      if (entity) {
        if (seenEntities.has(entity.id)) return;
        seenEntities.add(entity.id);
        const visual = entity.visualPrompt ? `，视觉描述=${entity.visualPrompt}` : '';
        const refImg = entity.refAssetPath ? `，参考图=${entity.refAssetPath}` : '';
        const voice = entity.voiceId ? `，音色=${entity.voiceId}` : '';
        contextLines.push(
          `- 提及角色/场景资产 @entity:${entity.id} [${entity.kind}] "${entity.name}": ${entity.description}${visual}${voice}${refImg}`,
        );
      } else if (!seenEntities.has(entityRef)) {
        seenEntities.add(entityRef);
        contextLines.push(`- 提及资产 @entity:${entityRef} "${label || entityRef}"`);
      }
    };

    for (const m of mentions) {
      if (m.kind === 'model') {
        recordModelMention(m.value || m.id, m.label, m.modality);
      } else if (m.kind === 'node') {
        const node = canvas?.nodes.find((n) => n.id === m.id);
        if (node) {
          seenNodeIds.add(node.id);
          contextLines.push(
            `- 提及节点 @node:${node.id} "${node.data.label}" (type=${node.type}, model=${node.data.model || 'auto'}, status=${node.data.status}, prompt=${(node.data.prompt || node.data.dialogueText || '').slice(0, 200)})`,
          );
        } else {
          contextLines.push(`- 提及节点 @node:${m.id} (${m.label})`);
        }
      } else if (m.kind === 'entity') {
        recordEntityMention(m.id || m.value, m.label);
      } else if (m.kind === 'asset') {
        contextLines.push(`- 提及媒体素材 @asset:${m.label} (${m.value})`);
      } else if (m.kind === 'file') {
        contextLines.push(`- 提及项目文件 @file:${m.relativePath || m.value}`);
      }
    }

    // Parse inline `@model:<id>`, `@node:<id>`, `@entity:<id>` tokens from raw content
    for (const match of content.matchAll(/@model:([^\s,;]+)/gi)) {
      recordModelMention(match[1]);
    }
    for (const match of content.matchAll(/@node:([^\s,;]+)/gi)) {
      const nodeId = match[1];
      if (!seenNodeIds.has(nodeId)) {
        const node = canvas?.nodes.find((n) => n.id === nodeId);
        if (node) {
          seenNodeIds.add(node.id);
          contextLines.push(
            `- 提及节点 @node:${node.id} "${node.data.label}" (type=${node.type}, model=${node.data.model || 'auto'}, status=${node.data.status})`,
          );
        }
      }
    }
    for (const match of content.matchAll(/@entity:([^\s,;]+)/gi)) {
      recordEntityMention(match[1]);
    }

    for (const nodeId of selectedNodeIds) {
      if (seenNodeIds.has(nodeId)) continue;
      const node = canvas?.nodes.find((n) => n.id === nodeId);
      if (node) {
        contextLines.push(
          `- 当前画布选中节点 #${node.id} "${node.data.label}" (type=${node.type}, model=${node.data.model || 'auto'}, status=${node.data.status})`,
        );
      }
    }

    return { contextLines, textModelOverride, preferredMediaModels };
  }

  private async buildCanvasSystemPrompt(
    projectId: string,
    canvasId?: string,
    mode: AgentExecutionMode = 'auto',
    extraGuidance?: string,
  ): Promise<{ systemPrompt: string; projectDir: string }> {
    const project = await this.projectStore.getProject(projectId);
    const projectDir = project.rootDir;
    const targetCanvasId = canvasId || project.activeCanvasId || 'canvas-1';
    const canvas = await this.projectStore.getCanvas(projectId, targetCanvasId).catch(() => null);
    const allModels = await this.providers.listModels({}).catch(() => []);
    const modelLines = allModels
      .slice(0, 35)
      .map((m) => `  - ${m.id} (${m.modality}): ${m.displayName} [${m.priceLabel || m.costTier}]`)
      .join('\n');

    const entitiesSummary = (project.entities ?? [])
      .slice(0, 20)
      .map((e) => `  - @entity:${e.id} [${e.kind}] ${e.name}: ${e.description.slice(0, 120)}`)
      .join('\n');

    const modeHint =
      mode === 'plan'
        ? '当前为【方案规划模式】：请优先调用 `update_plan` 制定清晰的分步骤制作计划并先用文字/选择卡确认方案，暂不自动批量生成高费用视频。'
        : mode === 'canvas-only'
          ? '当前为【仅搭建画布模式】：创建并连接节点、写入提示词和人物设定即可，不要触发耗费积分的云端视频/图片生成执行。'
          : '当前为【全自动执行模式】：你可以分析剧本、创建或修改节点、建立连接，并调用 `run_node` / `run_workflow` / `stitch_video_clips` 端到端产出成片。';

    const choiceHint = `如果需要向用户确认制作方向（画风/比例/模型/分镜数量/配音方案），可以在回复末尾输出一个交互式选择卡：
\`\`\`opentv-choice-card
{
  "title": "简短决策标题",
  "subtitle": "可选补充说明",
  "defaultActionLabel": "按推荐默认开始",
  "confirmActionLabel": "确认选择",
  "groups": [
    {
      "id": "style",
      "label": "画面风格偏好",
      "selectionMode": "single",
      "defaultOptionIds": ["cyber"],
      "options": [
        { "id": "cyber", "label": "赛博古风霓虹", "description": "高对比霓虹夜景，适合大唐朋克质感" },
        { "id": "ink", "label": "水墨国风写意", "description": "青绿山水笔触与飘逸镜头" }
      ]
    }
  ]
}
\`\`\``;

    const systemPrompt = `你是 OpenTV Super Agent（AI 短片、漫剧与创意视频导演系统）。
当前工作区路径: ${projectDir}
当前项目: ${project.name || projectId} (ID: ${projectId})
当前画布: ${canvas?.name || targetCanvasId} (ID: ${targetCanvasId}, 已有节点=${canvas?.nodes.length || 0}, 连线=${canvas?.edges.length || 0})

${modeHint}

现有节点概览:
${(canvas?.nodes || []).map((n) => `  - [${n.id}] (${n.type}) "${n.data.label}" model=${n.data.model || 'default'} status=${n.data.status}`).join('\n') || '  (画布目前为空)'}

${entitiesSummary ? `项目角色/场景设定库 (Story Entities):\n${entitiesSummary}\n` : ''}
可用精选模型目录:
${modelLines}

可用 MCP / 原生工作流建议:
- 修改画布或读取项目信息优先调用对应的 OpenTV 工具（\`get_project_snapshot\` / \`create_canvas_node\` / \`update_canvas_node\` / \`connect_nodes\` / \`create_story_entity\` / \`run_node\` / \`run_workflow\` / \`stitch_video_clips\` / \`update_plan\`）。
- 若使用代码或剧本文件存储，可用 \`write_canvas_file\` 写入 \`assets/scripts/...\` 并在回答中使用 Markdown 链接引用，UI 会显示文件变更与 Diff。
${choiceHint}
${extraGuidance ? `\n${extraGuidance}` : ''}
请在完成步骤后简明汇报实际产物、节点 ID、媒体路径与下一步建议。`;

    return { systemPrompt, projectDir };
  }

  private async requestApproval(
    sessionId: string,
    projectId: string,
    kind: AgentApproval['kind'],
    title: string,
    detail: string,
  ): Promise<boolean> {
    const active = this.activeRuns.get(sessionId);
    if (!active || active.stopped) return false;

    const approvalId = `apr-${randomUUID().slice(0, 8)}`;
    const session = await this.getSession(projectId, sessionId);
    if (!session) return false;

    const now = Date.now();
    const approval: AgentApproval = {
      id: approvalId,
      kind,
      title,
      detail,
      summary: detail.slice(0, 120),
    };
    session.state = 'waiting';
    session.approvals = [...(session.approvals ?? []), approval];
    session.turnActivity = {
      ...(session.turnActivity ?? { startedAt: now, updatedAt: now, phase: 'waiting_approval' }),
      phase: 'waiting_approval',
      updatedAt: now,
      label: title,
    };
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);

    return new Promise<boolean>((resolve) => {
      active.pendingApprovals.set(approvalId, resolve);
    });
  }

  async approveAction(
    projectId: string,
    sessionId: string,
    approvalId: string,
    decision: 'approve' | 'deny',
  ): Promise<AgentSession | null> {
    const approved = decision === 'approve';
    const active = this.activeRuns.get(sessionId);
    const resolver = active?.pendingApprovals.get(approvalId);
    if (resolver) {
      active?.pendingApprovals.delete(approvalId);
      resolver(approved);
    }

    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;
    session.approvals = (session.approvals ?? []).filter((a) => a.id !== approvalId);
    if (session.state === 'waiting') {
      session.state = active ? 'running' : 'idle';
      if (active) {
        const now = Date.now();
        session.turnActivity = {
          ...(session.turnActivity ?? { startedAt: now, updatedAt: now, phase: 'thinking' }),
          phase: 'thinking',
          updatedAt: now,
          label: approved ? '已确认，继续执行' : '已拒绝此操作',
        };
      }
    }
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  private async executeNativeTool(
    session: AgentSession,
    name: string,
    args: Record<string, unknown>,
    projectDir: string,
  ): Promise<{
    result: unknown;
    fileOps?: AgentFileOperation[];
    nodeId?: string;
    plan?: AgentPlanEntry[];
  }> {
    const projectId = session.projectId;
    const project = await this.projectStore.getProject(projectId);
    const defaultCanvasId = String(args.canvasId || session.canvasId || project.activeCanvasId || 'canvas-1');

    switch (name) {
      case 'get_project_snapshot': {
        const canvas = await this.projectStore.getCanvas(projectId, defaultCanvasId);
        return {
          result: {
            project,
            canvas,
            projectDir,
            entities: project.entities ?? [],
          },
        };
      }
      case 'update_plan': {
        const rawEntries = Array.isArray(args.entries) ? args.entries : [];
        const entries: AgentPlanEntry[] = rawEntries
          .filter((e: any) => e && typeof (e.content ?? e.step) === 'string')
          .map((e: any) => ({
            content: String(e.content ?? e.step),
            status:
              e.status === 'completed'
                ? 'completed'
                : e.status === 'in_progress' || e.status === 'inProgress'
                  ? 'in_progress'
                  : 'pending',
          }));
        return { result: { ok: true, count: entries.length }, plan: entries };
      }
      case 'create_canvas_node': {
        const canvas = await this.projectStore.getCanvas(projectId, defaultCanvasId);
        const type = (args.type as NodeType) || 'text';
        const index = canvas.nodes.length;
        const modality: 'text' | 'image' | 'video' | 'audio' =
          type === 'text' || type === 'script' || type === 'director'
            ? 'text'
            : type === 'editor' || type === 'video'
              ? 'video'
              : type === 'audio'
                ? 'audio'
                : 'image';
        const model =
          typeof args.model === 'string' && args.model
            ? resolveModelAlias(args.model)
            : DEFAULT_MODEL_BY_MODALITY[modality];

        const { node } = await this.projectStore.addNode(projectId, defaultCanvasId, {
          type,
          position: {
            x: typeof args.x === 'number' ? args.x : 140 + (index % 3) * 340,
            y: typeof args.y === 'number' ? args.y : 120 + Math.floor(index / 3) * 300,
          },
          data: {
            label: String(args.title || `${type.toUpperCase()} 节点`),
            prompt: typeof args.prompt === 'string' ? args.prompt : '',
            dialogueText: typeof args.dialogueText === 'string' ? args.dialogueText : undefined,
            model,
            aspectRatio: (args.aspectRatio as AspectRatio) || '16:9',
            durationSec: typeof args.durationSec === 'number' ? args.durationSec : type === 'video' ? 5 : undefined,
            resolution:
              typeof args.resolution === 'string'
                ? (args.resolution as CanvasNode['data']['resolution'])
                : type === 'video'
                  ? '720p'
                  : undefined,
          },
        });
        emitEvent({
          type: 'canvas:updated',
          projectId,
          canvasId: defaultCanvasId,
          payload: { reason: 'agent-create-node', node },
        });
        return { result: { nodeId: node.id, title: node.data.label, model: node.data.model }, nodeId: node.id };
      }
      case 'update_canvas_node': {
        const nodeId = String(args.nodeId);
        const patch: Partial<CanvasNode['data']> = {};
        if (typeof args.title === 'string') patch.label = args.title;
        if (typeof args.prompt === 'string') patch.prompt = args.prompt;
        if (typeof args.dialogueText === 'string') patch.dialogueText = args.dialogueText;
        if (typeof args.model === 'string') patch.model = resolveModelAlias(args.model);
        if (typeof args.aspectRatio === 'string') patch.aspectRatio = args.aspectRatio as AspectRatio;
        if (typeof args.durationSec === 'number') patch.durationSec = args.durationSec;
        if (typeof args.resolution === 'string') {
          patch.resolution = args.resolution as CanvasNode['data']['resolution'];
        }
        const { node } = await this.projectStore.updateNode(projectId, defaultCanvasId, nodeId, { data: patch });
        emitEvent({
          type: 'canvas:updated',
          projectId,
          canvasId: defaultCanvasId,
          nodeId: node.id,
          payload: { reason: 'agent-update-node', node },
        });
        return { result: { nodeId: node.id, title: node.data.label, updated: true }, nodeId: node.id };
      }
      case 'connect_nodes': {
        const { edge } = await this.projectStore.connectNodes(projectId, defaultCanvasId, {
          source: String(args.sourceNodeId),
          target: String(args.targetNodeId),
          ...(typeof args.label === 'string' ? { label: args.label } : {}),
        });
        emitEvent({
          type: 'canvas:updated',
          projectId,
          canvasId: defaultCanvasId,
          payload: { reason: 'agent-connect-nodes', edge },
        });
        return { result: { edgeId: edge.id, connected: true }, nodeId: edge.target };
      }
      case 'create_story_entity': {
        const entity: StoryEntity = {
          id: `ent-${randomUUID().slice(0, 6)}`,
          name: String(args.name || '未命名设定'),
          kind: (args.kind === 'scene' || args.kind === 'prop' ? args.kind : 'character') as StoryEntity['kind'],
          description: String(args.description || ''),
          visualPrompt: String(args.visualPrompt || args.description || ''),
          ...(typeof args.voiceId === 'string' ? { voiceId: args.voiceId } : {}),
        };
        const updatedEntities = [...(project.entities || []), entity];
        await this.projectStore.updateProject(projectId, { entities: updatedEntities });
        emitEvent({
          type: 'project:updated',
          projectId,
          payload: { entityAdded: entity.id },
        });
        return { result: entity };
      }
      case 'run_node': {
        if (!this.executor) throw new Error('WorkflowExecutor unavailable');
        if (session.mode === 'canvas-only') {
          return { result: { skipped: true, reason: 'canvas-only mode avoids execution costs' } };
        }
        const nodeId = String(args.nodeId);
        const { node } = await this.executor.runNode(projectId, defaultCanvasId, nodeId);
        return {
          result: {
            nodeId: node.id,
            status: node.data.status,
            outputCount: node.data.outputAssets?.length ?? 0,
            outputs: node.data.outputAssets ?? [],
          },
          nodeId: node.id,
        };
      }
      case 'run_workflow': {
        if (!this.executor) throw new Error('WorkflowExecutor unavailable');
        if (session.mode === 'canvas-only') {
          return { result: { skipped: true, reason: 'canvas-only mode avoids execution costs' } };
        }
        const { job } = await this.executor.runWorkflow(projectId, defaultCanvasId, {
          nodeIds: Array.isArray(args.nodeIds) ? (args.nodeIds as string[]) : undefined,
        });
        return { result: job };
      }
      case 'stitch_video_clips': {
        const inputs = Array.isArray(args.clipUrlsOrPaths) ? (args.clipUrlsOrPaths as string[]) : [];
        const resolveLocalMedia = (item: string): string => {
          const idx = item.indexOf('path=');
          if (item.includes('/assets/file?') && idx >= 0) {
            const rel = decodeURIComponent(item.slice(idx + 5).split('&')[0]);
            return path.join(projectDir, 'assets', rel);
          }
          if (item.startsWith('/api/projects/') && item.includes('/assets/')) {
            const rel = item.split('/assets/')[1];
            if (rel) return path.join(projectDir, 'assets', decodeURIComponent(rel));
          }
          return path.isAbsolute(item) ? item : path.join(projectDir, item);
        };

        const clips = inputs.map((item) => ({ path: resolveLocalMedia(item) }));
        const audioTracks =
          typeof args.audioUrlOrPath === 'string' && args.audioUrlOrPath.trim()
            ? [{ path: resolveLocalMedia(args.audioUrlOrPath.trim()), role: 'voiceover' as const }]
            : undefined;
        const filename = `final-${randomUUID().slice(0, 6)}.mp4`;
        const outputPath = path.join(projectDir, 'assets', 'videos', filename);
        await mkdir(path.dirname(outputPath), { recursive: true });
        await ffmpegMedia.stitchClips({
          clips,
          ...(audioTracks ? { audioTracks } : {}),
          outputPath,
        });
        const rel = `videos/${filename}`;
        return {
          result: {
            url: `/api/projects/${encodeURIComponent(projectId)}/assets/file?path=${encodeURIComponent(rel)}`,
            relativePath: `assets/${rel}`,
          },
          fileOps: [{ action: 'create', path: `assets/${rel}` }],
        };
      }
      case 'read_canvas_file': {
        const rel = String(args.relativePath || '');
        const resolvedRoot = path.resolve(projectDir);
        const resolved = path.resolve(resolvedRoot, rel);
        if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
          throw new Error('Path traversal denied');
        }
        const content = await readFile(resolved, 'utf8');
        return { result: { relativePath: rel, content } };
      }
      case 'write_canvas_file': {
        const rel = String(args.relativePath || '');
        const resolvedRoot = path.resolve(projectDir);
        const resolved = path.resolve(resolvedRoot, rel);
        if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
          throw new Error('Path traversal denied');
        }
        const nextContent = String(args.content || '');
        let prevContent = '';
        let existed = false;
        try {
          prevContent = await readFile(resolved, 'utf8');
          existed = true;
        } catch {
          existed = false;
        }
        await mkdir(path.dirname(resolved), { recursive: true });
        const { addedLines, removedLines, diffPreview } = buildUnifiedDiffPreview(prevContent, nextContent);
        await writeFile(resolved, nextContent, 'utf8');
        if (rel.startsWith('canvases/') && rel.endsWith('.canvas.json')) {
          emitEvent({
            type: 'canvas:updated',
            projectId,
            canvasId: defaultCanvasId,
            payload: { relativePath: rel },
          });
        }
        const fileOp: AgentFileOperation = {
          action: existed ? 'edit' : 'create',
          path: rel,
          addedLines,
          removedLines,
          ...(diffPreview ? { diffPreview } : {}),
        };
        return { result: { relativePath: rel, written: true }, fileOps: [fileOp] };
      }
      case 'list_project_files': {
        const files: string[] = [];
        const walk = async (dir: string, prefix = '') => {
          const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
          for (const entry of entries) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (entry.isDirectory()) await walk(path.join(dir, entry.name), rel);
            else files.push(rel);
          }
        };
        await walk(projectDir);
        return { result: { files } };
      }
      default:
        throw new Error(`Unknown native tool: ${name}`);
    }
  }

  private async runNativeTurn(
    session: AgentSession,
    projectDir: string,
    systemPrompt: string,
    modelId: string,
    abortSignal: AbortSignal,
    callbacks: ProviderAdapterCallbacks,
  ): Promise<void> {
    const recentHistory: ChatMessage[] = [];
    if (session.compactedSummary) {
      recentHistory.push({
        role: 'system',
        content: `<opentv-compacted-history>\n${session.compactedSummary}\n</opentv-compacted-history>`,
      });
    }
    if (session.engineSwitchHistory) {
      recentHistory.push({
        role: 'system',
        content: session.engineSwitchHistory,
      });
    }
    for (const m of session.messages.slice(-14)) {
      if ((m.role === 'user' || m.role === 'assistant') && m.content.trim()) {
        recentHistory.push({ role: m.role, content: m.content });
      }
    }

    const conversation: ChatMessage[] = [{ role: 'system', content: systemPrompt }, ...recentHistory];
    let finalAssistantText = '';
    const msgId = `msg-native-${randomUUID().slice(0, 8)}`;

    for (let step = 0; step < 8; step++) {
      abortSignal.throwIfAborted();
      await callbacks.onStatus('thinking', `思考与规划 (${step + 1})`);

      const response = await this.providers.generateText({
        model: modelId,
        messages: conversation,
        tools: NATIVE_AGENT_TOOLS,
        temperature: 0.4,
        maxTokens: 2800,
        signal: abortSignal,
      });

      if (response.usage) {
        await callbacks.onUsageUpdate({
          inputTokens: response.usage.promptTokens,
          outputTokens: response.usage.completionTokens,
          totalTokens: response.usage.totalTokens,
        });
      }

      if (response.toolCalls && response.toolCalls.length > 0) {
        if (response.content?.trim()) {
          const commentaryId = `msg-commentary-${randomUUID().slice(0, 6)}`;
          await callbacks.onMessageComplete(commentaryId, response.content.trim(), 'commentary');
        }

        conversation.push({
          role: 'assistant',
          content: response.content || null,
          tool_calls: response.toolCalls,
        });

        for (const tc of response.toolCalls) {
          abortSignal.throwIfAborted();
          const parsedArgs = safeParseJsonObject(tc.function.arguments);
          const normName = normalizeOpenTvToolName(tc.function.name);
          const classified = classifyAgentTool(normName, parsedArgs);
          const startedAt = Date.now();
          const toolEv: AgentToolEvent = {
            callId: tc.id,
            tool: normName,
            label: classified.label,
            status: 'running',
            category: classified.category,
            ...(classified.fileOp ? { fileOp: classified.fileOp } : {}),
            ...(classified.files ? { files: classified.files } : {}),
            ...(classified.nodeId ? { nodeId: classified.nodeId } : {}),
            ...(classified.summary ? { summary: classified.summary } : {}),
            inputPreview: JSON.stringify(parsedArgs, null, 2).slice(0, 1800),
            startedAt,
          };

          await callbacks.onStatus('tool', toolEv.label, normName);
          await callbacks.onToolStarted(toolEv);

          let toolResult: unknown;
          let ok = true;
          let finishedFileOps = classified.files;
          let finishedNodeId = classified.nodeId;

          try {
            if (
              session.permissionMode === 'on-request' &&
              ['write_canvas_file', 'stitch_video_clips', 'run_node', 'run_workflow'].includes(normName)
            ) {
              const allowed = await callbacks.onApprovalRequest(
                normName === 'write_canvas_file' ? 'file' : 'tool',
                `确认执行: ${classified.label}`,
                JSON.stringify(parsedArgs, null, 2).slice(0, 600),
              );
              if (!allowed) {
                throw new Error('用户取消了该操作');
              }
            }

            const execOut = await this.executeNativeTool(session, normName, parsedArgs, projectDir);
            toolResult = execOut.result;
            if (execOut.fileOps?.length) finishedFileOps = execOut.fileOps;
            if (execOut.nodeId) finishedNodeId = execOut.nodeId;
            if (execOut.plan) {
              await callbacks.onPlanUpdate(execOut.plan);
            }
          } catch (err) {
            ok = false;
            toolResult = { error: err instanceof Error ? err.message : String(err) };
          }

          const finishedAt = Date.now();
          const summaryStr =
            ok && finishedNodeId
              ? `节点 ${finishedNodeId}`
              : ok && finishedFileOps?.[0]?.path
                ? finishedFileOps[0].path
                : !ok && toolResult && typeof (toolResult as any).error === 'string'
                  ? (toolResult as any).error
                  : classified.summary;

          await callbacks.onToolFinished(
            {
              ...toolEv,
              status: ok ? 'completed' : 'failed',
              ...(finishedFileOps ? { files: finishedFileOps, fileOp: finishedFileOps[0] } : {}),
              ...(finishedNodeId ? { nodeId: finishedNodeId } : {}),
              ...(summaryStr ? { summary: summaryStr } : {}),
              outputPreview: JSON.stringify(toolResult, null, 2).slice(0, 2400),
              finishedAt,
              durationMs: Math.max(0, finishedAt - startedAt),
            },
            toolResult,
            parsedArgs,
          );

          conversation.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(toolResult),
          });
        }
        continue;
      }

      finalAssistantText = response.content || '已完成当前任务。';
      break;
    }

    await callbacks.onStatus('streaming');
    await callbacks.onMessageComplete(msgId, finalAssistantText || '已完成。', 'final_answer');
  }

  private buildMcpServersForAcp(): AcpMcpServerEntry[] {
    const mcpEntry = path.join(this.repoRoot, 'mcp', 'index.ts');
    const envList: Array<{ name: string; value: string }> = [
      { name: 'OPENTV_PROJECTS_DIR', value: this.projectStore.projectsRoot },
    ];
    if (process.env.OPENTV_CONFIG_PATH) {
      envList.push({ name: 'OPENTV_CONFIG_PATH', value: process.env.OPENTV_CONFIG_PATH });
    }
    return [
      {
        name: 'opentv',
        command: process.execPath,
        args: ['--experimental-strip-types', mcpEntry],
        env: envList,
      },
    ];
  }

  private async runLocalCliTurn(
    session: AgentSession,
    projectDir: string,
    prompt: string,
    instructions: string,
    mcpUrl: string | undefined,
    abortSignal: AbortSignal,
    callbacks: ProviderAdapterCallbacks,
  ): Promise<void> {
    const canonicalAgentId = resolveAgentIdAlias(session.agentId);
    const bin = await resolveDiscoveredAgentBinary(canonicalAgentId);
    if (!bin) {
      throw new Error(`未检测到本地 CLI "${canonicalAgentId}"，请确认已安装并在 PATH 中，或切换为 OpenTV 原生智能体。`);
    }
    const agentDef = getBuiltinAgentDef(canonicalAgentId);
    const modelId = session.modelId && session.modelId !== 'default' ? session.modelId : undefined;
    const reasoning = session.reasoning && session.reasoning !== 'default' ? session.reasoning : undefined;
    const permissionMode = session.permissionMode ?? 'auto';
    const digestPrefix =
      !session.threadId && session.compactedSummary
        ? `<opentv-compacted-history>\n${session.compactedSummary}\n</opentv-compacted-history>\n\n`
        : !session.threadId && session.engineSwitchHistory
          ? `${session.engineSwitchHistory}\n\n`
          : '';
    const effectivePrompt = `${digestPrefix}${prompt}`;

    if (canonicalAgentId === 'codex') {
      await runCodexTurnAdapter({
        bin,
        cwd: projectDir,
        prompt: effectivePrompt,
        instructions,
        model: modelId,
        reasoning,
        threadId: session.threadId,
        permissionMode,
        mcpUrl,
        signal: abortSignal,
        callbacks,
      });
      return;
    }

    if (canonicalAgentId === 'claude') {
      await runClaudeStreamAdapter({
        bin,
        cwd: projectDir,
        prompt: effectivePrompt,
        instructions,
        model: modelId,
        reasoning,
        threadId: session.threadId,
        permissionMode,
        mcpUrl,
        signal: abortSignal,
        callbacks,
      });
      return;
    }

    if (canonicalAgentId === 'pi') {
      await runPiRpcAdapter({
        bin,
        cwd: projectDir,
        prompt: effectivePrompt,
        instructions,
        model: modelId,
        reasoning,
        signal: abortSignal,
        callbacks,
      });
      return;
    }

    if (agentDef?.acpArgs || agentDef?.acpBin) {
      try {
        await runAcpAdapter({
          agentDef,
          bin,
          cwd: projectDir,
          prompt: effectivePrompt,
          instructions,
          model: modelId,
          reasoning,
          threadId: session.threadId,
          permissionMode,
          mcpServers: this.buildMcpServersForAcp(),
          signal: abortSignal,
          callbacks,
        });
        return;
      } catch (err) {
        if (err instanceof AcpBootstrapError && canonicalAgentId === 'agy') {
          await runAgyStreamJsonAdapter({
            bin,
            cwd: projectDir,
            prompt: effectivePrompt,
            instructions,
            model: modelId,
            threadId: session.threadId,
            permissionMode,
            signal: abortSignal,
            callbacks,
          });
          return;
        }
        throw err;
      }
    }

    if (canonicalAgentId === 'agy') {
      await runAgyStreamJsonAdapter({
        bin,
        cwd: projectDir,
        prompt: effectivePrompt,
        instructions,
        model: modelId,
        threadId: session.threadId,
        permissionMode,
        signal: abortSignal,
        callbacks,
      });
      return;
    }

    const localAgents = await discoverLocalAgents().catch(() => []);
    const customInfo = localAgents.find((a) => a.id === canonicalAgentId);
    await runCliFallbackAdapter({
      agentDef,
      bin,
      cwd: projectDir,
      prompt: effectivePrompt,
      instructions,
      model: modelId,
      customStartArgs: customInfo?.argsTemplate,
      signal: abortSignal,
      callbacks,
    });
  }

  private async drainNextQueuedMessage(projectId: string, sessionId: string): Promise<void> {
    const session = await this.getSession(projectId, sessionId);
    if (!session || this.activeRuns.has(sessionId) || !session.queuedMessages?.length) return;
    const [next, ...rest] = session.queuedMessages;
    session.queuedMessages = rest;
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    await this.startTurn(projectId, sessionId, {
      content: next.content,
      agentId: next.agentId,
      modelId: next.modelId,
      reasoning: next.reasoning,
      mode: next.mode,
      permissionMode: next.permissionMode,
      mentions: next.mentions,
      attachments: next.attachments,
      selectedNodeIds: next.selectedNodeIds,
      requestId: next.requestId,
    });
  }

  async enqueueMessage(
    projectId: string,
    sessionId: string,
    input: SendAgentMessageInput,
  ): Promise<AgentSession> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) throw new Error(`Agent session ${sessionId} not found`);
    const now = Date.now();
    const item: AgentQueuedMessage = {
      id: `q-${randomUUID().slice(0, 8)}`,
      requestId: input.requestId || randomUUID(),
      content: input.content,
      agentId: input.agentId,
      modelId: input.modelId,
      reasoning: input.reasoning,
      mode: input.mode,
      permissionMode: input.permissionMode,
      mentions: input.mentions,
      attachments: input.attachments,
      selectedNodeIds: input.selectedNodeIds,
      createdAt: now,
      updatedAt: now,
    };
    session.queuedMessages = [...(session.queuedMessages ?? []), item];
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  async updateQueuedMessage(
    projectId: string,
    sessionId: string,
    queueId: string,
    content: string,
  ): Promise<AgentSession | null> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;
    session.queuedMessages = (session.queuedMessages ?? []).map((q) =>
      q.id === queueId ? { ...q, content, updatedAt: Date.now() } : q,
    );
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  async deleteQueuedMessage(projectId: string, sessionId: string, queueId: string): Promise<AgentSession | null> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;
    session.queuedMessages = (session.queuedMessages ?? []).filter((q) => q.id !== queueId);
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  async sendQueuedMessageNow(
    projectId: string,
    sessionId: string,
    queueId: string,
  ): Promise<{ session: AgentSession; queued: boolean }> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) throw new Error(`Agent session ${sessionId} not found`);
    const target = (session.queuedMessages ?? []).find((q) => q.id === queueId);
    if (!target) throw new Error(`Queued message ${queueId} not found`);

    session.queuedMessages = (session.queuedMessages ?? []).filter((q) => q.id !== queueId);
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);

    if (this.activeRuns.has(sessionId)) {
      await this.stopSession(projectId, sessionId);
    }
    const res = await this.startTurn(projectId, sessionId, {
      content: target.content,
      agentId: target.agentId,
      modelId: target.modelId,
      reasoning: target.reasoning,
      mode: target.mode,
      permissionMode: target.permissionMode,
      mentions: target.mentions,
      attachments: target.attachments,
      selectedNodeIds: target.selectedNodeIds,
      requestId: target.requestId,
    });
    return { session: res.session, queued: res.queued };
  }

  async startTurn(
    projectId: string,
    sessionId: string,
    input: SendAgentMessageInput,
  ): Promise<{ session: AgentSession; queued: boolean; steered?: boolean }> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) throw new Error(`Agent session ${sessionId} not found`);

    const existingRun = this.activeRuns.get(sessionId);
    if (existingRun) {
      if (input.followUpMode === 'steer' && existingRun.liveHandle?.steer) {
        try {
          await existingRun.liveHandle.steer(input.content);
          const userMsg: AgentMessage = {
            id: `msg-${randomUUID().slice(0, 8)}`,
            role: 'user',
            content: input.content,
            createdAt: new Date().toISOString(),
            status: 'completed',
            mentions: input.mentions,
            attachments: input.attachments,
            selectedNodeIds: input.selectedNodeIds,
          };
          session.messages.push(userMsg);
          session.updatedAt = new Date().toISOString();
          await this.saveSession(session);
          this.emitSessionSnapshot(session, true);
          return { session, queued: false, steered: true };
        } catch {
          // Fall back to queueing if mid-turn steer fails
        }
      }
      const queuedSession = await this.enqueueMessage(projectId, sessionId, input);
      return { session: queuedSession, queued: true };
    }

    if (input.canvasId) session.canvasId = input.canvasId;
    if (input.mode) session.mode = input.mode;
    if (input.permissionMode) session.permissionMode = input.permissionMode;
    if (input.reasoning !== undefined) session.reasoning = input.reasoning || undefined;

    if (input.agentId) {
      const nextAgent = resolveAgentIdAlias(input.agentId);
      if (nextAgent !== session.agentId && session.messages.length > 0) {
        const digest = summarizeConversationDigest(session.messages);
        if (digest) session.engineSwitchHistory = `此前由 ${session.agentId} 执行的对话摘要：\n${digest}`;
        session.threadId = undefined;
      }
      session.agentId = nextAgent;
    }

    const resolvedMentions = await this.resolveMentions(
      projectId,
      session.canvasId,
      input.content,
      input.mentions,
      input.selectedNodeIds,
    );
    const chosenModel =
      input.modelId || resolvedMentions.textModelOverride || session.modelId || DEFAULT_MODEL_BY_MODALITY.text;
    session.modelId = chosenModel;

    // Record interactive choiceCard response on the most recent choiceCard message
    if (input.choiceCardResponse) {
      for (let i = session.messages.length - 1; i >= 0; i--) {
        if (session.messages[i].choiceCard) {
          session.messages[i].choiceCardResponse = input.choiceCardResponse;
          session.messages[i].choiceCard!.submitted = {
            selections: input.choiceCardResponse.selections,
            usedDefaults: Boolean(input.choiceCardResponse.usedDefaults),
            submittedAt: Date.now(),
          };
          break;
        }
      }
    }

    const userMsg: AgentMessage = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      role: 'user',
      content: input.content,
      createdAt: new Date().toISOString(),
      status: 'completed',
      mentions: input.mentions,
      attachments: input.attachments,
      selectedNodeIds: input.selectedNodeIds,
      choiceCardResponse: input.choiceCardResponse,
    };
    session.messages.push(userMsg);

    if (!session.titleCustomized && (session.title === '新导演对话' || session.title === 'New Session')) {
      session.title = input.content.replace(/\s+/g, ' ').trim().slice(0, 42) || session.title;
    }

    const turnStartedAt = Date.now();
    session.state = 'running';
    session.error = undefined;
    session.errorCode = undefined;
    session.turnActivity = {
      startedAt: turnStartedAt,
      updatedAt: turnStartedAt,
      phase: 'connecting',
      label: session.agentId === NATIVE_AGENT_ID ? 'OpenTV 智能体思考中' : `${session.agentId} 准备中`,
      plan: [],
    };
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);

    const abortController = new AbortController();
    if (input.signal) {
      if (input.signal.aborted) abortController.abort();
      else input.signal.addEventListener('abort', () => abortController.abort(), { once: true });
    }

    const turnPromise = this.executeTurn(
      session,
      userMsg,
      input,
      resolvedMentions,
      chosenModel,
      turnStartedAt,
      abortController,
    );

    const runEntry: ActiveRunEntry = {
      sessionId,
      projectId,
      abortController,
      pendingApprovals: new Map(),
      promise: turnPromise,
      stopped: false,
    };
    this.activeRuns.set(sessionId, runEntry);

    void turnPromise.catch(() => {
      // Errors are persisted on the session object inside executeTurn
    });

    return { session, queued: false };
  }

  private async executeTurn(
    initialSession: AgentSession,
    _userMsg: AgentMessage,
    input: SendAgentMessageInput,
    resolvedMentions: ResolvedMentions,
    chosenModel: string,
    turnStartedAt: number,
    abortController: AbortController,
  ): Promise<{ session: AgentSession; assistantMessage?: AgentMessage }> {
    const session = initialSession;
    const sessionId = session.id;
    const projectId = session.projectId;
    const turnToolCalls: AgentToolCall[] = [];
    const turnChangedFilesMap = new Map<string, AgentFileOperation>();
    let lastAssistantMessage: AgentMessage | undefined;
    let turnUsage: AgentUsage | undefined;

    const upsertMessage = async (msg: AgentMessage, immediate = true) => {
      const idx = session.messages.findIndex((m) => m.id === msg.id);
      if (idx >= 0) {
        session.messages[idx] = { ...session.messages[idx], ...msg };
      } else {
        session.messages.push(msg);
      }
      session.updatedAt = new Date().toISOString();
      if (immediate) await this.saveSession(session);
      this.emitSessionSnapshot(session, immediate);
    };

    const callbacks: ProviderAdapterCallbacks = {
      onThreadId: async (threadId) => {
        session.threadId = threadId;
        await this.saveSession(session);
      },
      onModelResolved: async (resolved) => {
        if (!session.modelId || session.modelId === 'default') {
          session.modelId = resolved;
        }
      },
      onStaleResume: async () => {
        session.threadId = undefined;
        await this.saveSession(session);
      },
      onReady: (handle) => {
        const entry = this.activeRuns.get(sessionId);
        if (entry) entry.liveHandle = handle;
      },
      onStatus: async (phase, label, activeToolName) => {
        const curPlan = session.turnActivity?.plan;
        session.turnActivity = {
          startedAt: turnStartedAt,
          updatedAt: Date.now(),
          phase,
          ...(label ? { label } : {}),
          ...(activeToolName ? { activeToolName } : {}),
          ...(curPlan?.length ? { plan: curPlan } : {}),
          ...(turnUsage ? { usage: turnUsage } : {}),
        };
        this.emitSessionSnapshot(session, phase !== 'streaming');
      },
      onReasoningDelta: async (id, delta) => {
        const existing = session.messages.find((m) => m.id === id);
        await upsertMessage(
          {
            id,
            role: 'reasoning',
            content: `${existing?.content ?? ''}${delta}`,
            createdAt: existing?.createdAt ?? new Date().toISOString(),
            status: 'streaming',
            streaming: true,
          },
          false,
        );
      },
      onReasoningComplete: async (id, text, durationMs) => {
        if (!text.trim()) return;
        const existing = session.messages.find((m) => m.id === id);
        await upsertMessage(
          {
            id,
            role: 'reasoning',
            content: text.trim(),
            createdAt: existing?.createdAt ?? new Date().toISOString(),
            status: 'completed',
            streaming: false,
            durationMs,
          },
          true,
        );
      },
      onMessageDelta: async (id, delta, phase) => {
        const existing = session.messages.find((m) => m.id === id);
        const rawText = `${existing?.content ?? ''}${delta}`;
        const streamingChoice = hasStreamingChoiceCardFence(rawText);
        const cleanText = streamingChoice ? stripStreamingChoiceCardFence(rawText) : rawText;
        await upsertMessage(
          {
            id,
            role: 'assistant',
            content: cleanText,
            createdAt: existing?.createdAt ?? new Date().toISOString(),
            agentId: session.agentId,
            modelId: chosenModel,
            status: 'streaming',
            streaming: true,
            phase: phase ?? existing?.phase,
            choiceCardStreaming: streamingChoice,
          },
          false,
        );
      },
      onMessageComplete: async (id, text, phase) => {
        const existing = session.messages.find((m) => m.id === id);
        const extracted = extractChoiceCardFromText(text);
        const msg: AgentMessage = {
          id,
          role: 'assistant',
          content: extracted ? extracted.text : text,
          createdAt: existing?.createdAt ?? new Date().toISOString(),
          agentId: session.agentId,
          modelId: chosenModel,
          status: 'completed',
          streaming: false,
          phase: phase ?? existing?.phase ?? 'final_answer',
          choiceCardStreaming: false,
          ...(extracted?.choiceCard ? { choiceCard: extracted.choiceCard } : {}),
        };
        lastAssistantMessage = msg;
        await upsertMessage(msg, true);
      },
      onToolStarted: async (ev) => {
        await upsertMessage(
          {
            id: `tool:${ev.callId}`,
            role: 'tool',
            content: `${ev.tool}: ${ev.label}`,
            createdAt: new Date(ev.startedAt).toISOString(),
            toolEvent: ev,
          },
          true,
        );
      },
      onToolUpdated: async (ev) => {
        const existing = session.messages.find((m) => m.id === `tool:${ev.callId}`);
        await upsertMessage(
          {
            id: `tool:${ev.callId}`,
            role: 'tool',
            content: `${ev.tool}: ${ev.label}`,
            createdAt: existing?.createdAt ?? new Date(ev.startedAt).toISOString(),
            toolEvent: ev,
          },
          false,
        );
      },
      onToolFinished: async (ev, _rawResult, toolArgs) => {
        const existing = session.messages.find((m) => m.id === `tool:${ev.callId}`);
        if (ev.files?.length) {
          for (const f of ev.files) {
            if (f.path) turnChangedFilesMap.set(f.path, f);
          }
        }
        turnToolCalls.push({
          id: ev.callId,
          name: ev.tool,
          arguments: toolArgs ?? {},
          status: ev.status === 'failed' ? 'error' : 'completed',
          resultSummary: ev.summary || ev.label,
          ...(ev.status === 'failed' ? { error: ev.summary || 'Tool failed' } : {}),
        });
        await upsertMessage(
          {
            id: `tool:${ev.callId}`,
            role: 'tool',
            content: `${ev.tool}: ${ev.summary || ev.label}`,
            createdAt: existing?.createdAt ?? new Date(ev.startedAt).toISOString(),
            toolEvent: ev,
          },
          true,
        );
      },
      onPlanUpdate: async (entries) => {
        const now = Date.now();
        session.turnActivity = {
          ...(session.turnActivity ?? { startedAt: turnStartedAt, updatedAt: now, phase: 'thinking' }),
          updatedAt: now,
          plan: entries,
        };
        await this.saveSession(session);
        this.emitSessionSnapshot(session, true);
      },
      onUsageUpdate: async (usage) => {
        turnUsage = usage;
      },
      onApprovalRequest: async (kind, title, detail) => {
        return this.requestApproval(sessionId, projectId, kind, title, detail);
      },
    };

    try {
      const mentionBlock =
        resolvedMentions.contextLines.length > 0
          ? `\n\n[上下文引用]\n${resolvedMentions.contextLines.join('\n')}`
          : '';
      const mediaModelHint =
        resolvedMentions.preferredMediaModels.length > 0
          ? `\n优先使用这些被点名模型: ${resolvedMentions.preferredMediaModels.join(', ')}`
          : '';

      const { systemPrompt, projectDir } = await this.buildCanvasSystemPrompt(
        projectId,
        session.canvasId,
        session.mode,
        `${mentionBlock}${mediaModelHint}`.trim() || undefined,
      );

      if (session.agentId === NATIVE_AGENT_ID) {
        await this.runNativeTurn(
          session,
          projectDir,
          systemPrompt,
          chosenModel,
          abortController.signal,
          callbacks,
        );
      } else {
        await this.runLocalCliTurn(
          session,
          projectDir,
          `${input.content}${mentionBlock}`,
          systemPrompt,
          input.mcpUrl || this.defaultMcpUrl,
          abortController.signal,
          callbacks,
        );
      }

      const activeRun = this.activeRuns.get(sessionId);
      if (!activeRun || activeRun.stopped) {
        return { session, assistantMessage: lastAssistantMessage };
      }

      if (!lastAssistantMessage) {
        const fallbackMsg: AgentMessage = {
          id: `msg-${randomUUID().slice(0, 8)}`,
          role: 'assistant',
          content: '已完成执行。',
          createdAt: new Date().toISOString(),
          agentId: session.agentId,
          modelId: chosenModel,
          status: 'completed',
          phase: 'final_answer',
        };
        session.messages.push(fallbackMsg);
        lastAssistantMessage = fallbackMsg;
      }

      if (turnToolCalls.length > 0) {
        lastAssistantMessage.toolCalls = turnToolCalls;
      }

      const filesArr = Array.from(turnChangedFilesMap.values());
      if (filesArr.length > 0) {
        session.turnChangedFiles = {
          ...(session.turnChangedFiles ?? {}),
          [lastAssistantMessage.id]: filesArr,
        };
      }

      session.lastTurnId = lastAssistantMessage.id;
      session.lastTurnDurationMs = Math.max(0, Date.now() - turnStartedAt);
      if (turnUsage) session.lastTurnUsage = turnUsage;
      session.turnActivity = undefined;
      session.approvals = undefined;
      session.state = lastAssistantMessage.choiceCard ? 'waiting' : 'idle';
      session.updatedAt = new Date().toISOString();
      await this.saveSession(session);
      this.emitSessionSnapshot(session, true);
    } catch (error) {
      const activeRun = this.activeRuns.get(sessionId);
      if (activeRun?.stopped || abortController.signal.aborted) {
        return { session, assistantMessage: lastAssistantMessage };
      }
      const message = error instanceof Error ? error.message : String(error);
      const code = classifyAgentErrorCode(message);
      session.error = message;
      session.errorCode = code;
      session.state = code === 'ABORTED' ? 'cancelled' : 'failed';
      session.turnActivity = undefined;
      session.approvals = undefined;
      session.lastTurnDurationMs = Math.max(0, Date.now() - turnStartedAt);
      session.messages = session.messages.map((m) =>
        m.status === 'streaming' ? { ...m, status: 'completed', streaming: false } : m,
      );
      session.updatedAt = new Date().toISOString();
      await this.saveSession(session);
      this.emitSessionSnapshot(session, true);
    } finally {
      this.activeRuns.delete(sessionId);
      if (session.state === 'idle' && session.queuedMessages?.length) {
        void this.drainNextQueuedMessage(projectId, sessionId).catch(() => {});
      }
    }

    return { session, assistantMessage: lastAssistantMessage };
  }

  /**
   * Blocking convenience wrapper preserving full backwards compatibility with tests/MCP callers.
   */
  async sendMessage(
    projectId: string,
    sessionId: string,
    input: SendAgentMessageInput,
  ): Promise<AgentSession> {
    const startRes = await this.startTurn(projectId, sessionId, input);
    const active = this.activeRuns.get(sessionId);
    if (active) {
      await active.promise;
    }
    return (await this.getSession(projectId, sessionId)) ?? startRes.session;
  }

  async stopSession(projectId: string, sessionId: string): Promise<AgentSession | null> {
    const active = this.activeRuns.get(sessionId);
    if (active) {
      active.stopped = true;
      for (const resolve of active.pendingApprovals.values()) resolve(false);
      active.pendingApprovals.clear();
      active.abortController.abort();
      this.activeRuns.delete(sessionId);
    }

    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;
    session.state = 'cancelled';
    session.error = '已手动停止当前生成';
    session.errorCode = 'ABORTED';
    session.turnActivity = undefined;
    session.approvals = undefined;
    session.messages = session.messages.map((m) => {
      if (m.status === 'streaming' || m.streaming) return { ...m, status: 'completed', streaming: false };
      if (m.toolEvent && m.toolEvent.status === 'running') {
        return { ...m, toolEvent: { ...m.toolEvent, status: 'failed', finishedAt: Date.now() } };
      }
      return m;
    });
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  async compactSession(projectId: string, sessionId: string): Promise<AgentSession | null> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;

    const existingDigest = session.compactedSummary ? `${session.compactedSummary}\n` : '';
    let newDigest = summarizeConversationDigest(session.messages, 24);
    try {
      const targetModel =
        session.agentId === NATIVE_AGENT_ID && session.modelId ? session.modelId : DEFAULT_MODEL_BY_MODALITY.text;
      const summaryRes = await this.providers.generateText({
        model: targetModel,
        temperature: 0.2,
        maxTokens: 900,
        messages: [
          {
            role: 'system',
            content:
              '将以下对话整理为简洁精炼的中文上下文摘要（保留项目角色、节点ID、文件路径、已作出的决定和待完成事项），不超过400字。',
          },
          { role: 'user', content: `${existingDigest}${newDigest}` },
        ],
      });
      if (summaryRes.content?.trim()) newDigest = summaryRes.content.trim();
    } catch {
      newDigest = `${existingDigest}${newDigest}`.slice(-2400);
    }

    session.compactedSummary = newDigest;
    session.compactedAt = Date.now();
    session.threadId = undefined;
    const tail = session.messages.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-4);
    session.messages = [
      {
        id: `msg-compact-${randomUUID().slice(0, 6)}`,
        role: 'system',
        content: `上下文已压缩（保留关键设定与最近对话）：\n${newDigest}`,
        createdAt: new Date().toISOString(),
        status: 'completed',
      },
      ...tail,
    ];
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  async exportSessionMarkdown(projectId: string, sessionId: string): Promise<string | null> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;
    const project = await this.projectStore.getProject(projectId).catch(() => null);
    const lines: string[] = [
      `# ${session.title}`,
      '',
      `- **Project**: ${project?.name || projectId} (\`${projectId}\`)`,
      `- **Session ID**: \`${session.id}\``,
      `- **Engine**: \`${session.agentId}\` / \`${session.modelId}\``,
      `- **Updated**: ${session.updatedAt}`,
      '',
      '---',
      '',
    ];

    for (const m of session.messages) {
      if (m.role === 'reasoning') {
        lines.push(
          `<details><summary>Thinking (${m.durationMs ? `${Math.round(m.durationMs / 1000)}s` : 'done'})</summary>\n\n${m.content}\n\n</details>\n`,
        );
      } else if (m.role === 'tool' && m.toolEvent) {
        const icon = m.toolEvent.status === 'completed' ? '✅' : m.toolEvent.status === 'failed' ? '❌' : '⏳';
        lines.push(`- ${icon} **${m.toolEvent.label}**${m.toolEvent.summary ? ` — ${m.toolEvent.summary}` : ''}`);
      } else if (m.role === 'user') {
        lines.push(`## User\n\n${m.content}\n`);
      } else if (m.role === 'assistant') {
        lines.push(`## Assistant (${m.agentId || session.agentId})\n\n${m.content}\n`);
        const files = summarizeChangedFilesForMessage(session, m);
        if (files?.length) {
          lines.push('### Changed Files\n');
          for (const f of files) {
            lines.push(`- \`${f.path}\` (${f.action})`);
          }
          lines.push('');
        }
      } else {
        lines.push(`> ${m.content}\n`);
      }
    }

    return lines.join('\n');
  }

  async rateTurn(
    projectId: string,
    sessionId: string,
    messageId: string,
    feedback: Omit<AgentTurnFeedback, 'updatedAt'>,
  ): Promise<AgentSession | null> {
    const session = await this.getSession(projectId, sessionId);
    if (!session) return null;
    session.turnFeedback = {
      ...(session.turnFeedback ?? {}),
      [messageId]: {
        rating: feedback.rating,
        ...(feedback.reasons?.length ? { reasons: feedback.reasons } : {}),
        ...(feedback.note ? { note: feedback.note } : {}),
        updatedAt: Date.now(),
      },
    };
    session.updatedAt = new Date().toISOString();
    await this.saveSession(session);
    this.emitSessionSnapshot(session, true);
    return session;
  }

  async readProjectFileContent(
    projectId: string,
    relativePath: string,
  ): Promise<{ path: string; content: string; size: number; truncated: boolean }> {
    const projectDir = path.resolve(await this.resolveProjectDir(projectId));
    const resolved = path.resolve(projectDir, relativePath);
    if (resolved !== projectDir && !resolved.startsWith(`${projectDir}${path.sep}`)) {
      throw new Error('Access denied: path escapes project directory');
    }
    const info = await stat(resolved);
    if (!info.isFile()) {
      throw new Error('Not a file');
    }
    const MAX_BYTES = 200_000;
    const raw = await readFile(resolved, 'utf8');
    const truncated = raw.length > MAX_BYTES;
    return {
      path: path.relative(projectDir, resolved).replace(/\\/g, '/'),
      content: truncated ? `${raw.slice(0, MAX_BYTES)}\n... (文件过大，已截断)` : raw,
      size: info.size,
      truncated,
    };
  }
}
