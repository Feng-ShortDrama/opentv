import type {
  AgentChoiceCard,
  AgentChoiceGroup,
  AgentChoiceOption,
  AgentErrorCode,
  AgentFileOperation,
  AgentModelOption,
  AgentToolCategory,
  AgentToolEvent,
} from './agent-types.ts';
import type { AgentMessage, AgentSession, AgentTaskSummary, LocalAgentInfo } from './types.ts';

export const DEFAULT_CHOICE_CARD_ACTION_LABEL = 'Start with defaults';
export const MAX_CHOICE_CARD_GROUPS = 3;
export const MAX_CHOICE_CARD_OPTIONS_PER_GROUP = 6;

const BINARY_FILE_RE =
  /\.(?:png|jpe?g|webp|gif|avif|ico|bmp|ktx2|mp3|wav|ogg|m4a|aac|flac|mp4|webm|mov|woff2?|ttf|otf|wasm|glb|bin|pdf|zip)$/i;

export function isBinaryFilePath(filePath: string): boolean {
  return BINARY_FILE_RE.test(filePath.trim());
}

/**
 * Strip host-specific MCP prefixes from an OpenTV tool name so every engine
 * reports the canonical `opentv_*` name.
 */
export function normalizeOpenTvToolName(toolName: string): string {
  return (toolName || '')
    .trim()
    .replace(/^mcp_+opentv(?:_session)?_+/, '')
    .replace(/^(?:mcp[_.:/-]+)?opentv(?:_session)?(?:_+|[.:/-]+)(?=opentv_)/, '');
}

export function countUnifiedDiffStats(unifiedDiff: string): { addedLines: number; removedLines: number } {
  let addedLines = 0;
  let removedLines = 0;
  for (const line of unifiedDiff.replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) addedLines += 1;
    else if (line.startsWith('-')) removedLines += 1;
  }
  return { addedLines, removedLines };
}

export function buildUnifiedDiffPreview(
  oldText: string,
  newText: string,
  maxChars = 4000,
): { addedLines: number; removedLines: number; diffPreview: string } {
  const normOld = (oldText || '').replace(/\r\n/g, '\n');
  const normNew = (newText || '').replace(/\r\n/g, '\n');
  if (normOld === normNew) {
    return { addedLines: 0, removedLines: 0, diffPreview: '' };
  }
  const oldLines = normOld ? normOld.split('\n') : [];
  const newLines = normNew ? normNew.split('\n') : [];

  if (!oldLines.length) {
    const out = newLines.map((line) => `+${line}`).join('\n');
    return {
      addedLines: newLines.length,
      removedLines: 0,
      diffPreview: out.length > maxChars ? `${out.slice(0, maxChars)}\n…` : out,
    };
  }
  if (!newLines.length) {
    const out = oldLines.map((line) => `-${line}`).join('\n');
    return {
      addedLines: 0,
      removedLines: oldLines.length,
      diffPreview: out.length > maxChars ? `${out.slice(0, maxChars)}\n…` : out,
    };
  }

  if (oldLines.length * newLines.length > 90_000) {
    let prefix = 0;
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
    let suffix = 0;
    while (
      suffix < oldLines.length - prefix &&
      suffix < newLines.length - prefix &&
      oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    const removed = oldLines.slice(prefix, oldLines.length - suffix);
    const added = newLines.slice(prefix, newLines.length - suffix);
    const joined = [
      `@@ -${prefix + 1},${removed.length} +${prefix + 1},${added.length} @@`,
      ...removed.map((line) => `-${line}`),
      ...added.map((line) => `+${line}`),
    ].join('\n');
    return {
      addedLines: added.length,
      removedLines: removed.length,
      diffPreview: joined.length > maxChars ? `${joined.slice(0, maxChars)}\n…` : joined,
    };
  }

  const m = oldLines.length;
  const n = newLines.length;
  const dp = new Int32Array((m + 1) * (n + 1));
  const width = n + 1;
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = i * width;
    const nextRow = (i + 1) * width;
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[row + j] =
        oldLines[i] === newLines[j]
          ? dp[nextRow + j + 1] + 1
          : Math.max(dp[nextRow + j], dp[row + j + 1]);
    }
  }

  const ops: Array<{ type: 'eq' | 'del' | 'add'; line: string }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: 'eq', line: oldLines[i] });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      ops.push({ type: 'del', line: oldLines[i] });
      i += 1;
    } else {
      ops.push({ type: 'add', line: newLines[j] });
      j += 1;
    }
  }
  while (i < m) ops.push({ type: 'del', line: oldLines[i++] });
  while (j < n) ops.push({ type: 'add', line: newLines[j++] });

  let addedLines = 0;
  let removedLines = 0;
  const rendered: string[] = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    const op = ops[idx];
    if (op.type === 'add') {
      addedLines += 1;
      rendered.push(`+${op.line}`);
    } else if (op.type === 'del') {
      removedLines += 1;
      rendered.push(`-${op.line}`);
    } else {
      const nearChange = ops.slice(Math.max(0, idx - 2), Math.min(ops.length, idx + 3)).some((o) => o.type !== 'eq');
      if (nearChange) rendered.push(` ${op.line}`);
    }
  }
  const diffPreview = rendered.join('\n');
  return {
    addedLines,
    removedLines,
    diffPreview: diffPreview.length > maxChars ? `${diffPreview.slice(0, maxChars)}\n…` : diffPreview,
  };
}

