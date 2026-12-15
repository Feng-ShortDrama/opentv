import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import { z } from 'zod';
import type {
  AspectRatio,
  AssetCategory,
  AssetKind,
  CanvasDocument,
  CanvasEdge,
  CanvasNode,
  CanvasNodeData,
  ModelModality,
  NodeType,
  ProjectMetadata,
} from '../../shared/types.ts';
import { emitEvent } from '../events.ts';
import { ffmpegMedia } from '../media/ffmpeg.ts';
import {
  buildScultaAsset,
  getScultaStatus,
  renderScultaGlbView,
  SCULTA_PRESETS,
} from '../media/sculta.ts';
import { exportProjectZip } from '../projects/archive.ts';
import { extractProjectEntities } from '../projects/entities.ts';
import { ProjectStore, sanitizeFilename, sanitizeId } from '../projects/store.ts';
import { TemplateStore } from '../projects/templates.ts';
import { runLocalH3Doctor } from '../providers/local-video.ts';
import {
  createWorkflowProviderAdapter,
  getProviderService,
  ProviderService,
} from '../providers/store.ts';
import { WorkflowExecutor } from '../workflows/executor.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

export interface McpSessionState {
  currentProjectId?: string;
  currentCanvasId?: string;
}

export interface McpDeps {
  projectStore: ProjectStore;
  providers: ProviderService;
  executor: WorkflowExecutor;
  templateStore?: TemplateStore;
  state?: McpSessionState;
}

export function createDefaultMcpDeps(options: {
  projectsRoot?: string;
  configPath?: string;
  templatesPath?: string;
} = {}): McpDeps {
  const projectStore = new ProjectStore(options.projectsRoot);
  const providers = options.configPath
    ? new ProviderService(options.configPath)
    : getProviderService();
  const executor = new WorkflowExecutor(
    projectStore,
    createWorkflowProviderAdapter(providers),
  );
  const templateStore = new TemplateStore(options.templatesPath);
  return {
    projectStore,
    providers,
    executor,
    templateStore,
    state: {},
  };
}

export interface McpToolResultPayload {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputShape: Record<string, z.ZodTypeAny>;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  handler: (args: Record<string, any>, deps: McpDeps) => Promise<Record<string, unknown>>;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: string;
  read: (deps: McpDeps) => Promise<string>;
}

const NODE_TYPE_ENUM = z.enum([
  'text',
  'script',
  'image',
  'video',
  'director',
  'editor',
  'audio',
  'stage3d',
]);

const ASPECT_RATIO_ENUM = z.enum(['auto', '9:16', '16:9', '1:1', '4:3', '3:4']);
const RESOLUTION_ENUM = z.enum(['480p', '720p', '1080p', '2k', '4k']);

const STYLE_PRESETS_SCHEMA = z
  .object({
    styleId: z.string().optional(),
    paletteId: z.string().optional(),
    compositionId: z.string().optional(),
    rhythmId: z.string().optional(),
    cameraId: z.string().optional(),
    characterIds: z.array(z.string()).optional(),
  })
  .optional();

function rememberCurrent(deps: McpDeps, projectId: string, canvasId?: string): void {
  if (!deps.state) deps.state = {};
  deps.state.currentProjectId = projectId;
  if (canvasId) deps.state.currentCanvasId = canvasId;
}

function defaultLabelForType(type: NodeType): string {
  switch (type) {
    case 'text':
      return '文本提示';
    case 'script':
      return '分镜脚本';
    case 'director':
      return 'AI 导演';
    case 'image':
      return '图片生成';
    case 'video':
      return '视频生成';
    case 'audio':
      return '音频配音';
    case 'editor':
      return '视频剪辑合成';
    case 'stage3d':
      return '3D 虚拟片场';
  }
}

function resolveDefaultDimensions(aspectRatio: AspectRatio | undefined): {
  width: number;
  height: number;
} {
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

async function readSkillMarkdown(skillSlug: string): Promise<string> {
  const skillPath = path.join(REPO_ROOT, 'skills', skillSlug, 'SKILL.md');
  if (!existsSync(skillPath)) {
    throw new Error(`Skill file not found: ${skillPath}`);
  }
  return readFile(skillPath, 'utf8');
}

export const OPENTV_MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'opentv://skills/director',
    name: 'opentv-director',
    title: 'OpenTV Director Playbook',
    description: 'How coding agents operate an OpenTV local folder & MCP tools to build infinite-canvas video workflows.',
    mimeType: 'text/markdown',
    read: () => readSkillMarkdown('opentv-director'),
  },
  {
    uri: 'opentv://skills/short-drama',
    name: 'opentv-short-drama',
    title: 'OpenTV Short Drama Playbook',
    description: 'End-to-end 9:16 vertical short drama production playbook (script -> keyframes -> H3/HappyWan -> TTS/BGM -> FFmpeg).',
    mimeType: 'text/markdown',
    read: () => readSkillMarkdown('opentv-short-drama'),
  },
  {
    uri: 'opentv://skills/comic-drama',
    name: 'opentv-comic-drama',
    title: 'OpenTV Motion Comic Playbook',
    description: 'End-to-end motion comic (漫剧) production playbook (novel -> character sheet -> panels -> motion video -> FFmpeg).',
    mimeType: 'text/markdown',
    read: () => readSkillMarkdown('opentv-comic-drama'),
  },
  {
    uri: 'opentv://skills/sculta-3d',
    name: 'opentv-3d-sculta',
    title: 'OpenTV 3D Blocking with Sculta (Pure-Rust 3D Engine)',
    description: 'How to model parametric 3D scenes & props with Sculta-Pipe and wire multi-view renders into HappyWan/Magi2/H3 workflows.',
    mimeType: 'text/markdown',
    read: () => readSkillMarkdown('opentv-3d-sculta'),
  },
  {
    uri: 'opentv://project/current/canvas',
    name: 'current-canvas',
    title: 'Current OpenTV Project Canvas',
    description: 'Live JSON snapshot of the active or most recently updated OpenTV project and its active canvas.',
    mimeType: 'application/json',
    read: async (deps) => {
      let projectId = deps.state?.currentProjectId;
      let project: ProjectMetadata | undefined;
      if (projectId) {
        try {
          project = await deps.projectStore.getProject(projectId);
        } catch {
          project = undefined;
        }
      }
      if (!project) {
        const projects = await deps.projectStore.listProjects();
        project = projects[0];
      }
      if (!project) {
        return JSON.stringify(
          {
            project: null,
            canvas: null,
            message: 'No OpenTV projects exist yet. Call opentv_create_project or opentv_open_project.',
          },
          null,
          2,
        );
      }
      const canvas = await deps.projectStore.getCanvas(
        project.id,
        deps.state?.currentCanvasId || project.activeCanvasId,
      );
      rememberCurrent(deps, project.id, canvas.id);
      return JSON.stringify({ project, canvas }, null, 2);
    },
  },
];

