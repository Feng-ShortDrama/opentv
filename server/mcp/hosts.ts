import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mcpArgs, REPO_ROOT } from '../paths.ts';
import { promisify } from 'node:util';
import type { StdioMcpTransportConfig } from './doctor.ts';
import { DEFAULT_OPENTV_PORT, resolveOpenTvHome } from './runtime-state.ts';

const execFileAsync = promisify(execFile);

export const OPENTV_REPO_ROOT = REPO_ROOT;

export const MCP_SERVER_NAME = 'opentv';
export const DEFAULT_MCP_TOOL_TIMEOUT_SEC = 1200;
export const OPENTV_INSTALLER_OWNER = '@opentv/installer';
export const SUPPORTED_MCP_HOSTS = ['codex', 'claude', 'agy', 'cursor', 'opencode'] as const;
export type SupportedMcpHost = (typeof SUPPORTED_MCP_HOSTS)[number];

export const GENERIC_HOST_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const PROTOTYPE_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype));

export class McpSetupError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'McpSetupError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function normalizeMcpHost(rawHost: string): string {
  const lowered = rawHost.trim().toLowerCase();
  if (lowered === 'claude-code') return 'claude';
  if (lowered === 'antigravity') return 'agy';
  return lowered;
}

export function isSupportedMcpHost(host: string): host is SupportedMcpHost {
  return (SUPPORTED_MCP_HOSTS as readonly string[]).includes(host);
}

export function isGenericHostName(host: string): boolean {
  return GENERIC_HOST_PATTERN.test(host) && !PROTOTYPE_KEYS.has(host);
}

function isPlainNodeBinaryPath(candidate: string): boolean {
  const base = path.basename(candidate).toLowerCase();
  return base === 'node' || base === 'node.exe';
}