export type ToolClassificationMeta = {
  kind?: string;
  title?: string;
  locations?: Array<{ path?: string; line?: number }>;
  diffs?: Array<{ path?: string; oldText?: string; newText?: string }>;
};

function firstString(...candidates: unknown[]): string | undefined {
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return undefined;
}

function firstNumber(...candidates: unknown[]): number | undefined {
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }
  return undefined;
}

function shortTargetName(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) || filePath;
}

export function classifyAgentTool(
  tool: string,
  args: Record<string, unknown> = {},
  meta?: ToolClassificationMeta,
): {
  category: AgentToolCategory;
  label: string;
  readOnly: boolean;
  healKey: string;
  summary?: string;
  command?: string;
  nodeId?: string;
  fileOp?: AgentFileOperation;
  files?: AgentFileOperation[];
} {
  const rawName = (tool || 'tool').trim();
  const normalized = normalizeOpenTvToolName(rawName);
  const lower = normalized.toLowerCase();
  const canonicalOpenTv = normalized.startsWith('opentv_') ? normalized : `opentv_${normalized}`;

  const opentvNodeId = firstString(args.nodeId, args.target, args.source);
  const nodeLabel = firstString(args.label, args.name, args.title);

  // 1. OpenTV first-class canvas, media, project & workflow tools
  switch (canonicalOpenTv) {
    case 'opentv_get_canvas':
    case 'opentv_get_project_snapshot':
      return {
        category: 'canvas',
        label: 'Inspected canvas workflow',
        readOnly: true,
        healKey: 'opentv:get_canvas',
        summary: firstString(args.canvasId),
      };
    case 'opentv_update_plan':
      return {
        category: 'canvas',
        label: 'Updated execution plan',
        readOnly: true,
        healKey: 'opentv:update_plan',
      };
    case 'opentv_list_models':
      return {
        category: 'mcp',
        label: 'Checked available AI models',
        readOnly: true,
        healKey: 'opentv:list_models',
        summary: firstString(args.modality, args.query),
      };
    case 'opentv_list_assets':
      return {
        category: 'mcp',
        label: 'Listed project assets',
        readOnly: true,
        healKey: 'opentv:list_assets',
        summary: firstString(args.category),
      };
    case 'opentv_list_projects':
      return {
        category: 'mcp',
        label: 'Listed studio projects',
        readOnly: true,
        healKey: 'opentv:list_projects',
      };
    case 'opentv_list_canvases':
      return {
        category: 'canvas',
        label: 'Listed project canvases',
        readOnly: true,
        healKey: 'opentv:list_canvases',
      };
    case 'opentv_list_templates':
      return {
        category: 'mcp',
        label: 'Browsed workflow templates',
        readOnly: true,
        healKey: 'opentv:list_templates',
      };
    case 'opentv_create_project':
      return {
        category: 'mcp',
        label: nodeLabel ? `Created project: ${nodeLabel}` : 'Created project',
        readOnly: false,
        healKey: 'opentv:create_project',
        summary: nodeLabel,
      };
    case 'opentv_open_project':
      return {
        category: 'mcp',
        label: 'Inspected project details',
        readOnly: true,
        healKey: 'opentv:open_project',
        summary: firstString(args.projectId),
      };
    case 'opentv_export_project':
      return {
        category: 'mcp',
        label: 'Exported project archive',
        readOnly: true,
        healKey: 'opentv:export_project',
      };
    case 'opentv_create_canvas':
      return {
        category: 'canvas',
        label: nodeLabel ? `Created canvas: ${nodeLabel}` : 'Created canvas',
        readOnly: false,
        healKey: 'opentv:create_canvas',
        summary: nodeLabel,
      };
    case 'opentv_add_node':
    case 'opentv_create_canvas_node':
      return {
        category: 'canvas',
        label: nodeLabel ? `Added node: ${nodeLabel}` : `Added ${firstString(args.type) ?? 'canvas'} node`,
        readOnly: false,
        healKey: `opentv:add_node:${firstString(args.type) ?? 'node'}`,
        summary: firstString(args.model, args.type),
        ...(opentvNodeId ? { nodeId: opentvNodeId } : {}),
      };
    case 'opentv_update_node':
    case 'opentv_update_canvas_node':
      return {
        category: 'canvas',
        label: nodeLabel ? `Updated node: ${nodeLabel}` : 'Updated canvas node',
        readOnly: false,
        healKey: `opentv:update_node:${opentvNodeId ?? 'node'}`,
        summary: firstString(args.model, opentvNodeId),
        ...(opentvNodeId ? { nodeId: opentvNodeId } : {}),
      };
    case 'opentv_delete_node':
      return {
        category: 'canvas',
        label: 'Removed canvas node',
        readOnly: false,
        healKey: `opentv:delete_node:${opentvNodeId ?? 'node'}`,
        summary: opentvNodeId,
      };
    case 'opentv_connect_nodes':
      return {
        category: 'canvas',
        label: 'Connected workflow nodes',
        readOnly: false,
        healKey: 'opentv:connect_nodes',
        summary:
          args.source && args.target ? `${String(args.source)} → ${String(args.target)}` : undefined,
        ...(opentvNodeId ? { nodeId: opentvNodeId } : {}),
      };
    case 'opentv_disconnect_nodes':
      return {
        category: 'canvas',
        label: 'Disconnected workflow nodes',
        readOnly: false,
        healKey: 'opentv:disconnect_nodes',
      };
    case 'opentv_batch_build_workflow': {
      const nodeCount = Array.isArray(args.nodes) ? args.nodes.length : 0;
      const edgeCount = Array.isArray(args.edges) ? args.edges.length : 0;
      return {
        category: 'canvas',
        label: nodeCount > 0 ? `Built workflow (${nodeCount} nodes)` : 'Built canvas workflow',
        readOnly: false,
        healKey: 'opentv:batch_build_workflow',
        summary: nodeCount > 0 ? `${nodeCount} nodes · ${edgeCount} edges` : undefined,
      };
    }
    case 'opentv_run_node':
      return {
        category: 'media',
        label: 'Generated node output',
        readOnly: false,
        healKey: `opentv:run_node:${opentvNodeId ?? 'node'}`,
        summary: opentvNodeId,
        ...(opentvNodeId ? { nodeId: opentvNodeId } : {}),
      };
    case 'opentv_run_workflow':
      return {
        category: 'media',
        label: 'Executed canvas workflow',
        readOnly: false,
        healKey: 'opentv:run_workflow',
        summary: Array.isArray(args.nodeIds) ? `${args.nodeIds.length} nodes` : undefined,
      };
    case 'opentv_stitch_video':
    case 'opentv_stitch_video_clips':
      return {
        category: 'media',
        label: 'Stitched final video with FFmpeg',
        readOnly: false,
        healKey: 'opentv:stitch_video',
        summary: firstString(args.outputFilename, args.outputTitle, args.aspectRatio),
      };
    case 'opentv_extract_entities':
    case 'opentv_create_story_entity':
      return {
        category: 'canvas',
        label: 'Extracted characters & story entities',
        readOnly: false,
        healKey: 'opentv:extract_entities',
      };
    case 'opentv_instantiate_template':
      return {
        category: 'canvas',
        label: 'Applied workflow template',
        readOnly: false,
        healKey: 'opentv:instantiate_template',
        summary: firstString(args.templateId, args.name),
      };
    case 'opentv_cancel_job':
      return {
        category: 'media',
        label: 'Cancelled background job',
        readOnly: false,
        healKey: 'opentv:cancel_job',
        summary: firstString(args.jobId),
      };
    default:
      break;
  }

  const buildDiffFiles = (): AgentFileOperation[] | undefined => {
    if (!meta?.diffs?.length) return undefined;
    return meta.diffs
      .filter((d) => typeof d.path === 'string' && d.path.trim())
      .map((d) => {
        const oldStr = typeof d.oldText === 'string' ? d.oldText : '';
        const newStr = typeof d.newText === 'string' ? d.newText : '';
        const act: AgentFileOperation['action'] = !oldStr ? 'create' : !newStr ? 'delete' : 'edit';
        const stats = buildUnifiedDiffPreview(oldStr, newStr);
        return {
          action: act,
          path: d.path!.trim(),
          addedLines: stats.addedLines,
          removedLines: stats.removedLines,
          ...(stats.diffPreview ? { diffPreview: stats.diffPreview } : {}),
        };
      });
  };

  const argPath = firstString(
    args.Path,
    args.path,
    args.TargetFile,
    args.target_file,
    args.file_path,
    args.filePath,
    args.AbsolutePath,
    args.DirectoryPath,
    args.SearchPath,
    meta?.locations?.[0]?.path,
  );
  const startLine = firstNumber(args.StartLine, args.start_line, args.offset, meta?.locations?.[0]?.line);
  const endLine = firstNumber(args.EndLine, args.end_line);
  const cmdStr = firstString(args.CommandLine, args.command, args.cmd);

  // 2. Shell / command execution
  if (
    lower === 'run_command' ||
    lower === 'bash' ||
    lower === 'commandexecution' ||
    lower === 'command_execution' ||
    lower === 'shell' ||
    lower === 'exec' ||
    meta?.kind === 'execute' ||
    Boolean(cmdStr && lower.includes('command'))
  ) {
    const command = cmdStr || firstString(meta?.title) || rawName;
    const label =
      meta?.title && meta.title !== rawName
        ? meta.title
        : firstString(args.toolSummary, args.description) || 'Executed command';
    return {
      category: 'command',
      label,
      readOnly: false,
      healKey: `cmd:${command.split(/\s+/)[0] ?? 'exec'}`,
      command,
      summary: command,
    };
  }

  // 3. File creation
  if (lower === 'write_to_file' || lower === 'write_file' || lower === 'write' || lower === 'create_file') {
    const content = firstString(args.CodeContent, args.Content, args.content);
    const addedLines = content ? content.replace(/\r\n/g, '\n').split('\n').length : 0;
    const diffPreview = content ? buildUnifiedDiffPreview('', content).diffPreview : undefined;
    const files =
      buildDiffFiles() ??
      (argPath
        ? [
            {
              action: 'create' as const,
              path: argPath,
              addedLines,
              removedLines: 0,
              ...(diffPreview ? { diffPreview } : {}),
            },
          ]
        : undefined);
    return {
      category: 'file_write',
      label: argPath ? `Created ${shortTargetName(argPath)}` : meta?.title || 'Created file',
      readOnly: false,
      healKey: `file_write:${argPath ?? 'file'}`,
      summary: argPath,
      ...(files?.[0] ? { fileOp: files[0] } : {}),
      ...(files ? { files } : {}),
    };
  }

  // 4. File edit
  if (
    lower === 'edit' ||
    lower === 'multiedit' ||
    lower === 'edit_file' ||
    lower === 'replace_file_content' ||
    lower === 'multi_replace_file_content' ||
    lower === 'sed_file' ||
    lower === 'filechange' ||
    lower === 'file_change' ||
    meta?.kind === 'edit' ||
    meta?.kind === 'move'
  ) {
    const oldChunk = firstString(args.old_string, args.TargetContent, args.Target) ?? '';
    const newChunk = firstString(args.new_string, args.ReplacementContent, args.Replacement) ?? '';
    const diffFromArgs = oldChunk || newChunk ? buildUnifiedDiffPreview(oldChunk, newChunk) : undefined;
    const files =
      buildDiffFiles() ??
      (argPath
        ? [
            {
              action: 'edit' as const,
              path: argPath,
              ...(startLine !== undefined ? { lineStart: startLine } : {}),
              ...(endLine !== undefined ? { lineEnd: endLine } : {}),
              ...(diffFromArgs
                ? {
                    addedLines: diffFromArgs.addedLines,
                    removedLines: diffFromArgs.removedLines,
                    diffPreview: diffFromArgs.diffPreview,
                  }
                : {}),
            },
          ]
        : undefined);
    return {
      category: 'file_edit',
      label: argPath ? `Edited ${shortTargetName(argPath)}` : meta?.title || 'Updated project files',
      readOnly: false,
      healKey: `file_edit:${argPath ?? 'file'}`,
      summary: argPath,
      ...(files?.[0] ? { fileOp: files[0] } : {}),
      ...(files ? { files } : {}),
    };
  }

  // 5. File delete
  if (lower === 'delete_file' || lower === 'remove_file' || meta?.kind === 'delete') {
    const files = buildDiffFiles() ?? (argPath ? [{ action: 'delete' as const, path: argPath }] : undefined);
    return {
      category: 'file_delete',
      label: argPath ? `Deleted ${shortTargetName(argPath)}` : meta?.title || 'Deleted file',
      readOnly: false,
      healKey: `file_delete:${argPath ?? 'file'}`,
      summary: argPath,
      ...(files?.[0] ? { fileOp: files[0] } : {}),
      ...(files ? { files } : {}),
    };
  }

  // 6. File / dir read
  if (
    lower === 'read_file' ||
    lower === 'view_file' ||
    lower === 'read' ||
    lower === 'ls' ||
    lower === 'list_dir' ||
    meta?.kind === 'read'
  ) {
    const isDir = lower === 'ls' || lower === 'list_dir';
    const op: AgentFileOperation | undefined = argPath
      ? {
          action: 'read',
          path: argPath,
          ...(startLine !== undefined ? { lineStart: startLine } : {}),
          ...(endLine !== undefined ? { lineEnd: endLine } : {}),
        }
      : undefined;
    return {
      category: 'file_read',
      label: argPath
        ? `${isDir ? 'Listed' : 'Read'} ${shortTargetName(argPath)}`
        : meta?.title || (isDir ? 'Listed directory' : 'Read file'),
      readOnly: true,
      healKey: `file_read:${argPath ?? 'dir'}`,
      summary: argPath,
      ...(op ? { fileOp: op } : {}),
    };
  }

  // 7. Search
  if (
    lower === 'grep_search' ||
    lower === 'grep' ||
    lower === 'glob' ||
    lower === 'find_by_name' ||
    lower === 'search_files' ||
    meta?.kind === 'search'
  ) {
    const q = firstString(args.Query, args.Pattern, args.pattern, args.query, argPath);
    return {
      category: 'search',
      label: q ? `Searched ${q}` : meta?.title || 'Searched workspace',
      readOnly: true,
      healKey: 'search',
      summary: q,
    };
  }

  // 8. Web
  if (
    lower === 'search_web' ||
    lower === 'websearch' ||
    lower === 'web_search' ||
    lower === 'webfetch' ||
    lower === 'web_fetch' ||
    lower === 'read_url_content' ||
    meta?.kind === 'fetch'
  ) {
    const q = firstString(args.query, args.url, args.Url);
    return {
      category: 'web',
      label: q ? (lower.includes('search') ? `Searched web: ${q}` : `Fetched ${q}`) : meta?.title || 'Web tool',
      readOnly: true,
      healKey: 'web',
      summary: q,
    };
  }

  // 9. Fallback MCP / generic tool
  return {
    category: normalized.includes('mcp') || rawName.startsWith('mcp') ? 'mcp' : 'tool',
    label: meta?.title || normalized.replaceAll('_', ' '),
    readOnly: false,
    healKey: normalized,
    summary: firstString(argPath, args.title, args.name, args.action),
  };
}