export const OPENTV_MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'opentv_list_projects',
    title: 'List Projects',
    description: 'List all local and linked OpenTV projects with metadata, active canvas ID, and total cost.',
    readOnlyHint: true,
    inputShape: {
      limit: z.number().int().positive().max(200).optional(),
    },
    handler: async (args, deps) => {
      const projects = await deps.projectStore.listProjects();
      const limited = typeof args.limit === 'number' ? projects.slice(0, args.limit) : projects;
      return {
        projects: limited,
        totalCount: projects.length,
      };
    },
  },
  {
    name: 'opentv_create_project',
    title: 'Create Project',
    description: 'Create a new OpenTV local-folder project (or initialize and link an existing local folder via rootDir).',
    inputShape: {
      name: z.string().min(1),
      kind: z.enum(['short-drama', 'comic-drama', 'video', 'custom']).optional(),
      aspectRatio: ASPECT_RATIO_ENUM.optional(),
      description: z.string().optional(),
      rootDir: z.string().optional(),
      tags: z.array(z.string()).optional(),
    },
    handler: async (args, deps) => {
      const result = args.rootDir
        ? await deps.projectStore.linkFolder(String(args.rootDir), {
            name: String(args.name),
            kind: args.kind,
            aspectRatio: args.aspectRatio,
          })
        : await deps.projectStore.createProject({
            name: String(args.name),
            description: args.description,
            kind: args.kind,
            aspectRatio: args.aspectRatio,
            tags: args.tags,
          });
      rememberCurrent(deps, result.project.id, result.canvas.id);
      emitEvent({
        type: 'project:updated',
        projectId: result.project.id,
        canvasId: result.canvas.id,
        payload: { project: result.project },
      });
      return result;
    },
  },
  {
    name: 'opentv_open_project',
    title: 'Open Project',
    description: 'Open an existing project by projectId or link an external local directory by rootDir.',
    readOnlyHint: true,
    inputShape: {
      projectId: z.string().optional(),
      rootDir: z.string().optional(),
      canvasId: z.string().optional(),
    },
    handler: async (args, deps) => {
      if (args.rootDir) {
        const result = await deps.projectStore.linkFolder(String(args.rootDir));
        const canvas = args.canvasId
          ? await deps.projectStore.getCanvas(result.project.id, String(args.canvasId))
          : result.canvas;
        rememberCurrent(deps, result.project.id, canvas.id);
        return { project: result.project, canvas };
      }
      if (!args.projectId) {
        throw new Error('Provide either projectId or rootDir to open a project');
      }
      const project = await deps.projectStore.getProject(String(args.projectId));
      const canvas = await deps.projectStore.getCanvas(project.id, args.canvasId);
      rememberCurrent(deps, project.id, canvas.id);
      return { project, canvas };
    },
  },
  {
    name: 'opentv_export_project',
    title: 'Export Project Archive',
    description: 'Export a project as a portable .opentv.zip archive including project.json, canvases, assets, and sessions.',
    readOnlyHint: true,
    inputShape: {
      projectId: z.string().min(1),
      outputPath: z.string().optional(),
    },
    handler: async (args, deps) => {
      const project = await deps.projectStore.getProject(String(args.projectId));
      const { buffer, filename } = await exportProjectZip(deps.projectStore, project.id);
      const targetPath = args.outputPath
        ? path.resolve(String(args.outputPath))
        : path.join(project.rootDir, filename);
      await mkdir(path.dirname(targetPath), { recursive: true });
      await writeFile(targetPath, buffer);
      return {
        projectId: project.id,
        filename,
        outputPath: targetPath,
        sizeBytes: buffer.length,
      };
    },
  },
  {
    name: 'opentv_list_canvases',
    title: 'List Canvases',
    description: 'List all multi-canvas tabs in an OpenTV project.',
    readOnlyHint: true,
    inputShape: {
      projectId: z.string().min(1),
    },
    handler: async (args, deps) => {
      const canvases = await deps.projectStore.listCanvases(String(args.projectId));
      return {
        projectId: String(args.projectId),
        canvases,
      };
    },
  },
  {
    name: 'opentv_create_canvas',
    title: 'Create Canvas',
    description: 'Create a new canvas tab inside an OpenTV project.',
    inputShape: {
      projectId: z.string().min(1),
      name: z.string().optional(),
      activate: z.boolean().optional(),
    },
    handler: async (args, deps) => {
      const canvas = await deps.projectStore.createCanvas(String(args.projectId), {
        name: args.name,
        activate: args.activate,
      });
      rememberCurrent(deps, canvas.projectId, canvas.id);
      emitEvent({
        type: 'canvas:updated',
        projectId: canvas.projectId,
        canvasId: canvas.id,
        payload: { canvas },
      });
      return { canvas };
    },
  },
  {
    name: 'opentv_get_canvas',
    title: 'Get Canvas',
    description: 'Get the full CanvasDocument (nodes, edges, viewport) for a project canvas.',
    readOnlyHint: true,
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
    },
    handler: async (args, deps) => {
      const canvas = await deps.projectStore.getCanvas(
        String(args.projectId),
        args.canvasId,
      );
      rememberCurrent(deps, canvas.projectId, canvas.id);
      return { canvas };
    },
  },
  {
    name: 'opentv_add_node',
    title: 'Add Canvas Node',
    description: 'Add a node (text, script, director, image, video, audio, editor) to a canvas.',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      id: z.string().optional(),
      type: NODE_TYPE_ENUM,
      position: z.object({ x: z.number(), y: z.number() }).optional(),
      label: z.string().optional(),
      prompt: z.string().optional(),
      negativePrompt: z.string().optional(),
      dialogueText: z.string().optional(),
      model: z.string().optional(),
      providerId: z.string().optional(),
      mode: z.string().optional(),
      aspectRatio: ASPECT_RATIO_ENUM.optional(),
      resolution: RESOLUTION_ENUM.optional(),
      durationSec: z.number().positive().max(60).optional(),
      generateAudio: z.boolean().optional(),
      voiceId: z.string().optional(),
      speakerVoice: z.string().optional(),
      audioTrackKind: z.enum(['voiceover', 'bgm', 'sfx']).optional(),
      seed: z.number().int().optional(),
      fps: z.number().positive().optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      autoCreateWorkflow: z.boolean().optional(),
      presets: STYLE_PRESETS_SCHEMA,
      data: z.record(z.unknown()).optional(),
    },
    handler: async (args, deps) => {
      const dataPatch: Partial<CanvasNodeData> = {
        ...(args.data ?? {}),
        ...(args.label !== undefined ? { label: args.label } : {}),
        ...(args.prompt !== undefined ? { prompt: args.prompt } : {}),
        ...(args.negativePrompt !== undefined ? { negativePrompt: args.negativePrompt } : {}),
        ...(args.dialogueText !== undefined ? { dialogueText: args.dialogueText } : {}),
        ...(args.model !== undefined ? { model: args.model } : {}),
        ...(args.providerId !== undefined ? { providerId: args.providerId } : {}),
        ...(args.mode !== undefined ? { mode: args.mode } : {}),
        ...(args.aspectRatio !== undefined ? { aspectRatio: args.aspectRatio } : {}),
        ...(args.resolution !== undefined ? { resolution: args.resolution } : {}),
        ...(args.durationSec !== undefined ? { durationSec: args.durationSec } : {}),
        ...(args.generateAudio !== undefined ? { generateAudio: args.generateAudio } : {}),
        ...(args.voiceId !== undefined ? { voiceId: args.voiceId } : {}),
        ...(args.speakerVoice !== undefined ? { speakerVoice: args.speakerVoice } : {}),
        ...(args.audioTrackKind !== undefined ? { audioTrackKind: args.audioTrackKind } : {}),
        ...(args.seed !== undefined ? { seed: args.seed } : {}),
        ...(args.fps !== undefined ? { fps: args.fps } : {}),
        ...(args.width !== undefined ? { width: args.width } : {}),
        ...(args.height !== undefined ? { height: args.height } : {}),
        ...(args.autoCreateWorkflow !== undefined ? { autoCreateWorkflow: args.autoCreateWorkflow } : {}),
        ...(args.presets !== undefined ? { presets: args.presets } : {}),
      };
      const { canvas, node } = await deps.projectStore.addNode(
        String(args.projectId),
        args.canvasId,
        {
          id: args.id,
          type: args.type as NodeType,
          position: args.position,
          data: dataPatch,
        },
      );
      rememberCurrent(deps, canvas.projectId, canvas.id);
      emitEvent({
        type: 'canvas:updated',
        projectId: canvas.projectId,
        canvasId: canvas.id,
        payload: { canvas },
      });
      return {
        node,
        canvasId: canvas.id,
        nodeCount: canvas.nodes.length,
      };
    },
  },
  {
    name: 'opentv_update_node',
    title: 'Update Canvas Node',
    description: 'Update an existing node position or data fields (prompt, model, aspectRatio, durationSec, etc.).',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      nodeId: z.string().min(1),
      position: z.object({ x: z.number(), y: z.number() }).optional(),
      label: z.string().optional(),
      prompt: z.string().optional(),
      negativePrompt: z.string().optional(),
      dialogueText: z.string().optional(),
      model: z.string().optional(),
      providerId: z.string().optional(),
      mode: z.string().optional(),
      aspectRatio: ASPECT_RATIO_ENUM.optional(),
      resolution: RESOLUTION_ENUM.optional(),
      durationSec: z.number().positive().max(60).optional(),
      generateAudio: z.boolean().optional(),
      voiceId: z.string().optional(),
      speakerVoice: z.string().optional(),
      audioTrackKind: z.enum(['voiceover', 'bgm', 'sfx']).optional(),
      presets: STYLE_PRESETS_SCHEMA,
      data: z.record(z.unknown()).optional(),
    },
    handler: async (args, deps) => {
      const dataPatch: Partial<CanvasNodeData> = {
        ...(args.data ?? {}),
        ...(args.label !== undefined ? { label: args.label } : {}),
        ...(args.prompt !== undefined ? { prompt: args.prompt } : {}),
        ...(args.negativePrompt !== undefined ? { negativePrompt: args.negativePrompt } : {}),
        ...(args.dialogueText !== undefined ? { dialogueText: args.dialogueText } : {}),
        ...(args.model !== undefined ? { model: args.model } : {}),
        ...(args.providerId !== undefined ? { providerId: args.providerId } : {}),
        ...(args.mode !== undefined ? { mode: args.mode } : {}),
        ...(args.aspectRatio !== undefined ? { aspectRatio: args.aspectRatio } : {}),
        ...(args.resolution !== undefined ? { resolution: args.resolution } : {}),
        ...(args.durationSec !== undefined ? { durationSec: args.durationSec } : {}),
        ...(args.generateAudio !== undefined ? { generateAudio: args.generateAudio } : {}),
        ...(args.voiceId !== undefined ? { voiceId: args.voiceId } : {}),
        ...(args.speakerVoice !== undefined ? { speakerVoice: args.speakerVoice } : {}),
        ...(args.audioTrackKind !== undefined ? { audioTrackKind: args.audioTrackKind } : {}),
        ...(args.presets !== undefined ? { presets: args.presets } : {}),
      };
      const { canvas, node } = await deps.projectStore.updateNode(
        String(args.projectId),
        args.canvasId,
        String(args.nodeId),
        {
          position: args.position,
          data: dataPatch,
        },
      );
      rememberCurrent(deps, canvas.projectId, canvas.id);
      emitEvent({
        type: 'node:updated',
        projectId: canvas.projectId,
        canvasId: canvas.id,
        nodeId: node.id,
        payload: { node },
      });
      emitEvent({
        type: 'canvas:updated',
        projectId: canvas.projectId,
        canvasId: canvas.id,
        payload: { canvas },
      });
      return {
        node,
        canvasId: canvas.id,
      };
    },
  },
  {
    name: 'opentv_delete_node',
    title: 'Delete Canvas Node',
    description: 'Delete a node and all edges connected to it from the canvas.',
    destructiveHint: true,
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      nodeId: z.string().min(1),
    },
    handler: async (args, deps) => {
      const canvas = await deps.projectStore.deleteNode(
        String(args.projectId),
        args.canvasId,
        String(args.nodeId),
      );
      rememberCurrent(deps, canvas.projectId, canvas.id);
      emitEvent({
        type: 'canvas:updated',
        projectId: canvas.projectId,
        canvasId: canvas.id,
        payload: { canvas },
      });
      return {
        ok: true,
        deletedNodeId: String(args.nodeId),
        canvasId: canvas.id,
        nodeCount: canvas.nodes.length,
        edgeCount: canvas.edges.length,
      };
    },
  },
  {
    name: 'opentv_connect_nodes',
    title: 'Connect Canvas Nodes',
    description: 'Connect an upstream source node to a downstream target node on the canvas.',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      source: z.string().min(1),
      target: z.string().min(1),
      sourceHandle: z.string().nullable().optional(),
      targetHandle: z.string().nullable().optional(),
      label: z.string().optional(),
    },
    handler: async (args, deps) => {
      const { canvas, edge } = await deps.projectStore.connectNodes(
        String(args.projectId),
        args.canvasId,
        {
          source: String(args.source),
          target: String(args.target),
          sourceHandle: args.sourceHandle,
          targetHandle: args.targetHandle,
          label: args.label,
        },
      );
      rememberCurrent(deps, canvas.projectId, canvas.id);
      emitEvent({
        type: 'canvas:updated',
        projectId: canvas.projectId,
        canvasId: canvas.id,
        payload: { canvas },
      });
      return {
        edge,
        canvasId: canvas.id,
        edgeCount: canvas.edges.length,
      };
    },
  },
  {
    name: 'opentv_disconnect_nodes',
    title: 'Disconnect Canvas Nodes',
    description: 'Disconnect an edge by edgeId or by (source, target) node IDs.',
    destructiveHint: true,
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      edgeId: z.string().optional(),
      source: z.string().optional(),
      target: z.string().optional(),
    },
    handler: async (args, deps) => {
      if (!args.edgeId && !(args.source && args.target)) {
        throw new Error('Provide edgeId or both source and target');
      }
      const canvas = await deps.projectStore.disconnectNodes(
        String(args.projectId),
        args.canvasId,
        {
          edgeId: args.edgeId,
          source: args.source,
          target: args.target,
        },
      );
      rememberCurrent(deps, canvas.projectId, canvas.id);
      emitEvent({
        type: 'canvas:updated',
        projectId: canvas.projectId,
        canvasId: canvas.id,
        payload: { canvas },
      });
      return {
        ok: true,
        canvasId: canvas.id,
        edgeCount: canvas.edges.length,
      };
    },
  },
  {
    name: 'opentv_batch_build_workflow',
    title: 'Batch Build Workflow',
    description: 'Atomically add/replace multiple nodes and connecting edges on a canvas in one call.',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      replaceExisting: z.boolean().optional(),
      nodes: z.array(
        z.object({
          id: z.string().optional(),
          type: NODE_TYPE_ENUM,
          position: z.object({ x: z.number(), y: z.number() }).optional(),
          label: z.string().optional(),
          prompt: z.string().optional(),
          negativePrompt: z.string().optional(),
          dialogueText: z.string().optional(),
          model: z.string().optional(),
          providerId: z.string().optional(),
          mode: z.string().optional(),
          aspectRatio: ASPECT_RATIO_ENUM.optional(),
          resolution: RESOLUTION_ENUM.optional(),
          durationSec: z.number().positive().max(60).optional(),
          generateAudio: z.boolean().optional(),
          voiceId: z.string().optional(),
          speakerVoice: z.string().optional(),
          audioTrackKind: z.enum(['voiceover', 'bgm', 'sfx']).optional(),
          seed: z.number().int().optional(),
          fps: z.number().positive().optional(),
          width: z.number().int().positive().optional(),
          height: z.number().int().positive().optional(),
          autoCreateWorkflow: z.boolean().optional(),
          presets: STYLE_PRESETS_SCHEMA,
          data: z.record(z.unknown()).optional(),
        }),
      ),
      edges: z
        .array(
          z.object({
            id: z.string().optional(),
            source: z.string().min(1),
            target: z.string().min(1),
            sourceHandle: z.string().nullable().optional(),
            targetHandle: z.string().nullable().optional(),
            label: z.string().optional(),
          }),
        )
        .optional(),
    },
    handler: async (args, deps) => {
      const projectId = String(args.projectId);
      const canvas = await deps.projectStore.getCanvas(projectId, args.canvasId);
      const baseNodes: CanvasNode[] = args.replaceExisting ? [] : [...canvas.nodes];
      const baseEdges: CanvasEdge[] = args.replaceExisting ? [] : [...canvas.edges];

      const existingIds = new Set(baseNodes.map((n) => n.id));
      const addedNodes: CanvasNode[] = [];

      for (const rawNode of args.nodes as Array<Record<string, any>>) {
        const nodeType = rawNode.type as NodeType;
        const requestedId = rawNode.id ? sanitizeId(String(rawNode.id)) : `node-${randomUUID().slice(0, 8)}`;
        const nodeId = existingIds.has(requestedId)
          ? `${requestedId}-${randomUUID().slice(0, 4)}`
          : requestedId;
        existingIds.add(nodeId);

        const idx = baseNodes.length;
        const position = rawNode.position ?? {
          x: 100 + (idx % 4) * 340,
          y: 100 + Math.floor(idx / 4) * 260,
        };
        const node: CanvasNode = {
          id: nodeId,
          type: nodeType,
          position,
          data: {
            label: rawNode.label ?? defaultLabelForType(nodeType),
            nodeType,
            status: 'idle',
            ...(rawNode.data ?? {}),
            ...(rawNode.prompt !== undefined ? { prompt: rawNode.prompt } : {}),
            ...(rawNode.negativePrompt !== undefined ? { negativePrompt: rawNode.negativePrompt } : {}),
            ...(rawNode.dialogueText !== undefined ? { dialogueText: rawNode.dialogueText } : {}),
            ...(rawNode.model !== undefined ? { model: rawNode.model } : {}),
            ...(rawNode.providerId !== undefined ? { providerId: rawNode.providerId } : {}),
            ...(rawNode.mode !== undefined ? { mode: rawNode.mode } : {}),
            ...(rawNode.aspectRatio !== undefined ? { aspectRatio: rawNode.aspectRatio } : {}),
            ...(rawNode.resolution !== undefined ? { resolution: rawNode.resolution } : {}),
            ...(rawNode.durationSec !== undefined ? { durationSec: rawNode.durationSec } : {}),
            ...(rawNode.generateAudio !== undefined ? { generateAudio: rawNode.generateAudio } : {}),
            ...(rawNode.voiceId !== undefined ? { voiceId: rawNode.voiceId } : {}),
            ...(rawNode.speakerVoice !== undefined ? { speakerVoice: rawNode.speakerVoice } : {}),
            ...(rawNode.audioTrackKind !== undefined ? { audioTrackKind: rawNode.audioTrackKind } : {}),
            ...(rawNode.seed !== undefined ? { seed: rawNode.seed } : {}),
            ...(rawNode.fps !== undefined ? { fps: rawNode.fps } : {}),
            ...(rawNode.width !== undefined ? { width: rawNode.width } : {}),
            ...(rawNode.height !== undefined ? { height: rawNode.height } : {}),
            ...(rawNode.autoCreateWorkflow !== undefined ? { autoCreateWorkflow: rawNode.autoCreateWorkflow } : {}),
            ...(rawNode.presets !== undefined ? { presets: rawNode.presets } : {}),
          },
        };
        baseNodes.push(node);
        addedNodes.push(node);
      }

      const addedEdges: CanvasEdge[] = [];
      for (const rawEdge of (args.edges ?? []) as Array<Record<string, any>>) {
        const source = String(rawEdge.source);
        const target = String(rawEdge.target);
        if (!existingIds.has(source)) {
          throw new Error(`Source node not found: ${source}`);
        }
        if (!existingIds.has(target)) {
          throw new Error(`Target node not found: ${target}`);
        }
        if (source === target) {
          throw new Error(`Cannot connect node ${source} to itself`);
        }
        const duplicate = baseEdges.some(
          (e) =>
            e.source === source &&
            e.target === target &&
            (e.sourceHandle ?? null) === (rawEdge.sourceHandle ?? null) &&
            (e.targetHandle ?? null) === (rawEdge.targetHandle ?? null),
        );
        if (duplicate) continue;

        const edge: CanvasEdge = {
          id: rawEdge.id ?? `edge-${source}-${target}-${randomUUID().slice(0, 4)}`,
          source,
          target,
          ...(rawEdge.sourceHandle !== undefined ? { sourceHandle: rawEdge.sourceHandle } : {}),
          ...(rawEdge.targetHandle !== undefined ? { targetHandle: rawEdge.targetHandle } : {}),
          ...(rawEdge.label !== undefined ? { label: rawEdge.label } : {}),
        };
        baseEdges.push(edge);
        addedEdges.push(edge);
      }

      const updated: CanvasDocument = await deps.projectStore.updateCanvas(
        projectId,
        canvas.id,
        { nodes: baseNodes, edges: baseEdges },
      );
      rememberCurrent(deps, updated.projectId, updated.id);
      emitEvent({
        type: 'canvas:updated',
        projectId: updated.projectId,
        canvasId: updated.id,
        payload: { canvas: updated },
      });
      return {
        canvas: updated,
        addedNodeCount: addedNodes.length,
        addedEdgeCount: addedEdges.length,
        addedNodes,
        addedEdges,
      };
    },
  },
  {
    name: 'opentv_run_node',
    title: 'Run Canvas Node',
    description: 'Execute a single canvas node (text/director/image/video/audio/editor) and save generated assets locally.',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      nodeId: z.string().min(1),
      autoCreateWorkflow: z.boolean().optional(),
      overrides: z
        .object({
          model: z.string().optional(),
          prompt: z.string().optional(),
          aspectRatio: ASPECT_RATIO_ENUM.optional(),
          resolution: RESOLUTION_ENUM.optional(),
          durationSec: z.number().positive().max(60).optional(),
          generateAudio: z.boolean().optional(),
          mode: z.string().optional(),
        })
        .optional(),
    },
    handler: async (args, deps) => {
      const result = await deps.executor.runNode(
        String(args.projectId),
        args.canvasId,
        String(args.nodeId),
        {
          autoCreateWorkflow: args.autoCreateWorkflow,
          overrides: args.overrides,
        },
      );
      rememberCurrent(deps, result.canvas.projectId, result.canvas.id);
      return {
        node: result.node,
        job: result.job,
        canvasId: result.canvas.id,
      };
    },
  },
  {
    name: 'opentv_run_workflow',
    title: 'Run Canvas Workflow',
    description: 'Execute all nodes (or a subset of nodeIds) on a canvas in topological DAG dependency order.',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      nodeIds: z.array(z.string()).optional(),
      concurrency: z.number().int().positive().max(8).optional(),
      stopOnError: z.boolean().optional(),
    },
    handler: async (args, deps) => {
      const result = await deps.executor.runWorkflow(
        String(args.projectId),
        args.canvasId,
        {
          nodeIds: args.nodeIds,
          concurrency: args.concurrency,
          stopOnError: args.stopOnError,
        },
      );
      rememberCurrent(deps, result.canvas.projectId, result.canvas.id);
      return {
        job: result.job,
        canvas: result.canvas,
      };
    },
  },
  {
    name: 'opentv_list_models',
    title: 'List Available AI Models',
    description: 'List curated & live models across AtlasCloud, OpenDesign, and configured BYOK providers with pricing and costTier.',
    readOnlyHint: true,
    inputShape: {
      modality: z.enum(['text', 'image', 'video', 'audio']).optional(),
      providerId: z.string().optional(),
      query: z.string().optional(),
      costTier: z.enum(['budget-10x', 'standard', 'flagship']).optional(),
      refresh: z.boolean().optional(),
      limit: z.number().int().positive().max(500).optional(),
    },
    handler: async (args, deps) => {
      let models = await deps.providers.listModels({
        modality: args.modality as ModelModality | undefined,
        providerId: args.providerId,
        query: args.query,
        refresh: args.refresh,
      });
      if (args.costTier) {
        models = models.filter((m) => m.costTier === args.costTier);
      }
      const totalCount = models.length;
      const limit = typeof args.limit === 'number' ? args.limit : 60;
      return {
        models: models.slice(0, limit),
        totalCount,
      };
    },
  },
  {
    name: 'opentv_list_assets',
    title: 'List Project Assets',
    description: 'List local media assets (characters, keyframes, video clips, audio stems, final renders) in a project.',
    readOnlyHint: true,
    inputShape: {
      projectId: z.string().min(1),
      kind: z.enum(['image', 'video', 'audio', 'script', 'other']).optional(),
      category: z
        .enum([
          'character',
          'scene',
          'item',
          'image',
          'video',
          'final',
          'audio',
          'script',
          'other',
        ])
        .optional(),
    },
    handler: async (args, deps) => {
      const assets = await deps.projectStore.listProjectAssets(
        String(args.projectId),
        {
          kind: args.kind as AssetKind | undefined,
          category: args.category as AssetCategory | undefined,
        },
      );
      return {
        projectId: String(args.projectId),
        assets,
        totalCount: assets.length,
      };
    },
  },
  {
    name: 'opentv_stitch_video',
    title: 'Stitch Video with FFmpeg',
    description: 'Normalize and concatenate video clips plus optional voiceover/BGM/SFX audio tracks into a playable final MP4.',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      clipPaths: z.array(z.string().min(1)).min(1),
      audioPaths: z
        .array(
          z.object({
            path: z.string().min(1),
            role: z.enum(['voiceover', 'bgm', 'sfx']).optional(),
            startSec: z.number().nonnegative().optional(),
            volume: z.number().nonnegative().max(4).optional(),
            loop: z.boolean().optional(),
          }),
        )
        .optional(),
      outputFilename: z.string().optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      fps: z.number().positive().max(60).optional(),
      subtitlesSrt: z.string().optional(),
      subtitles: z
        .array(
          z.object({
            startSec: z.number().nonnegative(),
            endSec: z.number().positive(),
            text: z.string().min(1),
          }),
        )
        .optional(),
      keepClipAudio: z.boolean().optional(),
    },
    handler: async (args, deps) => {
      const project = await deps.projectStore.getProject(String(args.projectId));
      const defaults = resolveDefaultDimensions(project.aspectRatio);
      const width = args.width ?? defaults.width;
      const height = args.height ?? defaults.height;
      const fps = args.fps ?? 24;

      const resolvedClips = await Promise.all(
        (args.clipPaths as string[]).map(async (rel) => ({
          path: await deps.projectStore.resolveAssetAbsolutePath(project.id, rel),
        })),
      );
      const resolvedAudio = args.audioPaths
        ? await Promise.all(
            (args.audioPaths as Array<{
              path: string;
              role?: 'voiceover' | 'bgm' | 'sfx';
              startSec?: number;
              volume?: number;
              loop?: boolean;
            }>).map(async (track) => ({
              ...track,
              path: await deps.projectStore.resolveAssetAbsolutePath(
                project.id,
                track.path,
              ),
            })),
          )
        : [];

      const rawName = args.outputFilename
        ? sanitizeFilename(String(args.outputFilename))
        : `final-${randomUUID().slice(0, 6)}.mp4`;
      const filename = rawName.toLowerCase().endsWith('.mp4')
        ? rawName
        : `${rawName}.mp4`;
      const relativePath = `assets/videos/${filename}`;
      const outputPath = path.join(project.rootDir, relativePath);
      await mkdir(path.dirname(outputPath), { recursive: true });

      const stitchResult = await ffmpegMedia.stitchClips({
        clips: resolvedClips,
        audioTracks: resolvedAudio,
        outputPath,
        width,
        height,
        fps,
        subtitlesSrt: args.subtitlesSrt,
        subtitles: args.subtitles,
        keepClipAudio: args.keepClipAudio ?? true,
      });

      const asset = await deps.projectStore.registerExistingAsset(
        project.id,
        relativePath,
        {
          kind: 'video',
          category: 'final',
          role: 'final',
          canvasId: args.canvasId,
          source: 'generated',
          width: stitchResult.width,
          height: stitchResult.height,
          durationSec: stitchResult.durationSec,
        },
      );

      emitEvent({
        type: 'assets:updated',
        projectId: project.id,
        canvasId: args.canvasId,
        payload: { asset },
      });

      return {
        asset,
        stitch: stitchResult,
      };
    },
  },
  {
    name: 'opentv_extract_entities',
    title: 'Extract Story Entities',
    description:
      'Extract recurring characters (with distinct voiceIds), scenes, and props from text or a script/director node, save into project.entities, and optionally create character turnaround sheet nodes.',
    inputShape: {
      projectId: z.string().min(1),
      canvasId: z.string().optional(),
      nodeId: z.string().optional(),
      text: z.string().optional(),
      createCharacterNodes: z.boolean().optional(),
      createMaterialPresets: z.boolean().optional(),
      model: z.string().optional(),
    },
    handler: async (args, deps) => {
      const projectId = String(args.projectId);
      let sourceText = typeof args.text === 'string' ? args.text.trim() : '';
      if (!sourceText && args.nodeId) {
        const canvas = await deps.projectStore.getCanvas(projectId, args.canvasId);
        const node = canvas.nodes.find((n) => n.id === String(args.nodeId));
        if (!node) {
          throw new Error(`Node not found: ${args.nodeId}`);
        }
        const shotsText = node.data.scriptShots?.length
          ? node.data.scriptShots
              .map((s) => `${s.title}: ${s.scene} (${s.dialogue ?? ''})`)
              .join('\n')
          : '';
        sourceText = [node.data.outputText, node.data.prompt, shotsText]
          .filter(Boolean)
          .join('\n\n')
          .trim();
      }
      const result = await extractProjectEntities(
        deps.projectStore,
        createWorkflowProviderAdapter(deps.providers),
        projectId,
        {
          text: sourceText || undefined,
          canvasId: args.canvasId,
          createCharacterNodes: args.createCharacterNodes,
          createMaterialPresets: args.createMaterialPresets,
          model: args.model,
        },
      );
      rememberCurrent(deps, result.project.id, result.canvas?.id);
      return {
        entities: result.entities,
        project: result.project,
        canvasId: result.canvas?.id,
        createdNodes: result.createdNodes,
      };
    },
  },
  {
    name: 'opentv_list_templates',
    title: 'List Workflow Templates',
    description:
      'List built-in and custom saved WorkflowTemplates (short-drama, comic-drama, lipsync, commercial, custom).',
    readOnlyHint: true,
    inputShape: {
      category: z
        .enum(['short-drama', 'comic-drama', 'lipsync', 'commercial', 'custom'])
        .optional(),
    },
    handler: async (args, deps) => {
      const tplStore = deps.templateStore ?? new TemplateStore();
      const templates = await tplStore.listTemplates(args.category);
      return {
        templates,
        totalCount: templates.length,
      };
    },
  },
  {
    name: 'opentv_instantiate_template',
    title: 'Instantiate Workflow Template',
    description:
      'Create a new OpenTV project (or a new canvas tab inside an existing projectId) from a WorkflowTemplate.',
    inputShape: {
      templateId: z.string().min(1),
      projectId: z.string().optional(),
      name: z.string().optional(),
    },
    handler: async (args, deps) => {
      const tplStore = deps.templateStore ?? new TemplateStore();
      const templateId = String(args.templateId);
      if (args.projectId) {
        const res = await tplStore.instantiateCanvas(
          deps.projectStore,
          String(args.projectId),
          templateId,
          { name: args.name },
        );
        rememberCurrent(deps, res.canvas.projectId, res.canvas.id);
        emitEvent({
          type: 'canvas:updated',
          projectId: res.canvas.projectId,
          canvasId: res.canvas.id,
          payload: { canvas: res.canvas },
        });
        return res;
      }
      const res = await tplStore.instantiateProject(
        deps.projectStore,
        templateId,
        { name: args.name },
      );
      rememberCurrent(deps, res.project.id, res.canvas.id);
      emitEvent({
        type: 'project:updated',
        projectId: res.project.id,
        canvasId: res.canvas.id,
        payload: { project: res.project },
      });
      return res;
    },
  },
  {
    name: 'opentv_cancel_job',
    title: 'Cancel Workflow Job',
    description:
      'Abort an in-flight WorkflowJob via AbortController and mark it cancelled.',
    inputShape: {
      jobId: z.string().min(1),
    },
    handler: async (args, deps) => {
      const jobId = String(args.jobId);
      const cancelled = deps.executor.cancelJob(jobId);
      const job = deps.executor.getJob(jobId);
      return {
        ok: true,
        jobId,
        cancelled,
        job,
      };
    },
  },
  {
    name: 'opentv_build_3d_sculta',
    title: 'Build 3D Scene/Prop with Sculta',
    description:
      'Compile a Sculta-Pipe 3D script (or built-in presetId) via external Sculta engine into a watertight .glb and zero-GPU studio preview PNG registered in project assets.',
    inputShape: {
      projectId: z.string().optional().describe('Target project ID (defaults to active MCP project).'),
      canvasId: z.string().optional(),
      name: z.string().optional().describe('Asset filename stem (e.g. "cyber-street-lamp").'),
      presetId: z
        .string()
        .optional()
        .describe(
          'Optional built-in preset ID (cyber-street-lamp, tang-pavilion-base, scifi-airlock-door, interior-stage-room, hero-prop-pedestal).',
        ),
      code: z.string().optional().describe('Sculta-Pipe source code. Required if presetId is omitted.'),
      unit: z.enum(['m', 'mm']).optional(),
      views: z.enum(['quad', 'front', 'back', 'right', 'left', 'top', 'iso']).optional(),
      strict: z.boolean().optional(),
      drawBlueprint: z.boolean().optional(),
    },
    handler: async (args, deps) => {
      const projectId = args.projectId || deps.state?.currentProjectId;
      if (!projectId) {
        throw new Error('projectId is required (or open/create a project first).');
      }
      const preset = args.presetId
        ? SCULTA_PRESETS.find((p) => p.id === args.presetId)
        : undefined;
      if (args.presetId && !preset) {
        throw new Error(
          `Unknown Sculta presetId "${args.presetId}". Available: ${SCULTA_PRESETS.map((p) => p.id).join(', ')}`,
        );
      }
      const code = (args.code || preset?.code || '').trim();
      if (!code) {
        throw new Error('Either "code" or "presetId" is required.');
      }
      const result = await buildScultaAsset(deps.projectStore, projectId, {
        name: args.name || preset?.id || 'sculta-model',
        code,
        unit: args.unit ?? preset?.unit ?? 'm',
        views: args.views ?? 'quad',
        strict: args.strict ?? true,
        drawBlueprint: args.drawBlueprint ?? false,
        canvasId: args.canvasId ?? deps.state?.currentCanvasId,
      });
      return {
        glbAsset: result.glbAsset,
        previewAsset: result.previewAsset,
        blueprintAsset: result.blueprintAsset,
        durationMs: result.durationMs,
        lintSummary: result.lintSummary,
      };
    },
  },
  {
    name: 'opentv_render_3d_views',
    title: 'Render 3D GLB Studio Views',
    description:
      'Render a zero-GPU studio PNG camera view (quad, front, back, right, left, top, iso) from an existing project .glb asset for use as a video/image reference frame.',
    inputShape: {
      projectId: z.string().optional(),
      canvasId: z.string().optional(),
      glbRelativePath: z.string().describe('Project-relative path to the .glb asset (e.g. "assets/3d/scene.glb").'),
      views: z.enum(['quad', 'front', 'back', 'right', 'left', 'top', 'iso']).optional(),
      outputName: z.string().optional(),
    },
    handler: async (args, deps) => {
      const projectId = args.projectId || deps.state?.currentProjectId;
      if (!projectId) {
        throw new Error('projectId is required (or open/create a project first).');
      }
      const result = await renderScultaGlbView(deps.projectStore, projectId, {
        glbRelativePath: args.glbRelativePath,
        views: args.views ?? 'iso',
        outputName: args.outputName,
        canvasId: args.canvasId ?? deps.state?.currentCanvasId,
      });
      return {
        previewAsset: result.previewAsset,
        durationMs: result.durationMs,
      };
    },
  },
  {
    name: 'opentv_local_h3_status',
    title: 'Check Local MiniMax H3 & Sculta Readiness',
    description:
      'Inspect local GPU/Apple Silicon hardware readiness, running FreeVideo/ComfyUI/SGLang/h3.c MiniMax H3 endpoints, and Sculta 3D engine availability.',
    readOnlyHint: true,
    inputShape: {
      refresh: z.boolean().optional(),
    },
    handler: async (args) => {
      const [localH3, sculta] = await Promise.all([
        runLocalH3Doctor(REPO_ROOT, { refresh: Boolean(args.refresh) }),
        getScultaStatus(),
      ]);
      return { localH3, sculta };
    },
  },
  {
    name: 'opentv_stage_update',
    title: 'Direct 3D Stage Node (Camera / Actors / Sculta Scene)',
    description:
      'Live-update a stage3d canvas node: switch or rebuild its Sculta 3D scene, place/move actor blocking pawns, and add or focus saved camera pins so the live 3D viewport on canvas glides immediately via SSE.',
    inputShape: {
      projectId: z.string().optional(),
      canvasId: z.string().optional(),
      nodeId: z.string().optional().describe('Existing stage3d node ID; if omitted, creates a new stage3d node on the canvas.'),
      label: z.string().optional(),
      glbRelativePath: z.string().optional(),
      presetId: z.string().optional(),
      lightingPreset: z.enum(['studio', 'cyber', 'golden']).optional(),
      activeCameraId: z.string().optional(),
      cameras: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            position: z.tuple([z.number(), z.number(), z.number()]),
            target: z.tuple([z.number(), z.number(), z.number()]),
            fov: z.number().optional(),
          }),
        )
        .optional(),
      actors: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            color: z.string(),
            position: z.tuple([z.number(), z.number(), z.number()]),
            rotationY: z.number().optional(),
            height: z.number().optional(),
          }),
        )
        .optional(),
    },
    handler: async (args, deps) => {
      const projectId = args.projectId || deps.state?.currentProjectId;
      if (!projectId) {
        throw new Error('projectId is required (or open/create a project first).');
      }
      const canvasId = args.canvasId ?? deps.state?.currentCanvasId;
      const canvas = await deps.projectStore.getCanvas(projectId, canvasId);

      let glbRelativePath = args.glbRelativePath as string | undefined;
      if (!glbRelativePath && args.presetId) {
        const preset = SCULTA_PRESETS.find((p) => p.id === args.presetId);
        if (preset) {
          const built = await buildScultaAsset(deps.projectStore, projectId, {
            name: preset.id,
            code: preset.code,
            unit: preset.unit ?? 'm',
            views: 'quad',
            canvasId: canvas.id,
          });
          glbRelativePath = built.glbAsset.relativePath;
        }
      }

      const defaultStage = {
        lightingPreset: 'studio' as const,
        showGrid: true,
        activeCameraId: 'cam-1',
        startCameraId: 'cam-1',
        endCameraId: 'cam-2',
        cameras: [
          { id: 'cam-1', label: 'Cam 1 全景', position: [3.8, 2.4, 4.2] as [number, number, number], target: [0, 1.0, 0] as [number, number, number], fov: 45 },
          { id: 'cam-2', label: 'Cam 2 过肩', position: [-1.8, 1.65, 2.2] as [number, number, number], target: [0.6, 1.25, -0.3] as [number, number, number], fov: 40 },
          { id: 'cam-3', label: 'Cam 3 低仰拍', position: [1.6, 0.55, 2.6] as [number, number, number], target: [0, 1.6, 0] as [number, number, number], fov: 42 },
          { id: 'cam-4', label: 'Cam 4 俯拍', position: [0.2, 5.2, 1.8] as [number, number, number], target: [0, 0.5, 0] as [number, number, number], fov: 48 },
        ],
        actors: [
          { id: 'actor-a', label: '主角 A', color: '#22d3ee', position: [-0.8, 0, 0.3] as [number, number, number], rotationY: 0.4, height: 1.72 },
          { id: 'actor-b', label: '角色 B', color: '#fb7185', position: [0.8, 0, -0.3] as [number, number, number], rotationY: -2.6, height: 1.70 },
        ],
      };

      let targetNode = args.nodeId
        ? canvas.nodes.find((n) => n.id === args.nodeId)
        : canvas.nodes.find((n) => n.type === 'stage3d');

      const prevStage = targetNode?.data.stage3d ?? defaultStage;
      const nextStage = {
        ...prevStage,
        ...(glbRelativePath !== undefined ? { glbRelativePath } : {}),
        ...(args.presetId !== undefined ? { presetId: args.presetId } : {}),
        ...(args.lightingPreset !== undefined ? { lightingPreset: args.lightingPreset } : {}),
        ...(args.cameras !== undefined ? { cameras: args.cameras } : {}),
        ...(args.actors !== undefined ? { actors: args.actors } : {}),
        ...(args.activeCameraId !== undefined ? { activeCameraId: args.activeCameraId } : {}),
      };

      if (!targetNode) {
        const added = await deps.projectStore.addNode(projectId, canvas.id, {
          type: 'stage3d',
          position: { x: 140, y: 120 },
          data: {
            label: args.label || '3D 虚拟片场',
            status: 'completed',
            stage3d: nextStage,
          },
        });
        emitEvent({
          type: 'canvas:updated',
          projectId,
          canvasId: added.canvas.id,
          payload: { canvas: added.canvas },
        });
        return { node: added.node, stage3d: nextStage, created: true };
      }

      const updated = await deps.projectStore.updateNode(projectId, canvas.id, targetNode.id, {
        data: {
          ...(args.label ? { label: args.label } : {}),
          status: 'completed',
          stage3d: nextStage,
        },
      });
      emitEvent({
        type: 'canvas:updated',
        projectId,
        canvasId: updated.canvas.id,
        payload: { canvas: updated.canvas },
      });
      return { node: updated.node, stage3d: nextStage, created: false };
    },
  },
];