function isExecutableSync(candidate: string): boolean {
  try {
    if (!existsSync(candidate) || !statSync(candidate).isFile()) return false;
    if (process.platform !== 'win32') {
      accessSync(candidate, constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

export function resolveExternalNodeRuntime(options: {
  explicitNodeBinary?: string;
  env?: NodeJS.ProcessEnv;
  execPath?: string;
  platform?: NodeJS.Platform;
  isElectron?: boolean;
} = {}): { command: string; env?: Record<string, string> } {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const runningInElectron =
    options.isElectron ??
    Boolean(
      (process.versions as Record<string, string | undefined>).electron ||
        env.ELECTRON_RUN_AS_NODE === '1' ||
        !isPlainNodeBinaryPath(execPath),
    );

  const explicit = options.explicitNodeBinary?.trim() || env.OPENTV_NODE_BINARY?.trim();
  if (explicit) {
    return isPlainNodeBinaryPath(explicit)
      ? { command: explicit }
      : { command: explicit, env: { ELECTRON_RUN_AS_NODE: '1' } };
  }

  if (!runningInElectron && isPlainNodeBinaryPath(execPath)) {
    return { command: execPath };
  }

  const exeName = platform === 'win32' ? 'node.exe' : 'node';
  const pathDirs = (env.PATH || '').split(platform === 'win32' ? ';' : path.delimiter).filter(Boolean);
  const homeDir = env.HOME || env.USERPROFILE || os.homedir();
  const extraDirs =
    platform === 'win32'
      ? [
          path.join(env.ProgramFiles || 'C:\\Program Files', 'nodejs'),
          path.join(env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'), 'Programs', 'nodejs'),
        ]
      : [
          '/opt/homebrew/bin',
          '/usr/local/bin',
          path.join(homeDir, '.volta', 'bin'),
          path.join(homeDir, '.asdf', 'shims'),
          path.join(homeDir, '.local', 'bin'),
        ];

  for (const dir of [...new Set([...pathDirs, ...extraDirs])]) {
    const candidate = path.join(dir, exeName);
    if (isExecutableSync(candidate)) {
      return { command: candidate };
    }
  }

  // Fallback to Electron runtime with explicit ELECTRON_RUN_AS_NODE=1 so external hosts still work.
  return { command: execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

export interface HostInstallRecord {
  transport: 'stdio' | 'http';
  configFile?: string;
  skillsDirectory?: string;
  launcherPath: string;
  endpoint?: string;
  updatedAt: string;
}

export interface OpenTvInstallState {
  managedBy: string;
  repoRoot: string;
  launcherPath: string;
  projectsDir: string;
  hosts: Record<string, HostInstallRecord>;
}

export interface SetupMcpHostOptions {
  host: string;
  transport?: 'stdio' | 'http';
  endpoint?: string;
  repoRoot?: string;
  home?: string;
  projectsDir?: string;
  configFile?: string;
  skillsDirectory?: string;
  installSkills?: boolean;
  dryRun?: boolean;
  force?: boolean;
  useCli?: boolean;
  nodeBinary?: string;
  env?: NodeJS.ProcessEnv;
}

export interface SetupMcpHostResult {
  ok: boolean;
  host: string;
  adapter: SupportedMcpHost | 'generic';
  transport: 'stdio' | 'http';
  dryRun: boolean;
  serverName: string;
  launcherPath: string;
  endpoint: string;
  configFile?: string;
  skillsDirectory?: string;
  installedSkills: string[];
  registrationMode: 'managed-file' | 'host-cli' | 'agent-handoff';
  transportConfig: StdioMcpTransportConfig | { type: 'http'; url: string };
  agentRegistration?: {
    serverName: string;
    transport: StdioMcpTransportConfig | { type: 'http'; url: string };
    skillsDirectory?: string;
  };
  notes: string[];
}

async function readJsonStrict<T>(filePath: string): Promise<T | null> {
  if (!existsSync(filePath)) return null;
  const raw = await readFile(filePath, 'utf8');
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    throw new McpSetupError(
      'MCP_CONFIG_INVALID',
      `Invalid JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      400,
    );
  }
}

async function readJsonTolerant<T>(filePath: string): Promise<T | null> {
  if (!existsSync(filePath)) return null;
  try {
    const raw = await readFile(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeTextAtomic(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(tmpPath, content, 'utf8');
    await rename(tmpPath, filePath);
  } finally {
    await rm(tmpPath, { force: true }).catch(() => undefined);
  }
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await writeTextAtomic(filePath, JSON.stringify(data, null, 2) + '\n');
}

export function buildManagedLauncherSource(options: {
  repoRoot: string;
  projectsDir: string;
}): string {
  const repoRoot = path.resolve(options.repoRoot);
  const projectsDir = path.resolve(options.projectsDir);
  return [
    '#!/usr/bin/env node',
    '// Managed by @opentv/installer — fixed local MCP launcher.',
    '// Keeps host MCP configuration stable across OpenTV desktop/server restarts.',
    "import { spawn } from 'node:child_process';",
    '',
    `const REPO_ROOT = ${JSON.stringify(repoRoot)};`,
    `const MCP_ARGS = ${JSON.stringify(mcpArgs(repoRoot))};`,
    `const DEFAULT_PROJECTS_DIR = ${JSON.stringify(projectsDir)};`,
    '',
    'const env = {',
    '  ...process.env,',
    '  OPENTV_PROJECTS_DIR: process.env.OPENTV_PROJECTS_DIR || DEFAULT_PROJECTS_DIR,',
    '};',
    '',
    "const child = spawn(process.execPath, MCP_ARGS, {",
    '  cwd: REPO_ROOT,',
    "  stdio: 'inherit',",
    '  env,',
    '  windowsHide: true,',
    '});',
    '',
    "for (const sig of ['SIGINT', 'SIGTERM']) {",
    '  process.on(sig, () => {',
    '    if (child.exitCode === null) {',
    '      try { child.kill(sig); } catch {}',
    '    }',
    '  });',
    '}',
    '',
    "child.on('error', (error) => {",
    '  process.stderr.write(`[opentv-launcher] ${error.message}\\n`);',
    '  process.exit(1);',
    '});',
    '',
    "child.on('exit', (code, signal) => {",
    '  if (signal) {',
    '    process.kill(process.pid, signal);',
    '    return;',
    '  }',
    '  process.exit(code ?? 0);',
    '});',
    '',
  ].join('\n');
}

function defaultHostConfigPath(host: SupportedMcpHost, env: NodeJS.ProcessEnv): string {
  const homeDir = env.HOME || env.USERPROFILE || os.homedir();
  switch (host) {
    case 'codex': {
      const codexHome = env.CODEX_HOME?.trim() || path.join(homeDir, '.codex');
      return path.join(codexHome, 'config.toml');
    }
    case 'claude': {
      const claudeDir = env.CLAUDE_CONFIG_DIR?.trim();
      return claudeDir
        ? path.join(claudeDir, '.claude.json')
        : path.join(homeDir, '.claude.json');
    }
    case 'agy': {
      const agyDir = env.AGY_CONFIG_DIR?.trim() || path.join(homeDir, '.gemini', 'config');
      return path.join(agyDir, 'mcp_config.json');
    }
    case 'cursor': {
      const cursorDir = env.CURSOR_CONFIG_DIR?.trim() || path.join(homeDir, '.cursor');
      return path.join(cursorDir, 'mcp.json');
    }
    case 'opencode': {
      const ocDir = env.OPENCODE_CONFIG_DIR?.trim() || path.join(homeDir, '.config', 'opencode');
      return path.join(ocDir, 'opencode.json');
    }
  }
}

function defaultHostSkillsDir(host: string, env: NodeJS.ProcessEnv): string {
  const homeDir = env.HOME || env.USERPROFILE || os.homedir();
  if (host === 'claude') {
    return path.join(env.CLAUDE_CONFIG_DIR?.trim() || path.join(homeDir, '.claude'), 'skills');
  }
  return path.join(homeDir, '.agents', 'skills');
}

function normalizeForMatch(value: string): string {
  const unified = value.replaceAll('\\', '/');
  return process.platform === 'win32' ? unified.toLowerCase() : unified;
}

function collectStringLeaves(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStringLeaves(item, out);
    return out;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStringLeaves(v, out);
    }
  }
  return out;
}

function extractTomlStringValues(sectionText: string): string[] {
  const values: string[] = [];
  const tokenRe = /"((?:\\.|[^"\\])*)"|'([^']*)'/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(sectionText)) !== null) {
    if (match[1] !== undefined) {
      try {
        values.push(JSON.parse(`"${match[1]}"`) as string);
      } catch {
        values.push(match[1]);
      }
    } else if (match[2] !== undefined) {
      values.push(match[2]);
    }
  }
  return values;
}

export function isOwnedEntry(
  existing: unknown,
  saved: HostInstallRecord | undefined,
  launcherPath: string,
  endpoint: string,
  repoRoot: string,
): boolean {
  if (existing === null || existing === undefined) return true;
  const ownedMarkers = [
    launcherPath,
    endpoint,
    path.join(repoRoot, 'mcp', 'index.ts'),
    path.join(repoRoot, 'mcp', 'index.mjs'),
    `127.0.0.1:${DEFAULT_OPENTV_PORT}/mcp`,
    saved?.launcherPath,
    saved?.endpoint,
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .map(normalizeForMatch);

  const candidates =
    typeof existing === 'string'
      ? extractTomlStringValues(existing).map(normalizeForMatch)
      : collectStringLeaves(existing).map(normalizeForMatch);

  return candidates.some((candidate) =>
    ownedMarkers.some((marker) => candidate === marker || candidate.includes(marker)),
  );
}

function parseTomlHeaderSegments(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('[') || trimmed.startsWith('[[')) return null;
  const closeIdx = trimmed.indexOf(']');
  if (closeIdx < 0) return null;
  const after = trimmed.slice(closeIdx + 1).trim();
  if (after && !after.startsWith('#')) return null;

  const inner = trimmed.slice(1, closeIdx);
  const segments: string[] = [];
  let i = 0;
  while (i < inner.length) {
    while (i < inner.length && /\s/.test(inner[i]!)) i++;
    if (i >= inner.length) break;
    const ch = inner[i]!;
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let token = '';
      i++;
      while (i < inner.length && inner[i] !== quote) {
        if (quote === '"' && inner[i] === '\\' && i + 1 < inner.length) {
          token += inner[i + 1];
          i += 2;
        } else {
          token += inner[i];
          i++;
        }
      }
      if (inner[i] !== quote) return null;
      i++;
      segments.push(token);
    } else {
      let start = i;
      while (i < inner.length && inner[i] !== '.' && !/\s/.test(inner[i]!)) i++;
      segments.push(inner.slice(start, i));
    }
    while (i < inner.length && /\s/.test(inner[i]!)) i++;
    if (i < inner.length) {
      if (inner[i] !== '.') return null;
      i++;
    }
  }
  return segments.length > 0 ? segments : null;
}

function isTargetMcpTable(segments: string[] | null, serverName: string): boolean {
  return Boolean(
    segments &&
      segments.length >= 2 &&
      segments[0] === 'mcp_servers' &&
      segments[1] === serverName,
  );
}

export function readCodexTomlSection(tomlText: string, serverName: string): string | null {
  const lines = tomlText.split(/\r?\n/);
  const captured: string[] = [];
  let insideTarget = false;

  for (const line of lines) {
    const segments = parseTomlHeaderSegments(line);
    if (segments) {
      insideTarget = isTargetMcpTable(segments, serverName);
    }
    if (insideTarget) {
      captured.push(line);
    }
  }
  return captured.length > 0 ? captured.join('\n') : null;
}

export function upsertCodexTomlSection(
  existingToml: string,
  serverName: string,
  transport: StdioMcpTransportConfig | { type: 'http'; url: string },
): string {
  const blockLines = [`[mcp_servers.${serverName}]`];
  if ('url' in transport) {
    blockLines.push(`url = ${JSON.stringify(transport.url)}`);
    blockLines.push(`tool_timeout_sec = ${DEFAULT_MCP_TOOL_TIMEOUT_SEC}`);
  } else {
    blockLines.push(`command = ${JSON.stringify(transport.command)}`);
    blockLines.push(`args = ${JSON.stringify(transport.args)}`);
    blockLines.push(`tool_timeout_sec = ${DEFAULT_MCP_TOOL_TIMEOUT_SEC}`);
    if (transport.env && Object.keys(transport.env).length > 0) {
      blockLines.push('');
      blockLines.push(`[mcp_servers.${serverName}.env]`);
      for (const [k, v] of Object.entries(transport.env)) {
        blockLines.push(`${JSON.stringify(k)} = ${JSON.stringify(v)}`);
      }
    }
  }

  const normalized = existingToml.replace(/\r\n/g, '\n');
  const lines = normalized.length ? normalized.split('\n') : [];
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  const out: string[] = [];
  let insideTarget = false;
  let insertedAt = -1;

  for (const line of lines) {
    const segments = parseTomlHeaderSegments(line);
    if (segments) {
      if (isTargetMcpTable(segments, serverName)) {
        if (insertedAt < 0) {
          insertedAt = out.length;
          out.push(...blockLines);
        }
        insideTarget = true;
        continue;
      }
      if (insideTarget && out.length > 0 && out[out.length - 1] !== '') {
        out.push('');
      }
      insideTarget = false;
    }
    if (!insideTarget) {
      out.push(line);
    }
  }

  if (insertedAt < 0) {
    while (out.length > 0 && out[out.length - 1] === '') {
      out.pop();
    }
    if (out.length > 0) {
      out.push('');
    }
    out.push(...blockLines);
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out.join('\n') + '\n';
}

interface PlannedSkillCopy {
  skillName: string;
  srcDir: string;
  targetDir: string;
}

async function planManagedSkillCopies(options: {
  repoRoot: string;
  skillsDirectory: string;
  force: boolean;
}): Promise<PlannedSkillCopy[]> {
  const sourceSkillsRoot = path.join(options.repoRoot, 'skills');
  if (!existsSync(sourceSkillsRoot)) return [];
  const entries = (await readdir(sourceSkillsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();

  const plan: PlannedSkillCopy[] = [];
  for (const skillName of entries) {
    const srcDir = path.resolve(sourceSkillsRoot, skillName);
    if (!existsSync(path.join(srcDir, 'SKILL.md'))) continue;
    const targetDir = path.resolve(options.skillsDirectory, skillName);
    if (targetDir === srcDir) {
      throw new McpSetupError(
        'MCP_CONFIG_INVALID',
        `Skills destination (${targetDir}) points to the repository source skills directory. Choose a separate --skills-dir.`,
        400,
      );
    }
    if (existsSync(targetDir)) {
      const marker = await readJsonTolerant<{ managedBy?: string }>(
        path.join(targetDir, 'opentv-install.json'),
      );
      if (marker?.managedBy !== OPENTV_INSTALLER_OWNER && !options.force) {
        throw new McpSetupError(
          'MCP_OWNERSHIP_CONFLICT',
          `Existing skill "${skillName}" at ${targetDir} is not owned by OpenTV installer. Pass --force to overwrite.`,
          409,
        );
      }
    }
    plan.push({ skillName, srcDir, targetDir });
  }
  return plan;
}

async function applyManagedSkillCopies(
  plan: PlannedSkillCopy[],
  options: { skillsDirectory: string; home: string; repoRoot: string; host: string },
): Promise<void> {
  if (plan.length === 0) return;
  await mkdir(options.skillsDirectory, { recursive: true });
  for (const item of plan) {
    await rm(item.targetDir, { recursive: true, force: true });
    await cp(item.srcDir, item.targetDir, { recursive: true });
    await writeJsonAtomic(path.join(item.targetDir, 'opentv-install.json'), {
      managedBy: OPENTV_INSTALLER_OWNER,
      installHome: options.home,
      repoRoot: options.repoRoot,
      host: options.host,
      updatedAt: new Date().toISOString(),
    });
  }
}

let setupQueue: Promise<unknown> = Promise.resolve();

export async function setupMcpHost(options: SetupMcpHostOptions): Promise<SetupMcpHostResult> {
  const run = setupQueue.catch(() => undefined).then(() => setupMcpHostUnlocked(options));
  setupQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function setupMcpHostUnlocked(options: SetupMcpHostOptions): Promise<SetupMcpHostResult> {
  const env = options.env ?? process.env;
  const host = normalizeMcpHost(options.host);
  if (!isSupportedMcpHost(host) && !isGenericHostName(host)) {
    throw new McpSetupError(
      'MCP_HOST_INVALID',
      `Unsupported host "${options.host}". Use ${SUPPORTED_MCP_HOSTS.join('|')} or a lowercase Agent name (e.g. windsurf).`,
      400,
    );
  }

  const transportMode = options.transport ?? 'stdio';
  if (transportMode !== 'stdio' && transportMode !== 'http') {
    throw new McpSetupError(
      'MCP_TRANSPORT_INVALID',
      `Invalid transport "${String(transportMode)}". Expected "stdio" or "http".`,
      400,
    );
  }

  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const home = path.resolve(options.home ?? resolveOpenTvHome(env));
  const projectsDir = path.resolve(
    options.projectsDir ?? env.OPENTV_PROJECTS_DIR ?? path.join(os.homedir(), 'OpenTVProjects'),
  );
  const endpoint = (
    options.endpoint?.trim() || `http://127.0.0.1:${DEFAULT_OPENTV_PORT}/mcp`
  ).replace(/\/+$/, '');
  const launcherPath = path.join(home, 'run-mcp.mjs');
  const statePath = path.join(home, 'install-state.json');
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const notes: string[] = [];

  const nodeRuntime = resolveExternalNodeRuntime({
    explicitNodeBinary: options.nodeBinary,
    env,
  });

  const transportConfig: StdioMcpTransportConfig | { type: 'http'; url: string } =
    transportMode === 'http'
      ? { type: 'http', url: endpoint }
      : {
          type: 'stdio',
          command: nodeRuntime.command,
          args: [launcherPath],
          ...(nodeRuntime.env ? { env: nodeRuntime.env } : {}),
        };

  const rawState = await readJsonTolerant<Partial<OpenTvInstallState>>(statePath);
  const prevHosts =
    rawState?.hosts && typeof rawState.hosts === 'object' && !Array.isArray(rawState.hosts)
      ? { ...(rawState.hosts as Record<string, HostInstallRecord>) }
      : {};
  const prevState: OpenTvInstallState = {
    managedBy: OPENTV_INSTALLER_OWNER,
    repoRoot: typeof rawState?.repoRoot === 'string' ? rawState.repoRoot : repoRoot,
    launcherPath: typeof rawState?.launcherPath === 'string' ? rawState.launcherPath : launcherPath,
    projectsDir: typeof rawState?.projectsDir === 'string' ? rawState.projectsDir : projectsDir,
    hosts: prevHosts,
  };
  const savedHost = Object.hasOwn(prevState.hosts, host) ? prevState.hosts[host] : undefined;

  const skillsDirectory = options.installSkills
    ? path.resolve(options.skillsDirectory ?? defaultHostSkillsDir(host, env))
    : undefined;

  // Phase 1: Validate skills and host config ownership BEFORE performing any writes.
  const plannedSkills = skillsDirectory
    ? await planManagedSkillCopies({ repoRoot, skillsDirectory, force })
    : [];
  const installedSkills = plannedSkills.map((p) => p.skillName);

  if (!isSupportedMcpHost(host)) {
    const agentRegistration = {
      serverName: MCP_SERVER_NAME,
      transport: transportConfig,
      ...(skillsDirectory ? { skillsDirectory } : {}),
    };
    if (!dryRun) {
      await writeTextAtomic(launcherPath, buildManagedLauncherSource({ repoRoot, projectsDir }));
      if (skillsDirectory) {
        await applyManagedSkillCopies(plannedSkills, { skillsDirectory, home, repoRoot, host });
      }
      prevState.repoRoot = repoRoot;
      prevState.launcherPath = launcherPath;
      prevState.projectsDir = projectsDir;
      prevState.hosts[host] = {
        transport: transportMode,
        skillsDirectory,
        launcherPath,
        endpoint,
        updatedAt: new Date().toISOString(),
      };
      await writeJsonAtomic(statePath, prevState);
    }
    notes.push(
      `No dedicated config adapter for "${host}". Register agentRegistration in your Agent's MCP settings.`,
    );
    return {
      ok: true,
      host,
      adapter: 'generic',
      transport: transportMode,
      dryRun,
      serverName: MCP_SERVER_NAME,
      launcherPath,
      endpoint,
      skillsDirectory,
      installedSkills,
      registrationMode: 'agent-handoff',
      transportConfig,
      agentRegistration,
      notes,
    };
  }

  const configFile = path.resolve(options.configFile ?? defaultHostConfigPath(host, env));
  let registrationMode: 'managed-file' | 'host-cli' = 'managed-file';
  let commitHostConfig: () => Promise<void> = async () => undefined;

  if (host === 'codex') {
    const shouldTryCli = options.useCli === true && !options.configFile && !env.CODEX_HOME;
    let useCliCommit = false;
    let existingCliEntry: unknown = null;

    if (shouldTryCli && !dryRun) {
      try {
        const res = await execFileAsync('codex', ['mcp', 'get', MCP_SERVER_NAME, '--json'], {
          timeout: 8_000,
        });
        existingCliEntry = JSON.parse(res.stdout);
        useCliCommit = true;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (/No MCP server named ['"]opentv['"] found/i.test(msg)) {
          useCliCommit = true;
        } else {
          notes.push(`Codex CLI unavailable (${msg}); writing ${configFile} directly.`);
        }
      }
    }

    if (useCliCommit) {
      if (
        existingCliEntry &&
        !isOwnedEntry(existingCliEntry, savedHost, launcherPath, endpoint, repoRoot) &&
        !force
      ) {
        throw new McpSetupError(
          'MCP_OWNERSHIP_CONFLICT',
          'Existing Codex "opentv" MCP configuration is not owned by this installation. Pass --force to overwrite.',
          409,
        );
      }
      registrationMode = 'host-cli';
      commitHostConfig = async () => {
        if (existingCliEntry) {
          await execFileAsync('codex', ['mcp', 'remove', MCP_SERVER_NAME], { timeout: 8_000 });
        }
        if (transportMode === 'http') {
          await execFileAsync('codex', ['mcp', 'add', MCP_SERVER_NAME, '--url', endpoint], {
            timeout: 8_000,
          });
        } else {
          const envFlags = nodeRuntime.env
            ? Object.entries(nodeRuntime.env).flatMap(([k, v]) => ['--env', `${k}=${v}`])
            : [];
          await execFileAsync(
            'codex',
            ['mcp', 'add', MCP_SERVER_NAME, ...envFlags, '--', nodeRuntime.command, launcherPath],
            { timeout: 8_000 },
          );
        }
      };
    } else {
      const existingToml = existsSync(configFile) ? await readFile(configFile, 'utf8') : '';
      const existingSection = readCodexTomlSection(existingToml, MCP_SERVER_NAME);
      if (
        existingSection &&
        !isOwnedEntry(existingSection, savedHost, launcherPath, endpoint, repoRoot) &&
        !force
      ) {
        throw new McpSetupError(
          'MCP_OWNERSHIP_CONFLICT',
          `Existing Codex [mcp_servers.${MCP_SERVER_NAME}] in ${configFile} is not owned by this installation. Pass --force to overwrite.`,
          409,
        );
      }
      const nextToml = upsertCodexTomlSection(existingToml, MCP_SERVER_NAME, transportConfig);
      commitHostConfig = async () => {
        await writeTextAtomic(configFile, nextToml);
      };
    }
  } else if (host === 'claude' || host === 'agy' || host === 'cursor') {
    const existing = (await readJsonStrict<Record<string, any>>(configFile)) ?? {};
    if (typeof existing !== 'object' || Array.isArray(existing)) {
      throw new McpSetupError('MCP_CONFIG_INVALID', `Invalid JSON object in ${configFile}`, 400);
    }
    const existingServers = existing.mcpServers ?? {};
    if (typeof existingServers !== 'object' || Array.isArray(existingServers)) {
      throw new McpSetupError('MCP_CONFIG_INVALID', `Invalid mcpServers object in ${configFile}`, 400);
    }
    const currentEntry = existingServers[MCP_SERVER_NAME];
    if (
      currentEntry &&
      !isOwnedEntry(currentEntry, savedHost, launcherPath, endpoint, repoRoot) &&
      !force
    ) {
      throw new McpSetupError(
        'MCP_OWNERSHIP_CONFLICT',
        `Existing "${MCP_SERVER_NAME}" MCP entry in ${configFile} is not owned by this installation. Pass --force to overwrite.`,
        409,
      );
    }

    const stdioObj = {
      ...(host === 'claude' ? { type: 'stdio' } : {}),
      command: nodeRuntime.command,
      args: [launcherPath],
      ...(nodeRuntime.env ? { env: nodeRuntime.env } : {}),
      ...(host === 'agy' ? { timeoutSeconds: DEFAULT_MCP_TOOL_TIMEOUT_SEC } : {}),
    };
    const nextEntry =
      transportMode === 'http'
        ? host === 'claude'
          ? { type: 'http', url: endpoint }
          : host === 'agy'
            ? { url: endpoint, timeoutSeconds: DEFAULT_MCP_TOOL_TIMEOUT_SEC }
            : { url: endpoint }
        : stdioObj;

    const nextPayload = {
      ...existing,
      mcpServers: {
        ...existingServers,
        [MCP_SERVER_NAME]: nextEntry,
      },
    };
    commitHostConfig = async () => {
      await writeJsonAtomic(configFile, nextPayload);
    };
  } else if (host === 'opencode') {
    const existing = (await readJsonStrict<Record<string, any>>(configFile)) ?? {};
    if (typeof existing !== 'object' || Array.isArray(existing)) {
      throw new McpSetupError('MCP_CONFIG_INVALID', `Invalid JSON object in ${configFile}`, 400);
    }
    const existingMcp = existing.mcp ?? {};
    if (typeof existingMcp !== 'object' || Array.isArray(existingMcp)) {
      throw new McpSetupError('MCP_CONFIG_INVALID', `Invalid mcp object in ${configFile}`, 400);
    }
    const currentEntry = existingMcp[MCP_SERVER_NAME];
    if (
      currentEntry &&
      !isOwnedEntry(currentEntry, savedHost, launcherPath, endpoint, repoRoot) &&
      !force
    ) {
      throw new McpSetupError(
        'MCP_OWNERSHIP_CONFLICT',
        `Existing "${MCP_SERVER_NAME}" MCP entry in ${configFile} is not owned by this installation. Pass --force to overwrite.`,
        409,
      );
    }

    const nextEntry =
      transportMode === 'http'
        ? { type: 'remote', url: endpoint, enabled: true }
        : {
            type: 'local',
            command: [nodeRuntime.command, launcherPath],
            ...(nodeRuntime.env ? { environment: nodeRuntime.env } : {}),
            enabled: true,
          };

    const nextPayload = {
      ...existing,
      mcp: {
        ...existingMcp,
        [MCP_SERVER_NAME]: nextEntry,
      },
    };
    commitHostConfig = async () => {
      await writeJsonAtomic(configFile, nextPayload);
    };
  }

  // Phase 2: All validations passed — apply writes cleanly.
  if (!dryRun) {
    await writeTextAtomic(launcherPath, buildManagedLauncherSource({ repoRoot, projectsDir }));
    if (skillsDirectory) {
      await applyManagedSkillCopies(plannedSkills, { skillsDirectory, home, repoRoot, host });
    }
    await commitHostConfig();
    prevState.repoRoot = repoRoot;
    prevState.launcherPath = launcherPath;
    prevState.projectsDir = projectsDir;
    prevState.hosts[host] = {
      transport: transportMode,
      configFile,
      skillsDirectory,
      launcherPath,
      endpoint,
      updatedAt: new Date().toISOString(),
    };
    await writeJsonAtomic(statePath, prevState);
  }

  return {
    ok: true,
    host,
    adapter: host,
    transport: transportMode,
    dryRun,
    serverName: MCP_SERVER_NAME,
    launcherPath,
    endpoint,
    configFile,
    skillsDirectory,
    installedSkills,
    registrationMode,
    transportConfig,
    notes,
  };
}