// ==================== Choice Card Parsing & Helpers ====================

const CHOICE_CARD_FENCE_TAGS = [
  'opentv-choice-card',
  'opentv-choices',
  'opendesign-choice-card',
  'openmotion-choice-card',
  'choice-card',
] as const;

const CHOICE_CARD_COMPLETE_FENCE_RE =
  /```(?:opentv-choice-card|opentv-choices|opendesign-choice-card|openmotion-choice-card|choice-card)[ \t]*\r?\n([\s\S]*?)```/gi;
const CHOICE_CARD_OPEN_TAIL_RE =
  /```(?:opentv-choice-card|opentv-choices|opendesign-choice-card|openmotion-choice-card|choice-card)(?:[ \t]*\r?\n[\s\S]*)?$/i;
const CHOICE_CARD_FENCE_START_RE =
  /```(?:opentv-choice-card|opentv-choices|opendesign-choice-card|openmotion-choice-card|choice-card)(?:[ \t]*\r?\n|$)/i;

function cleanText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function cleanId(value: unknown, fallback: string, maxLen = 64): string {
  if (typeof value === 'string') {
    const cleaned = value
      .trim()
      .replace(/[^\w.:-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, maxLen);
    if (cleaned) return cleaned;
  }
  return fallback;
}

function allocateUniqueId(baseId: string, used: Set<string>, startSuffix: number, maxLen = 60): string {
  let candidate = baseId;
  let suffix = startSuffix;
  while (used.has(candidate)) {
    const tail = `-${suffix}`;
    candidate = `${baseId.slice(0, Math.max(1, maxLen - tail.length))}${tail}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

export function sanitizeChoiceCard(raw: unknown, fallbackId = 'choice-card'): AgentChoiceCard | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const title = cleanText(obj.title, 120);
  if (!title) return undefined;

  const rawGroups = Array.isArray(obj.groups) ? obj.groups : [];
  const groups: AgentChoiceGroup[] = [];
  const usedGroupIds = new Set<string>();

  for (let gi = 0; gi < rawGroups.length && groups.length < MAX_CHOICE_CARD_GROUPS; gi += 1) {
    const rawGroup = rawGroups[gi];
    if (!rawGroup || typeof rawGroup !== 'object' || Array.isArray(rawGroup)) continue;
    const g = rawGroup as Record<string, unknown>;
    const label = cleanText(g.label ?? g.title, 80);
    if (!label) continue;

    const rawOptions = Array.isArray(g.options) ? g.options : [];
    const optionsList: AgentChoiceOption[] = [];
    const usedOptionIds = new Set<string>();

    for (let oi = 0; oi < rawOptions.length && optionsList.length < MAX_CHOICE_CARD_OPTIONS_PER_GROUP; oi += 1) {
      const rawOpt = rawOptions[oi];
      let optIdRaw: unknown;
      let optLabelRaw: unknown;
      let optDescRaw: unknown;
      if (typeof rawOpt === 'string') {
        optLabelRaw = rawOpt;
      } else if (rawOpt && typeof rawOpt === 'object' && !Array.isArray(rawOpt)) {
        const o = rawOpt as Record<string, unknown>;
        optIdRaw = o.id ?? o.value;
        optLabelRaw = o.label ?? o.title ?? o.name;
        optDescRaw = o.description ?? o.hint;
      } else {
        continue;
      }
      const optLabel = cleanText(optLabelRaw, 80);
      if (!optLabel) continue;
      const optId = allocateUniqueId(cleanId(optIdRaw, `opt-${oi + 1}`, 60), usedOptionIds, oi + 1, 60);
      const description = cleanText(optDescRaw, 140);
      optionsList.push({
        id: optId,
        label: optLabel,
        ...(description ? { description } : {}),
      });
    }

    if (optionsList.length < 2) continue;

    const groupId = allocateUniqueId(cleanId(g.id, `group-${groups.length + 1}`, 60), usedGroupIds, groups.length + 1, 60);
    const selectionMode: 'single' | 'multi' =
      g.selectionMode === 'multi' || g.multi === true || g.multiple === true ? 'multi' : 'single';

    const validIds = new Set(optionsList.map((opt) => opt.id));
    const rawDefaults: unknown[] = Array.isArray(g.defaultOptionIds)
      ? g.defaultOptionIds
      : Array.isArray(g.defaults)
        ? g.defaults
        : typeof g.defaultOptionId === 'string'
          ? [g.defaultOptionId]
          : typeof g.default === 'string'
            ? [g.default]
            : [];
    const matchedDefaults: string[] = [];
    for (const candidate of rawDefaults) {
      if (typeof candidate !== 'string') continue;
      const trimmed = candidate.trim();
      const matched = validIds.has(trimmed)
        ? trimmed
        : optionsList.find((opt) => opt.id === cleanId(trimmed, '', 60) || opt.label.toLowerCase() === trimmed.toLowerCase())?.id;
      if (matched && !matchedDefaults.includes(matched)) {
        matchedDefaults.push(matched);
      }
    }
    const defaultOptionIds =
      matchedDefaults.length > 0
        ? selectionMode === 'single'
          ? [matchedDefaults[0]]
          : matchedDefaults
        : [optionsList[0].id];

    groups.push({
      id: groupId,
      label,
      selectionMode,
      options: optionsList,
      defaultOptionIds,
    });
  }

  if (groups.length === 0) return undefined;

  const id = cleanId(obj.id, fallbackId, 80);
  const subtitle = cleanText(obj.subtitle, 240);
  const defaultActionLabel = cleanText(obj.defaultActionLabel, 60) ?? DEFAULT_CHOICE_CARD_ACTION_LABEL;
  const confirmActionLabel = cleanText(obj.confirmActionLabel, 60);

  return {
    id,
    title,
    ...(subtitle ? { subtitle } : {}),
    groups,
    defaultActionLabel,
    ...(confirmActionLabel ? { confirmActionLabel } : {}),
  };
}

export function hasStreamingChoiceCardFence(text: string): boolean {
  return Boolean(text && text.includes('```') && CHOICE_CARD_FENCE_START_RE.test(text));
}

function isChoiceCardFenceTagPrefix(rawTag: string): boolean {
  const lower = rawTag.toLowerCase();
  if (!lower) return true;
  return CHOICE_CARD_FENCE_TAGS.some((tag) => tag.startsWith(lower));
}

export function stripStreamingChoiceCardFence(text: string): string {
  if (!text || !text.includes('`')) return text;
  let next = text.replace(CHOICE_CARD_COMPLETE_FENCE_RE, '').replace(CHOICE_CARD_OPEN_TAIL_RE, '');
  const tripleMatch = /```([a-zA-Z0-9_-]*)[ \t]*$/.exec(next);
  if (tripleMatch && isChoiceCardFenceTagPrefix(tripleMatch[1])) {
    const prefix = next.slice(0, tripleMatch.index);
    if (((prefix.match(/```/g)?.length ?? 0) % 2) === 0) {
      next = prefix;
    }
  }
  if (next === text) return text;
  return next.replace(/\n{3,}/g, '\n\n').trim();
}

