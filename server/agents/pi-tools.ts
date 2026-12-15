import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile, stat } from 'node:fs/promises';
import type { AspectRatio, CanvasNode } from '../../shared/types.ts';
import { eventBus } from '../events.ts';
import { redactSecrets } from '../mcp/doctor.ts';
import {
  callOpenTvMcpTool,
  listMcpToolSchemas,
  resolveDefaultDimensions,
  type McpDeps,
  type McpToolResultPayload,
} from '../mcp/tools.ts';
import type { OpenTvAgentTool, OpenTvToolContext, OpenTvToolResult } from './pi-contract.ts';

const executionOrExport = new Set([
  'opentv_run_node', 'opentv_run_workflow', 'opentv_cancel_job', 'opentv_stitch_video',
  'opentv_export_project', 'opentv_build_3d_sculta', 'opentv_render_3d_views',
]);

// Confirmation is static per tool. A batch may replace the entire graph.
const confirmTools = new Set([
  'opentv_run_node', 'opentv_run_workflow', 'opentv_cancel_job', 'opentv_stitch_video',
  'opentv_export_project', 'opentv_extract_entities', 'opentv_batch_build_workflow',
  'opentv_create_project', 'opentv_stage_update',
]);

const canvasWrites = new Set([
  'opentv_create_canvas', 'opentv_add_node', 'opentv_update_node', 'opentv_delete_node',
  'opentv_connect_nodes', 'opentv_disconnect_nodes', 'opentv_batch_build_workflow',
  'opentv_run_node', 'opentv_run_workflow', 'opentv_instantiate_template', 'opentv_stage_update',
]);

type Args = Record<string, unknown>;
const writeTails = new Map<string, Promise<void>>();

function serializeWrite(projectId: string, run: () => Promise<OpenTvToolResult>) {
  const result = (writeTails.get(projectId) ?? Promise.resolve()).then(run);
  const tail = result.then(cleanup, cleanup);
  writeTails.set(projectId, tail);
  function cleanup() {
    if (writeTails.get(projectId) === tail) writeTails.delete(projectId);
  }
  return result;
}

function failure(text: string): OpenTvToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