export const OPENTV_MCP_TOOL_MAP = new Map<string, McpToolDefinition>(
  OPENTV_MCP_TOOLS.map((tool) => [tool.name, tool]),
);

export const OPENTV_MCP_RESOURCE_MAP = new Map<string, McpResourceDefinition>(
  OPENTV_MCP_RESOURCES.map((res) => [res.uri, res]),
);

export function listMcpToolSchemas(): Array<{
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}> {
  return OPENTV_MCP_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: toJsonSchemaCompat(z.object(tool.inputShape)),
    annotations: {
      ...(tool.readOnlyHint !== undefined ? { readOnlyHint: tool.readOnlyHint } : {}),
      ...(tool.destructiveHint !== undefined
        ? { destructiveHint: tool.destructiveHint }
        : {}),
    },
  }));
}

export async function callOpenTvMcpTool(
  name: string,
  rawArgs: unknown,
  deps: McpDeps,
): Promise<McpToolResultPayload> {
  const tool = OPENTV_MCP_TOOL_MAP.get(name);
  if (!tool) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown MCP tool: ${name}` }],
    };
  }
  try {
    const schema = z.object(tool.inputShape);
    const parsed = schema.parse(
      rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {},
    );
    const result = await tool.handler(parsed, deps);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      structuredContent: result,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
      structuredContent: { error: message },
    };
  }
}

export function createOpenTvMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer(
    {
      name: 'opentv',
      version: '0.1.0',
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
      instructions:
        'OpenTV MCP server for local-first AI short dramas, motion comics, and infinite-canvas video workflows. Read opentv://skills/director first when orchestrating multi-shot pipelines.',
    },
  );

  for (const tool of OPENTV_MCP_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputShape,
        annotations: {
          ...(tool.readOnlyHint !== undefined ? { readOnlyHint: tool.readOnlyHint } : {}),
          ...(tool.destructiveHint !== undefined
            ? { destructiveHint: tool.destructiveHint }
            : {}),
        },
      },
      async (args) => {
        const res = await callOpenTvMcpTool(tool.name, args, deps);
        return res;
      },
    );
  }

  for (const res of OPENTV_MCP_RESOURCES) {
    server.registerResource(
      res.name,
      res.uri,
      {
        title: res.title,
        description: res.description,
        mimeType: res.mimeType,
      },
      async () => ({
        contents: [
          {
            uri: res.uri,
            mimeType: res.mimeType,
            text: await res.read(deps),
          },
        ],
      }),
    );
  }

  return server;
}