export function extractChoiceCardFromText(
  rawText: string,
  options: { allowChoiceCard?: boolean; fallbackId?: string } = {},
): { text: string; choiceCard?: AgentChoiceCard } {
  if (!rawText || !rawText.includes('```')) {
    return { text: rawText };
  }

  const allow = options.allowChoiceCard !== false;
  let parsedCard: AgentChoiceCard | undefined;
  let matchedAny = false;

  let stripped = rawText.replace(CHOICE_CARD_COMPLETE_FENCE_RE, (_full, body: string) => {
    matchedAny = true;
    if (allow && !parsedCard && typeof body === 'string' && body.trim()) {
      try {
        parsedCard = sanitizeChoiceCard(JSON.parse(body.trim()), options.fallbackId);
      } catch {
        // Ignore malformed JSON fence and strip cleanly
      }
    }
    return '';
  });

  if (CHOICE_CARD_OPEN_TAIL_RE.test(stripped)) {
    matchedAny = true;
    stripped = stripped.replace(CHOICE_CARD_OPEN_TAIL_RE, '');
  }

  const partialMatch = /```([a-zA-Z0-9_-]+)[ \t]*$/.exec(stripped);
  if (partialMatch && isChoiceCardFenceTagPrefix(partialMatch[1])) {
    const prefix = stripped.slice(0, partialMatch.index);
    if (((prefix.match(/```/g)?.length ?? 0) % 2) === 0) {
      matchedAny = true;
      stripped = prefix;
    }
  }

  if (!matchedAny) return { text: rawText };
  return {
    text: stripped.replace(/\n{3,}/g, '\n\n').trim(),
    ...(parsedCard ? { choiceCard: parsedCard } : {}),
  };
}

