import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_MODEL_BY_MODALITY, resolveModelAlias } from '../../shared/model-presets.ts';
import type {
  AgentExecutionMode,
  AgentMessage,
  AgentSession,
  AgentToolCall,
  AspectRatio,
  AssetCategory,
  AssetRef,
  CanvasDocument,
  CanvasNode,
  MentionItem,
  NodeType,
} from '../../shared/types.ts';
import { emitEvent } from '../events.ts';
import { ffmpegMedia } from '../media/ffmpeg.ts';
import { ProjectStore, sanitizeId, writeJsonAtomic } from '../projects/store.ts';
import type { ChatMessage, ChatToolDefinition } from '../providers/atlascloud.ts';
import { getProviderService, ProviderService } from '../providers/store.ts';
import { WorkflowExecutor } from '../workflows/executor.ts';
import { discoverLocalAgents, resolveCliBinary, resolveDiscoveredAgentBinary } from './discovery.ts';
import { buildDshHeadlessArgs, parseDshOutputLine } from './dsh-recovery.ts';

export const NATIVE_AGENT_ID = 'opentv-native';

export interface AgentRuntimeDeps {
  projectStore: ProjectStore;
  providers?: ProviderService;
  executor?: WorkflowExecutor;
  mcpUrl?: string;
}

export interface SendAgentMessageInput {
  content: string;
  canvasId?: string;
  agentId?: string;
  modelId?: string;
  mode?: AgentExecutionMode;
  mentions?: MentionItem[];
  attachments?: AssetRef[];
  mcpUrl?: string;
  signal?: AbortSignal;
}

interface ResolvedMentions {
  contextLines: string[];
  textModelOverride?: string;
  preferredMediaModels: string[];
}