// Stop waiting immediately, but keep the actual write in the queue until it settles.
async function waitForResult(result: Promise<OpenTvToolResult>, signal?: AbortSignal) {
  if (!signal) return result;
  const aborted = Promise.withResolvers<OpenTvToolResult>();
  const cancel = () => aborted.resolve(failure('Tool call aborted.'));
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  try {
    return await Promise.race([result, aborted.promise]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

// runWorkflow exposes cancelJob but no signal option. Capture only the job started
// by this async call, even if the UI starts another workflow on the same canvas.
const workflowCall = new AsyncLocalStorage<symbol>();
async function runWorkflow(args: Args, deps: McpDeps, signal: AbortSignal) {
  const token = Symbol();
  let jobId: string | undefined;
  const cancel = () => {
    if (jobId) deps.executor.cancelJob(jobId);
  };
  const unsubscribe = eventBus.subscribe(event => {
    if (jobId || event.type !== 'job:progress' || workflowCall.getStore() !== token) return;
    if (event.jobId && deps.executor.getJob(event.jobId)?.kind === 'workflow') {
      jobId = event.jobId;
      if (signal.aborted) cancel();
    }
  });
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await workflowCall.run(token, () => callOpenTvMcpTool('opentv_run_workflow', args, deps));
  } finally {
    unsubscribe();
    signal.removeEventListener('abort', cancel);
  }
}

function parametersFor(name: string, schema: Args) {
  const properties = { ...schema.properties as Args };
  delete properties.projectId;
  delete properties.canvasId;
  // Linking a directory writes project metadata even though open_project is read-only.
  if (name === 'opentv_open_project') delete properties.rootDir;
  if (name === 'opentv_stitch_video') {
    properties.aspectRatio = { type: 'string', enum: ['9:16', '16:9', '1:1', '4:3', '3:4'] };
    const audio = properties.audioPaths as Args;
    properties.audioPaths = { ...audio, items: { anyOf: [audio.items, { type: 'string' }] } };
  }
  const required = (schema.required as string[] | undefined)?.filter(key =>
    key !== 'projectId' && key !== 'canvasId' && !(name === 'opentv_stitch_video' && key === 'clipPaths'));
  return { ...schema, properties, required: required ?? [] };
}

async function prepareStitch(args: Args, deps: McpDeps, projectId: string) {
  const autoClips = args.clipPaths === undefined || (Array.isArray(args.clipPaths) && !args.clipPaths.length);
  if (autoClips || args.audioPaths === undefined) {
    const assets = await deps.projectStore.listProjectAssets(projectId);
    if (autoClips) {
      const clips = assets.filter(a => a.kind === 'video' && a.category !== 'final');
      if (!clips.length) throw new Error('No video clips found in project to stitch.');
      args.clipPaths = clips.map(a => a.relativePath);
    }
    args.audioPaths ??= assets.filter(a => a.kind === 'audio').map(a => a.relativePath);
  }
  if (Array.isArray(args.audioPaths)) {
    args.audioPaths = args.audioPaths.map(track =>
      typeof track === 'string' ? { path: track, role: 'voiceover' } : track);
  }
  if (args.aspectRatio) {
    const dimensions = resolveDefaultDimensions(args.aspectRatio as AspectRatio);
    args.width ??= dimensions.width;
    args.height ??= dimensions.height;
  }
}

function sanitize(text: string) {
  return text
    .replace(/\bsk-[\w.-]+/gi, '[redacted]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(?:runtime|control|api)[_-]?key["']?\s*[:=]\s*["']?[^"',\s}]+/gi, '[redacted]')
    .replace(/(?:^|(?<=[\s"'=(,:：\[]))(?:file:\/\/|[a-z]:[\\/]|\\\\|\/(?!\s))[^"'\r\n,]*/gi, '[path]');
}

const maxText = 24_000;
const maxPreview = 2 * 1024 * 1024;

async function toResult(
  name: string,
  payload: McpToolResultPayload,
  deps: McpDeps,
  projectId: string,
): Promise<OpenTvToolResult> {
  const data = payload.structuredContent ?? {};
  const text = payload.isError
    ? sanitize(payload.content.map(part => part.text).join('\n'))
    : JSON.stringify(data, (key, value) => {
        if (/^(?:api[_-]?key|runtimeKey|controlKey|authorization|password|secret|token)$/i.test(key)) return '[redacted]';
        return typeof value === 'string' ? sanitize(value) : value;
      });
  const result: OpenTvToolResult = {
    content: [{ type: 'text', text: text.length > maxText
      ? text.slice(0, maxText) + '\n[Result truncated. Request a smaller selection or a single node.]'
      : text }],
  };
  if (payload.isError) return { ...result, isError: true };
  if (canvasWrites.has(name) || (name === 'opentv_import_asset' && data.node)
    || (name === 'opentv_extract_entities' && Array.isArray(data.createdNodes) && data.createdNodes.length)) {
    result.canvasChanged = true;
  }

  await appendPreview(result, data, deps, projectId);
  return result;
}

async function appendPreview(result: OpenTvToolResult, data: Args, deps: McpDeps, projectId: string) {
  // MCP sends asset metadata, never inline images. Only read a direct project
  // output, never a URL, arbitrary local path or the entire asset catalog.
  const outputs = (data.node as CanvasNode | undefined)?.data?.outputAssets;
  const asset = data.previewAsset ?? data.asset ?? (Array.isArray(outputs) && outputs.find(a => a?.kind === 'image'));
  if (!asset || typeof asset !== 'object' || !('relativePath' in asset) || typeof asset.relativePath !== 'string') return;
  const ext = /\.(png|jpe?g|webp|gif)$/i.exec(asset.relativePath)?.[1]?.toLowerCase();
  if (!ext) return;
  try {
    const file = await deps.projectStore.resolveAssetAbsolutePath(projectId, asset.relativePath);
    const info = await stat(file);
    if (!info.isFile() || info.size > maxPreview) {
      result.content.push({ type: 'text', text: '[Image preview omitted: exceeds 2 MiB or is not a regular file.]' });
      return;
    }
    const bytes = await readFile(file, { signal: deps.signal });
    const mimeType = 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
    result.content.push({ type: 'image', data: bytes.toString('base64'), mimeType });
  } catch {
    result.content.push({ type: 'text', text: '[Image preview unavailable.]' });
  }
}

export function createOpenTvAgentTools(deps: McpDeps): OpenTvAgentTool[] {
  return listMcpToolSchemas().map(({ name, description, inputSchema, annotations }) => {
    // Archive export writes (and can overwrite) a file despite its MCP hint.
    const readOnly = annotations?.readOnlyHint === true && name !== 'opentv_export_project';
    return {
      name,
      description: name === 'opentv_open_project' ? 'Open the current project and canvas.' : description,
      parameters: parametersFor(name, inputSchema),
      readOnly,
      needsConfirm: annotations?.destructiveHint === true || confirmTools.has(name),
      async execute(raw, ctx: OpenTvToolContext) {
        const { projectId, canvasId, mode, signal } = ctx;
        const args: Args = {
          ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}),
          projectId,
          canvasId,
        };
        const buildsScene = name === 'opentv_stage_update' && args.presetId && !args.glbRelativePath;
        if ((mode === 'plan' && !readOnly) || (mode === 'canvas-only' && (executionOrExport.has(name) || buildsScene))) {
          return failure(`Tool ${name} is disabled in ${mode} mode.`);
        }
        if (name === 'opentv_open_project') delete args.rootDir;
        const run = async () => {
          signal?.throwIfAborted();
          const local = { ...deps, signal, state: { currentProjectId: projectId, currentCanvasId: canvasId } };
          if ((name === 'opentv_get_job' || name === 'opentv_cancel_job') && typeof args.jobId === 'string') {
            const job = deps.executor.getJob(args.jobId);
            if (job && job.projectId !== projectId) return failure('Job not found in this project.');
          }
          if (name === 'opentv_stitch_video') await prepareStitch(args, local, projectId);
          if (name === 'opentv_extract_entities') args.createMaterialPresets ??= false;
          const payload = name === 'opentv_run_workflow' && signal
            ? await runWorkflow(args, local, signal)
            : await callOpenTvMcpTool(name, args, local);
          signal?.throwIfAborted();
          return toResult(name, payload, local, projectId);
        };
        try {
          signal?.throwIfAborted();
          return await waitForResult(readOnly ? run() : serializeWrite(projectId, run), signal);
        } catch (error) {
          return failure(signal?.aborted ? 'Tool call aborted.' : sanitize(redactSecrets(String(error))));
        }
      },
    };
  });
}