export function resolveChoiceCardDefaultSelections(card: AgentChoiceCard): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const group of card.groups) {
    result[group.id] = [...group.defaultOptionIds];
  }
  return result;
}

export function summarizeChoiceCardSelections(
  card: AgentChoiceCard,
  selections: Record<string, string[]>,
): Array<{ groupId: string; groupLabel: string; optionLabels: string[] }> {
  const items: Array<{ groupId: string; groupLabel: string; optionLabels: string[] }> = [];
  for (const group of card.groups) {
    const pickedIds = selections[group.id] ?? group.defaultOptionIds;
    const labels = pickedIds
      .map((id) => group.options.find((opt) => opt.id === id)?.label)
      .filter((label): label is string => Boolean(label));
    if (labels.length > 0) {
      items.push({ groupId: group.id, groupLabel: group.label, optionLabels: labels });
    }
  }
  return items;
}

// ==================== Session Summaries, Error Classification & Agent Selection ====================

export function summarizeAgentSession(session: AgentSession, projectName?: string): AgentTaskSummary {
  const visibleMessages = session.messages.filter((m) => m.role !== 'tool' && m.role !== 'reasoning');
  const lastTurnId = visibleMessages.filter((m) => m.role === 'user').at(-1)?.id ?? visibleMessages.at(-1)?.id;
  return {
    id: session.id,
    projectId: session.projectId,
    ...(projectName ? { projectName } : {}),
    ...(session.canvasId ? { canvasId: session.canvasId } : {}),
    title: session.title,
    ...(session.pinned ? { pinned: true } : {}),
    agentId: session.agentId,
    modelId: session.modelId,
    ...(session.reasoning ? { reasoning: session.reasoning } : {}),
    state: session.state ?? 'idle',
    messageCount: visibleMessages.length,
    ...(session.queuedMessages?.length ? { queuedCount: session.queuedMessages.length } : {}),
    ...(lastTurnId ? { lastTurnId } : {}),
    ...(session.turnActivity?.label ? { activeLabel: session.turnActivity.label } : {}),
    updatedAt: session.updatedAt,
    createdAt: session.createdAt,
  };
}