const NATIVE_AGENT_TOOLS: ChatToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_models',
      description: 'List available AI models for text, image, video, or audio generation with pricing and cost tier.',
      parameters: {
        type: 'object',
        properties: {
          modality: { type: 'string', enum: ['text', 'image', 'video', 'audio'] },
          query: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_canvas',
      description: 'Inspect the current canvas nodes, edges, and shot details.',
      parameters: {
        type: 'object',
        properties: {
          canvasId: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_node',
      description: 'Add a node (text, script, director, image, video, audio, editor) to the active canvas.',
      parameters: {
        type: 'object',
        required: ['type'],
        properties: {
          type: { type: 'string', enum: ['text', 'script', 'director', 'image', 'video', 'audio', 'editor'] },
          label: { type: 'string' },
          prompt: { type: 'string' },
          dialogueText: { type: 'string' },
          model: { type: 'string' },
          aspectRatio: { type: 'string', enum: ['auto', '9:16', '16:9', '1:1', '4:3', '3:4'] },
          resolution: { type: 'string', enum: ['480p', '720p', '1080p', '2k', '4k'] },
          durationSec: { type: 'number' },
          voiceId: { type: 'string' },
          position: {
            type: 'object',
            properties: { x: { type: 'number' }, y: { type: 'number' } },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_node',
      description: 'Update properties (prompt, model, aspectRatio, durationSec, label, etc.) on an existing node.',
      parameters: {
        type: 'object',
        required: ['nodeId'],
        properties: {
          nodeId: { type: 'string' },
          label: { type: 'string' },
          prompt: { type: 'string' },
          dialogueText: { type: 'string' },
          model: { type: 'string' },
          aspectRatio: { type: 'string', enum: ['auto', '9:16', '16:9', '1:1', '4:3', '3:4'] },
          resolution: { type: 'string', enum: ['480p', '720p', '1080p', '2k', '4k'] },
          durationSec: { type: 'number' },
          voiceId: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connect_nodes',
      description: 'Connect source node output to target node input on the canvas.',
      parameters: {
        type: 'object',
        required: ['source', 'target'],
        properties: {
          source: { type: 'string' },
          target: { type: 'string' },
          sourceHandle: { type: 'string' },
          targetHandle: { type: 'string' },
          label: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'batch_build_workflow',
      description: 'Create multiple connected workflow nodes and edges in one atomic operation (great for multi-shot short dramas or motion comics).',
      parameters: {
        type: 'object',
        required: ['nodes', 'edges'],
        properties: {
          nodes: {
            type: 'array',
            items: {
              type: 'object',
              required: ['type', 'label'],
              properties: {
                refId: { type: 'string' },
                type: { type: 'string', enum: ['text', 'script', 'director', 'image', 'video', 'audio', 'editor'] },
                label: { type: 'string' },
                prompt: { type: 'string' },
                dialogueText: { type: 'string' },
                model: { type: 'string' },
                aspectRatio: { type: 'string' },
                resolution: { type: 'string' },
                durationSec: { type: 'number' },
                voiceId: { type: 'string' },
                position: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } },
              },
            },
          },
          edges: {
            type: 'array',
            items: {
              type: 'object',
              required: ['source', 'target'],
              properties: {
                source: { type: 'string' },
                target: { type: 'string' },
                sourceHandle: { type: 'string' },
                targetHandle: { type: 'string' },
                label: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_node',
      description: 'Execute a single node (e.g., director, image, video, audio, editor) and generate its output assets.',
      parameters: {
        type: 'object',
        required: ['nodeId'],
        properties: {
          nodeId: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_workflow',
      description: 'Run the active canvas workflow DAG in topological order.',
      parameters: {
        type: 'object',
        properties: {
          nodeIds: { type: 'array', items: { type: 'string' } },
          concurrency: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'stitch_video',
      description: 'Stitch video/image clips and audio tracks in the project using FFmpeg into a final playable MP4.',
      parameters: {
        type: 'object',
        properties: {
          clipPaths: { type: 'array', items: { type: 'string' } },
          audioPaths: { type: 'array', items: { type: 'string' } },
          aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:3', '3:4'] },
          outputFilename: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_assets',
      description: 'List generated and uploaded assets (images, videos, audio, characters, scripts) in the project.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['character', 'scene', 'item', 'image', 'video', 'final', 'audio', 'script', 'other'] },
        },
      },
    },
  },
];

function summarizeNode(node: CanvasNode): Record<string, unknown> {
  return {
    id: node.id,
    type: node.type,
    label: node.data.label,
    status: node.data.status,
    model: node.data.model,
    prompt: node.data.prompt?.slice(0, 240),
    outputCount: node.data.outputAssets?.length ?? 0,
    outputs: node.data.outputAssets?.map((a) => ({ id: a.id, relativePath: a.relativePath, kind: a.kind })),
  };
}

function dimensionsForAspectRatio(aspectRatio?: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '1:1':
      return { width: 1024, height: 1024 };
    case '4:3':
      return { width: 1024, height: 768 };
    case '3:4':
      return { width: 768, height: 1024 };
    case '9:16':
    default:
      return { width: 720, height: 1280 };
  }
}

export class AgentRuntime {
  readonly projectStore: ProjectStore;
  readonly providers: ProviderService;
  private executor?: WorkflowExecutor;
  private defaultMcpUrl: string;

  constructor(deps: AgentRuntimeDeps) {
    this.projectStore = deps.projectStore;
    this.providers = deps.providers ?? getProviderService();
    this.executor = deps.executor;
    this.defaultMcpUrl = deps.mcpUrl ?? 'http://127.0.0.1:41730/mcp';
  }

  setExecutor(executor: WorkflowExecutor): void {
    this.executor = executor;
  }

  private async sessionsDir(projectId: string): Promise<string> {
    const root = await this.projectStore.resolveProjectRoot(projectId);
    const dir = path.join(root, 'sessions');
    await mkdir(dir, { recursive: true });
    return dir;
  }

  private async sessionFilePath(projectId: string, sessionId: string): Promise<string> {
    const dir = await this.sessionsDir(projectId);
    return path.join(dir, `${sanitizeId(sessionId)}.json`);
  }

  async listSessions(projectId: string): Promise<AgentSession[]> {
    const dir = await this.sessionsDir(projectId);
    const files = await readdir(dir).catch(() => []);
    const sessions: AgentSession[] = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = await readFile(path.join(dir, file), 'utf8');
        const parsed = JSON.parse(raw) as AgentSession;
        if (parsed && typeof parsed.id === 'string') {
          sessions.push(parsed);
        }
      } catch {
        /* ignore corrupted session file */
      }
    }
    return sessions.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async getSession(projectId: string, sessionId: string): Promise<AgentSession | null> {
    try {
      const file = await this.sessionFilePath(projectId, sessionId);
      const raw = await readFile(file, 'utf8');
      return JSON.parse(raw) as AgentSession;
    } catch {
      return null;
    }
  }

  async createSession(
    projectId: string,
    opts: {
      id?: string;
      title?: string;
      agentId?: string;
      modelId?: string;
      mode?: AgentExecutionMode;
      canvasId?: string;
    } = {},
  ): Promise<AgentSession> {
    const project = await this.projectStore.getProject(projectId);
    const now = new Date().toISOString();
    const session: AgentSession = {
      id: opts.id ? sanitizeId(opts.id) : `sess-${randomUUID().slice(0, 8)}`,
      projectId: project.id,
      canvasId: opts.canvasId ?? project.activeCanvasId,
      title: opts.title?.trim() || '新创作会话',
      agentId: opts.agentId?.trim() || NATIVE_AGENT_ID,
      modelId: opts.modelId?.trim() || DEFAULT_MODEL_BY_MODALITY.text,
      mode: opts.mode ?? 'auto',
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    const file = await this.sessionFilePath(project.id, session.id);
    await writeJsonAtomic(file, session);
    return session;
  }

  async deleteSession(projectId: string, sessionId: string): Promise<boolean> {
    try {
      const file = await this.sessionFilePath(projectId, sessionId);
      await rm(file, { force: false });
      return true;
    } catch {
      return false;
    }
  }

  private async saveSession(session: AgentSession): Promise<AgentSession> {
    const updated: AgentSession = {
      ...session,
      updatedAt: new Date().toISOString(),
    };
    const file = await this.sessionFilePath(updated.projectId, updated.id);
    await writeJsonAtomic(file, updated);
    return updated;
  }

  async resolveMentions(
    projectId: string,
    canvasId: string | undefined,
    content: string,
    explicitMentions: MentionItem[] = [],
    attachments: AssetRef[] = [],
  ): Promise<ResolvedMentions> {
    const contextLines: string[] = [];
    const preferredMediaModels: string[] = [];
    let textModelOverride: string | undefined;

    const project = await this.projectStore.getProject(projectId);
    const canvas = await this.projectStore.getCanvas(projectId, canvasId).catch(() => null);
    const assets = await this.projectStore.listProjectAssets(projectId).catch(() => []);
    const models = await this.providers.listModels().catch(() => []);

    const collectedMentions: MentionItem[] = [...explicitMentions];
    const seenKeys = new Set(collectedMentions.map((m) => `${m.kind}:${m.id}`));

    // Parse inline @model:xxx, @node:xxx, @asset:xxx, @file:xxx tokens.
    const tokenRegex = /@(model|node|asset|file):([^\s,，。；;]+)/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(content)) !== null) {
      const kind = match[1] as MentionItem['kind'];
      const id = match[2];
      const key = `${kind}:${id}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        collectedMentions.push({ kind, id, label: id, value: match[0] });
      }
    }

    for (const item of collectedMentions) {
      if (item.kind === 'model') {
        const resolvedId = resolveModelAlias(item.id);
        const desc = models.find((m) => m.id === resolvedId || m.id === item.id);
        if (desc) {
          if (desc.modality === 'text' && !textModelOverride) {
            textModelOverride = desc.id;
          } else {
            preferredMediaModels.push(`${desc.id} (${desc.modality}, ${desc.priceLabel || desc.costTier})`);
          }
          contextLines.push(
            `[@model:${desc.id}] ${desc.displayName} (${desc.modality}, provider=${desc.providerId}, ${desc.priceLabel ?? desc.costTier}): ${desc.description ?? ''}`,
          );
        } else {
          preferredMediaModels.push(resolvedId);
          contextLines.push(`[@model:${resolvedId}] Requested model "${resolvedId}"`);
        }
      } else if (item.kind === 'node' && canvas) {
        const node = canvas.nodes.find((n) => n.id === item.id || n.data.label === item.id);
        if (node) {
          contextLines.push(
            `[@node:${node.id}] type=${node.type}, label="${node.data.label}", status=${node.data.status}, model=${node.data.model ?? 'default'}, prompt=${JSON.stringify(node.data.prompt ?? '')}, outputs=${JSON.stringify(node.data.outputAssets?.map((a) => a.relativePath) ?? [])}`,
          );
        }
      } else if (item.kind === 'asset') {
        const asset = assets.find((a) => a.id === item.id || a.relativePath === item.id || a.name === item.id);
        if (asset) {
          const abs = path.join(project.rootDir, asset.relativePath);
          contextLines.push(
            `[@asset:${asset.id}] name="${asset.name}", kind=${asset.kind}, category=${asset.category ?? ''}, role=${asset.role ?? ''}, relativePath="${asset.relativePath}", absPath="${abs}"`,
          );
        }
      } else if (item.kind === 'file') {
        const candidatePath = path.isAbsolute(item.id) ? item.id : path.join(project.rootDir, item.id);
        try {
          const info = await stat(candidatePath);
          if (info.isFile() && info.size <= 64 * 1024 && /\.(txt|md|json|srt|vtt|csv|ts|js)$/i.test(candidatePath)) {
            const text = await readFile(candidatePath, 'utf8');
            contextLines.push(`[@file:${item.id}] (${candidatePath}):\n${text.slice(0, 4000)}`);
          } else {
            contextLines.push(`[@file:${item.id}] (${candidatePath}, size=${info.size} bytes)`);
          }
        } catch {
          contextLines.push(`[@file:${item.id}] (file referenced: ${item.id})`);
        }
      }
    }

    for (const att of attachments) {
      const abs = path.join(project.rootDir, att.relativePath);
      contextLines.push(
        `[Attachment] name="${att.name}", kind=${att.kind}, mime=${att.mimeType ?? ''}, relativePath="${att.relativePath}", absPath="${abs}"`,
      );
    }

    return { contextLines, textModelOverride, preferredMediaModels };
  }

  async sendMessage(
    projectId: string,
    sessionId: string,
    input: SendAgentMessageInput,
  ): Promise<AgentSession> {
    let session = await this.getSession(projectId, sessionId);
    if (!session) {
      session = await this.createSession(projectId, {
        id: sessionId,
        agentId: input.agentId,
        modelId: input.modelId,
        mode: input.mode,
        canvasId: input.canvasId,
      });
    }

    if (input.agentId) session.agentId = input.agentId;
    if (input.modelId) session.modelId = input.modelId;
    if (input.mode) session.mode = input.mode;
    if (input.canvasId) session.canvasId = input.canvasId;

    const userMsg: AgentMessage = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      role: 'user',
      content: input.content,
      createdAt: new Date().toISOString(),
      mentions: input.mentions,
      attachments: input.attachments,
    };

    const assistantMsg: AgentMessage = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      agentId: session.agentId,
      modelId: session.modelId,
      toolCalls: [],
      streaming: true,
    };

    session.messages.push(userMsg, assistantMsg);
    if (session.messages.length === 2 && session.title === '新创作会话') {
      session.title = input.content.trim().slice(0, 32) || '新创作会话';
    }
    session = await this.saveSession(session);

    try {
      const resolved = await this.resolveMentions(
        projectId,
        session.canvasId,
        input.content,
        input.mentions,
        input.attachments,
      );

      if (session.agentId === NATIVE_AGENT_ID || !session.agentId) {
        await this.runNativeTurn(session, assistantMsg, resolved, input.signal);
      } else {
        await this.runLocalCliTurn(
          session,
          assistantMsg,
          resolved,
          input.mcpUrl ?? this.defaultMcpUrl,
          input.signal,
        );
      }

      assistantMsg.streaming = false;
      session = await this.saveSession(session);

      emitEvent({
        type: 'agent:done',
        projectId: session.projectId,
        canvasId: session.canvasId,
        sessionId: session.id,
        payload: { messageId: assistantMsg.id, message: assistantMsg },
      });
      return session;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      assistantMsg.streaming = false;
      assistantMsg.content = assistantMsg.content
        ? `${assistantMsg.content}\n\n[Error] ${errMsg}`
        : `执行失败：${errMsg}`;
      session = await this.saveSession(session);

      emitEvent({
        type: 'agent:error',
        projectId: session.projectId,
        canvasId: session.canvasId,
        sessionId: session.id,
        payload: { messageId: assistantMsg.id, error: errMsg },
      });
      throw error;
    }
  }

  private async executeNativeTool(
    session: AgentSession,
    name: string,
    rawArgs: Record<string, unknown>,
  ): Promise<unknown> {
    const projectId = session.projectId;
    const canvasId = session.canvasId;

    if (session.mode === 'plan' && !['list_models', 'get_canvas', 'list_assets'].includes(name)) {
      return { error: `Mode is "plan" (read-only). Tool "${name}" is disabled.` };
    }
    if (session.mode === 'canvas-only' && ['run_node', 'run_workflow', 'stitch_video'].includes(name)) {
      return { error: `Mode is "canvas-only". Execution tool "${name}" is skipped.` };
    }

    switch (name) {
      case 'list_models': {
        const models = await this.providers.listModels({
          modality: rawArgs.modality as any,
          query: typeof rawArgs.query === 'string' ? rawArgs.query : undefined,
        });
        return models.slice(0, 30).map((m) => ({
          id: m.id,
          displayName: m.displayName,
          modality: m.modality,
          providerId: m.providerId,
          costTier: m.costTier,
          priceLabel: m.priceLabel,
          categories: m.categories,
        }));
      }

      case 'get_canvas': {
        const canvas = await this.projectStore.getCanvas(
          projectId,
          typeof rawArgs.canvasId === 'string' ? rawArgs.canvasId : canvasId,
        );
        return {
          id: canvas.id,
          name: canvas.name,
          nodes: canvas.nodes.map(summarizeNode),
          edges: canvas.edges,
        };
      }

      case 'add_node': {
        const res = await this.projectStore.addNode(projectId, canvasId, {
          type: rawArgs.type as NodeType,
          position: rawArgs.position as { x: number; y: number } | undefined,
          data: {
            ...(typeof rawArgs.label === 'string' ? { label: rawArgs.label } : {}),
            ...(typeof rawArgs.prompt === 'string' ? { prompt: rawArgs.prompt } : {}),
            ...(typeof rawArgs.dialogueText === 'string' ? { dialogueText: rawArgs.dialogueText } : {}),
            ...(typeof rawArgs.model === 'string' ? { model: rawArgs.model } : {}),
            ...(typeof rawArgs.aspectRatio === 'string' ? { aspectRatio: rawArgs.aspectRatio as AspectRatio } : {}),
            ...(typeof rawArgs.resolution === 'string' ? { resolution: rawArgs.resolution as any } : {}),
            ...(typeof rawArgs.durationSec === 'number' ? { durationSec: rawArgs.durationSec } : {}),
            ...(typeof rawArgs.voiceId === 'string' ? { voiceId: rawArgs.voiceId } : {}),
          },
        });
        emitEvent({ type: 'canvas:updated', projectId, canvasId: res.canvas.id, payload: { canvas: res.canvas } });
        return { addedNode: summarizeNode(res.node), canvasId: res.canvas.id };
      }

      case 'update_node': {
        const res = await this.projectStore.updateNode(projectId, canvasId, String(rawArgs.nodeId), {
          data: {
            ...(typeof rawArgs.label === 'string' ? { label: rawArgs.label } : {}),
            ...(typeof rawArgs.prompt === 'string' ? { prompt: rawArgs.prompt } : {}),
            ...(typeof rawArgs.dialogueText === 'string' ? { dialogueText: rawArgs.dialogueText } : {}),
            ...(typeof rawArgs.model === 'string' ? { model: rawArgs.model } : {}),
            ...(typeof rawArgs.aspectRatio === 'string' ? { aspectRatio: rawArgs.aspectRatio as AspectRatio } : {}),
            ...(typeof rawArgs.resolution === 'string' ? { resolution: rawArgs.resolution as any } : {}),
            ...(typeof rawArgs.durationSec === 'number' ? { durationSec: rawArgs.durationSec } : {}),
            ...(typeof rawArgs.voiceId === 'string' ? { voiceId: rawArgs.voiceId } : {}),
          },
        });
        emitEvent({ type: 'canvas:updated', projectId, canvasId: res.canvas.id, payload: { canvas: res.canvas } });
        return { updatedNode: summarizeNode(res.node) };
      }

      case 'connect_nodes': {
        const res = await this.projectStore.connectNodes(projectId, canvasId, {
          source: String(rawArgs.source),
          target: String(rawArgs.target),
          sourceHandle: typeof rawArgs.sourceHandle === 'string' ? rawArgs.sourceHandle : undefined,
          targetHandle: typeof rawArgs.targetHandle === 'string' ? rawArgs.targetHandle : undefined,
          label: typeof rawArgs.label === 'string' ? rawArgs.label : undefined,
        });
        emitEvent({ type: 'canvas:updated', projectId, canvasId: res.canvas.id, payload: { canvas: res.canvas } });
        return { edge: res.edge };
      }

      case 'batch_build_workflow': {
        const nodesInput = Array.isArray(rawArgs.nodes) ? (rawArgs.nodes as Record<string, any>[]) : [];
        const edgesInput = Array.isArray(rawArgs.edges) ? (rawArgs.edges as Record<string, any>[]) : [];
        const refMap = new Map<string, string>();
        let latestCanvas: CanvasDocument | null = null;
        const createdIds: string[] = [];

        for (let i = 0; i < nodesInput.length; i++) {
          const item = nodesInput[i];
          const res = await this.projectStore.addNode(projectId, canvasId, {
            type: item.type as NodeType,
            position: item.position ?? { x: 100 + (i % 4) * 320, y: 100 + Math.floor(i / 4) * 260 },
            data: {
              label: item.label || item.type,
              ...(item.prompt ? { prompt: item.prompt } : {}),
              ...(item.dialogueText ? { dialogueText: item.dialogueText } : {}),
              ...(item.model ? { model: item.model } : {}),
              ...(item.aspectRatio ? { aspectRatio: item.aspectRatio } : {}),
              ...(item.resolution ? { resolution: item.resolution } : {}),
              ...(item.durationSec ? { durationSec: item.durationSec } : {}),
              ...(item.voiceId ? { voiceId: item.voiceId } : {}),
            },
          });
          latestCanvas = res.canvas;
          createdIds.push(res.node.id);
          if (typeof item.refId === 'string' && item.refId) {
            refMap.set(item.refId, res.node.id);
          }
        }

        const createdEdges: string[] = [];
        for (const edge of edgesInput) {
          const src = refMap.get(String(edge.source)) ?? String(edge.source);
          const tgt = refMap.get(String(edge.target)) ?? String(edge.target);
          const res = await this.projectStore.connectNodes(projectId, canvasId, {
            source: src,
            target: tgt,
            sourceHandle: typeof edge.sourceHandle === 'string' ? edge.sourceHandle : undefined,
            targetHandle: typeof edge.targetHandle === 'string' ? edge.targetHandle : undefined,
            label: typeof edge.label === 'string' ? edge.label : undefined,
          });
          latestCanvas = res.canvas;
          createdEdges.push(res.edge.id);
        }

        if (latestCanvas) {
          emitEvent({ type: 'canvas:updated', projectId, canvasId: latestCanvas.id, payload: { canvas: latestCanvas } });
        }
        return {
          createdNodeIds: createdIds,
          refIdMap: Object.fromEntries(refMap.entries()),
          createdEdges,
        };
      }

      case 'run_node': {
        if (!this.executor) {
          return { error: 'WorkflowExecutor is not attached to AgentRuntime.' };
        }
        const res = await this.executor.runNode(projectId, canvasId, String(rawArgs.nodeId));
        return {
          node: summarizeNode(res.node),
          jobStatus: res.job.status,
          costUsd: res.node.data.lastCostUsd ?? 0,
        };
      }

      case 'run_workflow': {
        if (!this.executor) {
          return { error: 'WorkflowExecutor is not attached to AgentRuntime.' };
        }
        const res = await this.executor.runWorkflow(projectId, canvasId, {
          nodeIds: Array.isArray(rawArgs.nodeIds) ? rawArgs.nodeIds.map(String) : undefined,
          concurrency: typeof rawArgs.concurrency === 'number' ? rawArgs.concurrency : undefined,
        });
        return {
          jobId: res.job.id,
          status: res.job.status,
          totalCostUsd: res.job.totalCostUsd,
          nodeCount: res.canvas.nodes.length,
        };
      }

      case 'stitch_video': {
        const project = await this.projectStore.getProject(projectId);
        const allAssets = await this.projectStore.listProjectAssets(projectId);
        const clipPaths = Array.isArray(rawArgs.clipPaths) && rawArgs.clipPaths.length
          ? rawArgs.clipPaths.map(String)
          : allAssets.filter((a) => a.kind === 'video' && a.category !== 'final').map((a) => a.relativePath);
        if (!clipPaths.length) {
          return { error: 'No video clips found in project to stitch.' };
        }
        const audioPaths = Array.isArray(rawArgs.audioPaths)
          ? rawArgs.audioPaths.map(String)
          : allAssets.filter((a) => a.kind === 'audio').map((a) => a.relativePath);

        const resolvedClips = await Promise.all(
          clipPaths.map(async (p) => ({
            path: path.isAbsolute(p) ? p : await this.projectStore.resolveAssetAbsolutePath(projectId, p),
          })),
        );
        const resolvedAudio = await Promise.all(
          audioPaths.map(async (p) => ({
            path: path.isAbsolute(p) ? p : await this.projectStore.resolveAssetAbsolutePath(projectId, p),
            role: 'voiceover' as const,
          })),
        );

        const aspect = (typeof rawArgs.aspectRatio === 'string' ? rawArgs.aspectRatio : project.aspectRatio) as AspectRatio;
        const dims = dimensionsForAspectRatio(aspect);
        const outName = typeof rawArgs.outputFilename === 'string' && rawArgs.outputFilename.trim()
          ? rawArgs.outputFilename.trim()
          : `final-${Date.now()}.mp4`;
        const outAbs = path.join(project.rootDir, 'assets', 'videos', outName);

        const stitched = await ffmpegMedia.stitchClips({
          clips: resolvedClips,
          audioTracks: resolvedAudio,
          outputPath: outAbs,
          width: dims.width,
          height: dims.height,
        });
        const saved = await this.projectStore.registerExistingAsset(projectId, path.relative(project.rootDir, stitched.outputPath), {
          kind: 'video',
          category: 'final',
          role: 'final',
          width: stitched.width,
          height: stitched.height,
          durationSec: stitched.durationSec,
          source: 'generated',
        });
        emitEvent({ type: 'assets:updated', projectId, payload: { asset: saved } });
        return { asset: saved, durationSec: stitched.durationSec, width: stitched.width, height: stitched.height };
      }

      case 'list_assets': {
        const assets = await this.projectStore.listProjectAssets(
          projectId,
          typeof rawArgs.category === 'string' ? { category: rawArgs.category as AssetCategory } : undefined,
        );
        return assets.map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          category: a.category,
          role: a.role,
          relativePath: a.relativePath,
          durationSec: a.durationSec,
        }));
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  }

  private async runNativeTurn(
    session: AgentSession,
    assistantMsg: AgentMessage,
    resolved: ResolvedMentions,
    signal?: AbortSignal,
  ): Promise<void> {
    const project = await this.projectStore.getProject(session.projectId);
    const canvas = await this.projectStore.getCanvas(session.projectId, session.canvasId);
    const targetModel = resolved.textModelOverride || session.modelId || DEFAULT_MODEL_BY_MODALITY.text;
    assistantMsg.modelId = targetModel;

    const systemPrompt = [
      'You are OpenTV Studio Agent, an AI film/short-drama/motion-comic director and workflow architect.',
      `Active Project: "${project.name}" (id=${project.id}, kind=${project.kind}, aspectRatio=${project.aspectRatio}, rootDir=${project.rootDir}).`,
      `Active Canvas: "${canvas.name}" (id=${canvas.id}, nodes=${canvas.nodes.length}, edges=${canvas.edges.length}).`,
      `Execution Mode: ${session.mode}.`,
      'Default low-cost high-efficiency models: Text=`deepseek-ai/deepseek-v4.1-flash`, Image=`google/nano-banana-3/text-to-image` (or `openai/gpt-image-2.5-flare/text-to-image`), Video=`minimax/h3-developer/image-to-video` ($0.015/s) or `alibaba/happywan/image-to-video`, Audio=`google/gemini-2.5-flash-tts`.',
      resolved.preferredMediaModels.length
        ? `User @mentioned media models (prefer using these): ${resolved.preferredMediaModels.join(', ')}`
        : '',
      resolved.contextLines.length ? `Referenced Context:\n${resolved.contextLines.join('\n')}` : '',
      'When asked to create or modify workflows, call the provided canvas tools (`batch_build_workflow`, `add_node`, `connect_nodes`, `run_node`, `run_workflow`, `stitch_video`, etc.) directly, then report concise results in the user language.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const history: ChatMessage[] = [{ role: 'system', content: systemPrompt }];
    const recent = session.messages.slice(-16, -1);
    for (const msg of recent) {
      if (msg.role === 'user' || msg.role === 'assistant') {
        history.push({ role: msg.role, content: msg.content });
      }
    }

    const maxSteps = 10;
    for (let step = 0; step < maxSteps; step++) {
      let stepText = '';
      const llmRes = await this.providers.generateText({
        model: targetModel,
        messages: history,
        tools: NATIVE_AGENT_TOOLS,
        stream: true,
        signal,
        onDelta: (delta) => {
          stepText += delta;
          assistantMsg.content += delta;
          emitEvent({
            type: 'agent:delta',
            projectId: session.projectId,
            canvasId: session.canvasId,
            sessionId: session.id,
            payload: { messageId: assistantMsg.id, delta },
          });
        },
      });

      if (!stepText && llmRes.content) {
        assistantMsg.content += llmRes.content;
        emitEvent({
          type: 'agent:delta',
          projectId: session.projectId,
          canvasId: session.canvasId,
          sessionId: session.id,
          payload: { messageId: assistantMsg.id, delta: llmRes.content },
        });
      }

      if (!llmRes.toolCalls.length) {
        break;
      }

      history.push({
        role: 'assistant',
        content: llmRes.content || null,
        tool_calls: llmRes.toolCalls,
      });

      for (const tc of llmRes.toolCalls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          parsedArgs = {};
        }

        const toolRecord: AgentToolCall = {
          id: tc.id,
          name: tc.function.name,
          arguments: parsedArgs,
          status: 'running',
        };
        assistantMsg.toolCalls = [...(assistantMsg.toolCalls ?? []), toolRecord];
        emitEvent({
          type: 'agent:tool',
          projectId: session.projectId,
          canvasId: session.canvasId,
          sessionId: session.id,
          payload: { messageId: assistantMsg.id, toolCall: toolRecord },
        });

        let toolResult: unknown;
        try {
          toolResult = await this.executeNativeTool(session, tc.function.name, parsedArgs);
          toolRecord.status = 'completed';
          toolRecord.resultSummary = JSON.stringify(toolResult).slice(0, 400);
        } catch (err) {
          const errStr = err instanceof Error ? err.message : String(err);
          toolRecord.status = 'error';
          toolRecord.error = errStr;
          toolResult = { error: errStr };
        }

        emitEvent({
          type: 'agent:tool',
          projectId: session.projectId,
          canvasId: session.canvasId,
          sessionId: session.id,
          payload: { messageId: assistantMsg.id, toolCall: toolRecord },
        });
        await this.saveSession(session);

        history.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: tc.function.name,
          content: JSON.stringify(toolResult),
        });
      }
    }
  }

  private async runLocalCliTurn(
    session: AgentSession,
    assistantMsg: AgentMessage,
    resolved: ResolvedMentions,
    mcpUrl: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const project = await this.projectStore.getProject(session.projectId);
    const agents = await discoverLocalAgents({ refresh: false });
    const agentInfo = agents.find((a) => a.id === session.agentId);
    const bin =
      (await resolveDiscoveredAgentBinary(session.agentId)) ??
      (agentInfo ? await resolveCliBinary(agentInfo.bin) : await resolveCliBinary(session.agentId));

    if (!bin) {
      throw new Error(`Local CLI agent "${session.agentId}" is not installed on this machine.`);
    }

    const latestUserMsg = session.messages[session.messages.length - 2]?.content ?? '';
    const instructions = [
      `You are operating inside OpenTV project "${project.name}" (id=${project.id}, rootDir=${project.rootDir}, activeCanvasId=${session.canvasId ?? project.activeCanvasId}).`,
      `Project files: project.json, canvases/*.canvas.json, assets/{characters,images,videos,audio,scripts}/*, sessions/*.json.`,
      `OpenTV MCP Server URL: ${mcpUrl} (you can inspect or mutate canvases, run nodes, and stitch video via OpenTV MCP tools or directly edit the project files cleanly).`,
      resolved.preferredMediaModels.length
        ? `Preferred @mentioned models: ${resolved.preferredMediaModels.join(', ')}`
        : '',
      resolved.contextLines.length ? `Context:\n${resolved.contextLines.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const fullPrompt = `${instructions}\n\nUser request:\n${latestUserMsg}`;
    const requestedModel = session.modelId && session.modelId !== 'default' && !session.modelId.includes('/')
      ? session.modelId
      : undefined;

    let args: string[];
    let stdinPayload: string | undefined;

    if (session.agentId === 'codex') {
      const codexModel =
        requestedModel && (!agentInfo?.models.length || agentInfo.models.includes(requestedModel))
          ? requestedModel
          : agentInfo?.models[0] || 'gpt-6.2-astra';
      args = [
        'exec',
        '--json',
        '--ephemeral',
        '--skip-git-repo-check',
        ...(session.mode === 'auto'
          ? ['--dangerously-bypass-approvals-and-sandbox']
          : ['-s', session.mode === 'plan' ? 'read-only' : 'workspace-write', '-c', 'approval_policy="never"']),
        ...(mcpUrl ? ['-c', `mcp_servers.opentv.url=${JSON.stringify(mcpUrl)}`] : []),
        '-C',
        project.rootDir,
        '-m',
        codexModel,
        '-',
      ];
      stdinPayload = fullPrompt;
    } else if (session.agentId === 'agy' || session.agentId === 'antigravity') {
      const agyModel =
        requestedModel && (!agentInfo?.models.length || agentInfo.models.includes(requestedModel))
          ? requestedModel
          : undefined;
      args = [
        '--output-format',
        'stream-json',
        '--input-format',
        'stream-json',
        '--mode',
        session.mode === 'plan' ? 'plan' : 'auto',
        ...(session.mode === 'auto' ? ['--dangerously-skip-permissions'] : []),
        ...(agyModel ? ['--model', agyModel] : []),
      ];
      stdinPayload = JSON.stringify({ event: 'user', message: { content: fullPrompt } }) + '\n';
    } else if (session.agentId === 'claude') {
      const claudeModel =
        requestedModel && (!agentInfo?.models.length || agentInfo.models.includes(requestedModel))
          ? requestedModel
          : undefined;
      args = [
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        ...(session.mode === 'auto' ? ['--permission-mode', 'bypassPermissions'] : []),
        ...(claudeModel ? ['--model', claudeModel] : []),
        '--append-system-prompt',
        instructions,
        latestUserMsg,
      ];
    } else if (session.agentId === 'dsh') {
      const dshModel =
        requestedModel && (!agentInfo?.models.length || agentInfo.models.includes(requestedModel))
          ? requestedModel
          : agentInfo?.models[0] || 'deepseek-v4.1-flash-1214';
      args = buildDshHeadlessArgs({
        prompt: fullPrompt,
        model: dshModel,
        mode: session.mode,
        mcpUrl,
        cwd: project.rootDir,
      });
    } else if (agentInfo?.argsTemplate?.length) {
      args = agentInfo.argsTemplate.map((t) =>
        t.replaceAll('{prompt}', fullPrompt).replaceAll('{cwd}', project.rootDir),
      );
    } else {
      args = [fullPrompt];
    }

    const emitDelta = (delta: string) => {
      if (!delta) return;
      assistantMsg.content += delta;
      emitEvent({
        type: 'agent:delta',
        projectId: session.projectId,
        canvasId: session.canvasId,
        sessionId: session.id,
        payload: { messageId: assistantMsg.id, delta },
      });
    };

    const upsertTool = (toolCall: AgentToolCall) => {
      const list = assistantMsg.toolCalls ?? [];
      const idx = list.findIndex((t) => t.id === toolCall.id);
      if (idx >= 0) list[idx] = toolCall;
      else list.push(toolCall);
      assistantMsg.toolCalls = list;
      emitEvent({
        type: 'agent:tool',
        projectId: session.projectId,
        canvasId: session.canvasId,
        sessionId: session.id,
        payload: { messageId: assistantMsg.id, toolCall },
      });
    };

    await new Promise<void>((resolve, reject) => {
      const child = spawn(bin, args, {
        cwd: project.rootDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });

      let buffer = '';
      let stderr = '';
      let lastCliError = '';
      let settled = false;

      const onAbort = () => {
        try {
          child.kill('SIGTERM');
        } catch {
          /* ignore */
        }
        if (!settled) {
          settled = true;
          reject(new Error('Local agent run cancelled'));
        }
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const timeout = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {
          /* ignore */
        }
        if (!settled) {
          settled = true;
          reject(new Error(`Local agent "${session.agentId}" timed out after 10 minutes`));
        }
      }, 10 * 60_000);
      timeout.unref();

      const processLine = (line: string) => {
        if (session.agentId === 'dsh') {
          const parsed = parseDshOutputLine(line);
          if (parsed.kind === 'delta' && parsed.text) {
            emitDelta(parsed.text);
          } else if (parsed.kind === 'tool' && parsed.toolCall) {
            upsertTool(parsed.toolCall);
          } else if (parsed.kind === 'error' && parsed.text) {
            lastCliError = parsed.text;
          }
          return;
        }
        const trimmed = line.trim();
        if (!trimmed) return;
        let ev: any;
        try {
          ev = JSON.parse(trimmed);
        } catch {
          if (session.agentId !== 'codex' && session.agentId !== 'agy' && session.agentId !== 'claude') {
            emitDelta(`${trimmed}\n`);
          }
          return;
        }

        // Codex exec --json events
        if (ev.type === 'turn.failed' || (ev.type === 'error' && typeof ev.message === 'string')) {
          const msg = ev.error?.message || ev.message;
          if (typeof msg === 'string' && msg.trim()) {
            lastCliError = msg.trim();
          }
          return;
        }
        if (ev.type === 'item.completed' && ev.item) {
          const item = ev.item;
          if (item.type === 'agent_message' && typeof item.text === 'string') {
            emitDelta(assistantMsg.content ? `\n${item.text}` : item.text);
          } else if (item.type === 'command_execution' || item.type === 'mcp_tool_call' || item.type === 'file_change') {
            upsertTool({
              id: String(item.id || randomUUID()),
              name: String(item.tool || item.name || item.type),
              arguments: item.arguments ?? (item.command ? { command: item.command } : {}),
              status: item.status === 'failed' || item.exit_code ? 'error' : 'completed',
              resultSummary: typeof item.aggregated_output === 'string' ? item.aggregated_output.slice(0, 300) : undefined,
            });
          }
          return;
        }
        if (ev.type === 'item.started' && ev.item && ev.item.type !== 'agent_message') {
          upsertTool({
            id: String(ev.item.id || randomUUID()),
            name: String(ev.item.tool || ev.item.name || ev.item.type),
            arguments: ev.item.arguments ?? (ev.item.command ? { command: ev.item.command } : {}),
            status: 'running',
          });
          return;
        }

        // Antigravity (agy) stream-json events
        if (ev.event === 'step_update' && ev.step_update) {
          const s = ev.step_update;
          if (s.step_type === 'agent_response' && typeof s.text_delta === 'string') {
            emitDelta(s.text_delta);
          } else if (s.step_type === 'tool') {
            upsertTool({
              id: `agy-step-${s.step_index ?? 0}`,
              name: String(s.tool_name || s.tool_info?.name || 'tool'),
              arguments: (s.tool_info?.parameters as Record<string, unknown>) ?? {},
              status: s.state === 'DONE' ? 'completed' : s.state === 'ERROR' ? 'error' : 'running',
              resultSummary: typeof s.tool_info?.output === 'string' ? s.tool_info.output.slice(0, 300) : undefined,
            });
          }
          return;
        }
        if (ev.event === 'result' && ev.result && !assistantMsg.content && typeof ev.result.response === 'string') {
          emitDelta(ev.result.response);
          return;
        }

        // Claude stream-json events
        if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
          for (const block of ev.message.content) {
            if (block?.type === 'text' && typeof block.text === 'string') {
              emitDelta(block.text);
            } else if (block?.type === 'tool_use') {
              upsertTool({
                id: String(block.id || randomUUID()),
                name: String(block.name || 'tool'),
                arguments: (block.input as Record<string, unknown>) ?? {},
                status: 'completed',
              });
            }
          }
          return;
        }
        if (ev.type === 'result' && !assistantMsg.content && typeof ev.result === 'string') {
          emitDelta(ev.result);
        }
      };

      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        buffer += chunk;
        let idx: number;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          processLine(line);
        }
      });

      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-4000);
      });

      child.once('error', (err) => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      child.once('close', (code) => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
        if (buffer.trim()) processLine(buffer);
        if (settled) return;
        settled = true;
        if (code !== 0 && !assistantMsg.content.trim()) {
          reject(new Error(lastCliError || stderr.trim() || `${session.agentId} exited with code ${code ?? 'unknown'}`));
        } else {
          resolve();
        }
      });

      child.stdin?.on('error', () => {});
      if (stdinPayload !== undefined) {
        child.stdin?.end(stdinPayload);
      } else {
        child.stdin?.end();
      }
    });

    // Refresh canvas state in case the local CLI agent modified project files or called MCP.
    const refreshedCanvas = await this.projectStore.getCanvas(session.projectId, session.canvasId).catch(() => null);
    if (refreshedCanvas) {
      emitEvent({
        type: 'canvas:updated',
        projectId: session.projectId,
        canvasId: refreshedCanvas.id,
        payload: { canvas: refreshedCanvas },
      });
    }
  }
}