export function classifyAgentErrorCode(rawError: string): AgentErrorCode {
  const msg = rawError || '';
  if (
    /\b(?:auth(?:enticat(?:e|ed|es|ing|ion))?|credentials?|not logged in|signed out|sign in|log in|unauthorized|unauthenticated|401|expired token)\b/i.test(
      msg,
    )
  ) {
    return 'AUTH_ERROR';
  }
  if (/\b(?:timed?\s*out|timeout|deadline exceeded)\b/i.test(msg)) {
    return 'TIMEOUT';
  }
  if (/\b(?:rate[- ]?limit|429|too many requests|quota exceeded|insufficient_quota)\b/i.test(msg)) {
    return 'RATE_LIMITED';
  }
  if (/\b(?:cancelled|canceled|aborted|stopped)\b/i.test(msg)) {
    return 'ABORTED';
  }
  if (/\b(?:ENOENT|not installed|spawn\s|could not start)\b/i.test(msg)) {
    return 'SPAWN_FAILED';
  }
  if (/\bexited\b/i.test(msg)) {
    return 'PROCESS_EXITED';
  }
  return 'UNKNOWN';
}

export function agentSupportsOpenTvTools(agent: Pick<LocalAgentInfo, 'id' | 'supportsMcp' | 'acpArgs' | 'acpBin'>): boolean {
  if (agent.id === 'opentv-native' || agent.id === 'codex' || agent.id === 'claude' || agent.id === 'openclaude') {
    return true;
  }
  return Boolean(agent.supportsMcp || agent.acpArgs !== undefined || agent.acpBin);
}

export function pickPreferredLocalAgent(
  agents: readonly LocalAgentInfo[],
  explicitDefault?: { agentId: string } | null,
): LocalAgentInfo | null {
  if (explicitDefault?.agentId) {
    const chosen = agents.find((a) => a.id === explicitDefault.agentId && a.installed && a.auth !== 'missing');
    if (chosen) return chosen;
  }
  const runnable = agents.filter((a) => a.installed && a.auth !== 'missing');
  if (!runnable.length) return null;
  const verified = runnable.filter(
    (a) => !a.discoveryError && (Boolean(a.connectedAt) || a.auth === 'ready' || (a.modelItems?.length ?? a.models.length) > 0),
  );
  if (verified.length > 0) {
    return verified.find((a) => a.auth === 'ready') ?? verified[0];
  }
  return runnable.find((a) => !a.discoveryError) ?? runnable[0];
}

export function formatReasoningLabel(level: string, isZh = false): string {
  const norm = (level || 'default').trim().toLowerCase();
  const mapZh: Record<string, string> = {
    default: '默认',
    off: '关闭',
    none: '关闭',
    minimal: '极简',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '极高',
    extra: '极高',
    max: '最高',
  };
  const mapEn: Record<string, string> = {
    default: 'Default',
    off: 'Off',
    none: 'Off',
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra',
    extra: 'Extra',
    max: 'Max',
  };
  return (isZh ? mapZh[norm] : mapEn[norm]) ?? (level.charAt(0).toUpperCase() + level.slice(1));
}

export function getAgentModelItems(agent: Pick<LocalAgentInfo, 'models' | 'modelItems'> | undefined): AgentModelOption[] {
  if (!agent) return [];
  if (agent.modelItems && agent.modelItems.length > 0) return agent.modelItems;
  return (agent.models ?? []).map((id) => ({ id, label: id, source: 'cli' as const }));
}

export function matchSupportedReasoning(
  levels: readonly string[] | undefined,
  candidate: string | undefined,
): string | null {
  if (!levels?.length || !candidate || candidate === 'default') return null;
  if (levels.includes(candidate)) return candidate;
  const lower = candidate.toLowerCase();
  const ci = levels.find((item) => item.toLowerCase() === lower);
  if (ci) return ci;
  if (lower === 'xhigh' || lower === 'extra') {
    const alias = levels.find((item) => ['xhigh', 'extra', 'max'].includes(item.toLowerCase()));
    if (alias) return alias;
  }
  if (lower === 'none' || lower === 'off') {
    const alias = levels.find((item) => ['none', 'off'].includes(item.toLowerCase()));
    if (alias) return alias;
  }
  return null;
}

export function isReadOnlyAgentTool(event?: AgentToolEvent): boolean {
  if (!event) return false;
  if (event.status === 'running' || event.status === 'failed') return false;
  if (event.readOnly === true) return true;
  return event.category === 'file_read' || event.category === 'search';
}

/**
 * Legacy sessions created before canvas binding persisted `canvasId: undefined`.
 * Attach them only to `'canvas-1'` while `'canvas-1'` still exists, so newly created
 * canvases (e.g. Canvas 2) never adopt unbound history even if `'canvas-1'` is deleted.
 */
export function resolveLegacyCanvasId(
  canvases?: ReadonlyArray<{ id: string }>,
): string | undefined {
  return canvases?.some((c) => c.id === 'canvas-1') ? 'canvas-1' : undefined;
}

export function sessionBelongsToCanvas(
  session: Pick<AgentSession, 'canvasId'>,
  targetCanvasId: string | null | undefined,
  legacyCanvasId?: string,
): boolean {
  const target = targetCanvasId?.trim();
  if (!target) return false;
  const bound = session.canvasId?.trim();
  if (bound) return bound === target;
  return Boolean(legacyCanvasId && target === legacyCanvasId);
}

/**
 * Guards store updates against out-of-order HTTP/SSE session snapshots without
 * blocking legitimate same-millisecond idle/failed -> running transitions.
 */
export function isSessionSnapshotStale(
  existing: Pick<AgentSession, 'updatedAt' | 'messages' | 'state' | 'turnActivity'> | undefined,
  incoming: Pick<AgentSession, 'updatedAt' | 'messages' | 'state' | 'turnActivity'>,
): boolean {
  if (!existing) return false;
  const existingTs = new Date(existing.updatedAt).getTime();
  const incomingTs = new Date(incoming.updatedAt).getTime();
  if (Number.isFinite(existingTs) && Number.isFinite(incomingTs)) {
    if (incomingTs < existingTs) return true;
    if (incomingTs > existingTs) return false;
  }
  if (incoming.messages.length < existing.messages.length) return true;
  if (incoming.messages.length > existing.messages.length) return false;

  const existingLast = existing.messages.at(-1);
  const incomingLast = incoming.messages.at(-1);
  if (existingLast && incomingLast && existingLast.id === incomingLast.id) {
    if (existingLast.role === 'assistant' && !existingLast.streaming && Boolean(incomingLast.streaming)) {
      return true;
    }
    if (
      existing.state !== 'running' &&
      incoming.state === 'running' &&
      Boolean(incoming.turnActivity) &&
      !existing.turnActivity
    ) {
      return true;
    }
  }
  return false;
}
