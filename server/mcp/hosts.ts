import { macHelperNames } from '../../shared/mac-helpers.ts';
import { execFile } from 'node:child_process';
import { atomicWrite as writeTextAtomic, withConfigLock } from '../agent-models/engine/io.ts';
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { desktopEnvironment } from '../../shared/api-environment.ts';
import { mcpArgs, REPO_ROOT } from '../paths.ts';
import { promisify } from 'node:util';
import type { StdioMcpTransportConfig } from './doctor.ts';
import { DEFAULT_OPENTV_PORT, resolveOpenTvHome } from './runtime-state.ts';

const execFileAsync = promisify(execFile);

export const OPENTV_REPO_ROOT = REPO_ROOT;

function readDefaultAppVersion(): string {
  const fromEnv = process.env.OPENTV_APP_VERSION?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === 'string' && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Packaged app-server bundles may omit package.json and supply OPENTV_APP_VERSION.
  }
  return '0.1.0';
}

export const MCP_SERVER_NAME = 'opentv';
export const DEFAULT_MCP_TOOL_TIMEOUT_SEC = 1200;
export const OPENTV_INSTALLER_OWNER = '@opentv/installer';
export const OPENTV_INSTALLER_APP_VERSION = readDefaultAppVersion();
export const SUPPORTED_MCP_HOSTS = [
  'codex',
  'claude',
  'claude-desktop',
  'agy',
  'cursor',
  'opencode',
] as const;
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
  if (lowered === 'claudedesktop' || lowered === 'claude_desktop') return 'claude-desktop';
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

export function isMacAppTranslocated(options: {
  platform?: NodeJS.Platform;
  execPath?: string;
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
} = {}): boolean {
  const platform = options.platform ?? process.platform;
  if (platform !== 'darwin') return false;
  const env = options.env ?? process.env;
  if (env.OPENTV_APP_TRANSLOCATED === '1') return true;
  const candidates = [options.execPath ?? process.execPath, options.repoRoot ?? OPENTV_REPO_ROOT];
  return candidates.some((candidate) =>
    typeof candidate === 'string' && candidate.replaceAll('\\', '/').includes('/AppTranslocation/'),
  );
}

export function isEphemeralLinuxAppImage(options: {
  platform?: NodeJS.Platform;
  execPath?: string;
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
} = {}): boolean {
  const platform = options.platform ?? process.platform;
  if (platform !== 'linux') return false;
  const env = options.env ?? process.env;
  if (env.APPIMAGE?.trim()) return true;
  const candidates = [options.execPath ?? process.execPath, options.repoRoot ?? OPENTV_REPO_ROOT];
  return candidates.some((candidate) =>
    typeof candidate === 'string' && candidate.replaceAll('\\', '/').includes('/.mount_'),
  );
}

export function resolveElectronHelperBinary(options: {
  platform?: NodeJS.Platform;
  execPath?: string;
  exists?: (candidate: string) => boolean;
} = {}): string {
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const exists = options.exists ?? existsSync;

  // On macOS, running the main .app binary with ELECTRON_RUN_AS_NODE=1 spawns
  // a second Dock icon; prefer the bundled Helper.app binary if present.
  if (platform === 'darwin') {
    const normalized = path.posix.resolve(execPath.replaceAll('\\', '/'));
    const macOsDir = path.posix.dirname(normalized);
    if (path.posix.basename(macOsDir) === 'MacOS') {
      const appName = path.posix.basename(normalized);
      const frameworksDir = path.posix.resolve(macOsDir, '..', 'Frameworks');
      for (const helper of macHelperNames(appName)) {
        const candidate = path.posix.join(frameworksDir, `${helper}.app`, 'Contents', 'MacOS', helper);
        if (exists(candidate)) {
          return candidate;
        }
      }
    }
  }

  return execPath;
}

export function resolveExternalNodeRuntime(options: {
  explicitNodeBinary?: string;
  env?: NodeJS.ProcessEnv;
  execPath?: string;
  platform?: NodeJS.Platform;
  isElectron?: boolean;
  exists?: (candidate: string) => boolean;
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

  const checkExecutable = options.exists ?? isExecutableSync;
  for (const dir of [...new Set([...pathDirs, ...extraDirs])]) {
    const candidate = path.join(dir, exeName);
    if (checkExecutable(candidate)) {
      return { command: candidate };
    }
  }

  // Fallback to Electron Helper (macOS) or Electron runtime with ELECTRON_RUN_AS_NODE=1.
  const helperCommand = resolveElectronHelperBinary({
    platform,
    execPath,
    exists: options.exists,
  });
  return { command: helperCommand, env: { ELECTRON_RUN_AS_NODE: '1' } };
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
  appVersion?: string;
  lastSyncedAt?: string;
  lastAutoConnectAt?: string;
  autoConnectedHosts?: string[];
  dismissedHosts?: string[];
  hosts: Record<string, HostInstallRecord>;
}

function normalizeHostList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const normalized = normalizeMcpHost(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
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
  launcherOnly?: boolean;
  useCli?: boolean;
  nodeBinary?: string;
  appVersion?: string;
  platform?: NodeJS.Platform;
  execPath?: string;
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

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await writeTextAtomic(filePath, JSON.stringify(data, null, 2) + '\n');
}

export function buildManagedLauncherSource(options: {
  repoRoot: string;
  projectsDir: string;
  desktopAppVersion?: string;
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
    // External hosts don't inherit the running Electron sidecar's environment.
    ...(options.desktopAppVersion ? [
      "  OPENTV_DESKTOP_APP: '1',",
      `  OPENTV_APP_VERSION: ${JSON.stringify(options.desktopAppVersion)},`,
    ] : []),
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

function managedLauncherForRuntime(
  repoRoot: string, projectsDir: string, env: NodeJS.ProcessEnv, appVersion: string,
): string {
  return buildManagedLauncherSource({
    repoRoot, projectsDir, desktopAppVersion: env.OPENTV_DESKTOP_APP === '1' ? appVersion : undefined,
  });
}

export function defaultHostConfigPath(
  host: SupportedMcpHost,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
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
    case 'claude-desktop': {
      const explicitFile = env.CLAUDE_DESKTOP_CONFIG_FILE?.trim();
      if (explicitFile) return explicitFile;
      const explicitDir = env.CLAUDE_DESKTOP_CONFIG_DIR?.trim();
      if (explicitDir) return path.join(explicitDir, 'claude_desktop_config.json');
      if (platform === 'darwin') {
        return path.join(homeDir, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
      }
      if (platform === 'win32') {
        return path.join(
          env.APPDATA || path.join(homeDir, 'AppData', 'Roaming'),
          'Claude',
          'claude_desktop_config.json',
        );
      }
      return path.join(
        env.XDG_CONFIG_HOME || path.join(homeDir, '.config'),
        'Claude',
        'claude_desktop_config.json',
      );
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

export function defaultHostSkillsDir(host: string, env: NodeJS.ProcessEnv = process.env): string {
  const homeDir = env.HOME || env.USERPROFILE || os.homedir();
  if (host === 'claude' || host === 'claude-desktop') {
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

function entryReferencesPath(raw: unknown, targetPath: string): boolean {
  const needle = normalizeForMatch(targetPath);
  if (!needle) return false;
  const candidates =
    typeof raw === 'string'
      ? extractTomlStringValues(raw).map(normalizeForMatch)
      : collectStringLeaves(raw).map(normalizeForMatch);
  return candidates.some((candidate) => candidate === needle || candidate.includes(needle));
}

function isMacMainAppElectronBinary(command: string | undefined, platform: NodeJS.Platform): boolean {
  if (platform !== 'darwin' || !command) return false;
  const normalized = normalizeForMatch(command);
  return normalized.includes('.app/Contents/MacOS/') && !normalized.includes('Helper.app/Contents/MacOS/');
}

function isTomlArrayTableHeader(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith('[[')) return false;
  const closeIdx = trimmed.indexOf(']]', 2);
  if (closeIdx <= 2) return false;
  const after = trimmed.slice(closeIdx + 2).trim();
  return !after || after.startsWith('#');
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
    } else if (isTomlArrayTableHeader(line)) {
      insideTarget = false;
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
    } else if (isTomlArrayTableHeader(line)) {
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

export function removeCodexTomlSection(existingToml: string, serverName: string): string {
  const normalized = existingToml.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return '';
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  const out: string[] = [];
  let insideTarget = false;
  for (const line of lines) {
    const segments = parseTomlHeaderSegments(line);
    if (segments) {
      if (isTargetMcpTable(segments, serverName)) {
        insideTarget = true;
        continue;
      }
      if (insideTarget) {
        while (out.length > 0 && out[out.length - 1] === '') {
          out.pop();
        }
        if (out.length > 0) {
          out.push('');
        }
        insideTarget = false;
      }
    } else if (isTomlArrayTableHeader(line)) {
      if (insideTarget) {
        while (out.length > 0 && out[out.length - 1] === '') {
          out.pop();
        }
        if (out.length > 0) {
          out.push('');
        }
        insideTarget = false;
      }
    }
    if (!insideTarget) {
      out.push(line);
    }
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out.length > 0 ? out.join('\n') + '\n' : '';
}

export async function listBundledSkills(repoRoot = OPENTV_REPO_ROOT): Promise<string[]> {
  const sourceSkillsRoot = path.join(repoRoot, 'skills');
  if (!existsSync(sourceSkillsRoot)) return [];
  const entries = (await readdir(sourceSkillsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
  return entries.filter((skillName) => existsSync(path.join(sourceSkillsRoot, skillName, 'SKILL.md')));
}

interface ManagedSkillMarker {
  managedBy?: string;
  origin?: string;
  repoRoot?: string;
  appVersion?: string;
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
  const entries = await listBundledSkills(options.repoRoot);
  if (entries.length === 0) return [];

  const plan: PlannedSkillCopy[] = [];
  for (const skillName of entries) {
    const srcDir = path.resolve(sourceSkillsRoot, skillName);
    const targetDir = path.resolve(options.skillsDirectory, skillName);
    if (targetDir === srcDir) {
      throw new McpSetupError(
        'MCP_CONFIG_INVALID',
        `Skills destination (${targetDir}) points to the repository source skills directory. Choose a separate --skills-dir.`,
        400,
      );
    }
    if (existsSync(targetDir)) {
      const marker = await readJsonTolerant<ManagedSkillMarker>(path.join(targetDir, 'opentv-install.json'));
      if (marker?.managedBy === OPENTV_INSTALLER_OWNER && marker.origin === 'hosted' && !options.force) continue;
      if (marker?.managedBy !== OPENTV_INSTALLER_OWNER && !options.force) {
        throw new McpSetupError(
          'MCP_OWNERSHIP_CONFLICT',
          `Existing skill "${skillName}" at ${targetDir} is not owned by OpenDesign TV installer. Pass --force to overwrite.`,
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
  options: { skillsDirectory: string; home: string; repoRoot: string; host: string; appVersion?: string },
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
      appVersion: options.appVersion ?? OPENTV_INSTALLER_APP_VERSION,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function installBundledSkillsToDirectory(options: {
  host: string;
  skillsDirectory?: string;
  repoRoot?: string;
  home?: string;
  force?: boolean;
  env?: NodeJS.ProcessEnv;
}): Promise<{ host: string; skillsDirectory: string; installedSkills: string[] }> {
  const env = options.env ?? process.env;
  const host = normalizeMcpHost(options.host);
  if (!isSupportedMcpHost(host) && !isGenericHostName(host)) {
    throw new McpSetupError(
      'MCP_HOST_INVALID',
      `Unsupported host "${options.host}". Use ${SUPPORTED_MCP_HOSTS.join('|')} or a lowercase Agent name.`,
      400,
    );
  }
  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const home = path.resolve(options.home ?? resolveOpenTvHome(env));
  const skillsDirectory = path.resolve(options.skillsDirectory ?? defaultHostSkillsDir(host, env));
  const lockHome = env.HOME || env.USERPROFILE || os.homedir();
  return await withConfigLock(lockHome, async () => {
    const plan = await planManagedSkillCopies({
      repoRoot,
      skillsDirectory,
      force: Boolean(options.force),
    });
    await applyManagedSkillCopies(plan, {
      skillsDirectory,
      home,
      repoRoot,
      host,
      appVersion: OPENTV_INSTALLER_APP_VERSION,
    });
    return {
      host,
      skillsDirectory,
      installedSkills: plan.map((p) => p.skillName),
    };
  });
}

let setupQueue: Promise<unknown> = Promise.resolve();

export async function setupMcpHost(options: SetupMcpHostOptions): Promise<SetupMcpHostResult> {
  if (options.dryRun) return setupMcpHostUnlocked(options);
  const env = options.env ?? process.env;
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const run = setupQueue.catch(() => undefined).then(() =>
    withConfigLock(home, () => setupMcpHostUnlocked(options)),
  );
  setupQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function setupMcpHostUnlocked(
  options: SetupMcpHostOptions,
  internalOpts: { writeState?: boolean } = {},
): Promise<SetupMcpHostResult> {
  const writeState = internalOpts.writeState !== false;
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
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const appVersion = options.appVersion ?? OPENTV_INSTALLER_APP_VERSION;
  const notes: string[] = [];

  if (!dryRun && !force && isMacAppTranslocated({ platform, execPath, repoRoot, env })) {
    throw new McpSetupError(
      'MCP_APP_TRANSLOCATED',
      'OpenDesign TV is running from a temporary macOS App Translocation folder. Move OpenDesign TV.app to /Applications and relaunch before connecting local Agents.',
      409,
    );
  }

  const nodeRuntime = resolveExternalNodeRuntime({
    explicitNodeBinary: options.nodeBinary,
    env,
    platform,
    execPath,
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
  const prevDismissed = normalizeHostList(rawState?.dismissedHosts);
  const prevAutoConnected = normalizeHostList(rawState?.autoConnectedHosts);
  const prevLastAutoConnectAt =
    typeof rawState?.lastAutoConnectAt === 'string' ? rawState.lastAutoConnectAt : undefined;
  const prevState: OpenTvInstallState = {
    managedBy: OPENTV_INSTALLER_OWNER,
    repoRoot: typeof rawState?.repoRoot === 'string' ? rawState.repoRoot : repoRoot,
    launcherPath: typeof rawState?.launcherPath === 'string' ? rawState.launcherPath : launcherPath,
    projectsDir: typeof rawState?.projectsDir === 'string' ? rawState.projectsDir : projectsDir,
    ...(prevLastAutoConnectAt ? { lastAutoConnectAt: prevLastAutoConnectAt } : {}),
    ...(prevAutoConnected.length > 0 ? { autoConnectedHosts: prevAutoConnected } : {}),
    ...(prevDismissed.length > 0 ? { dismissedHosts: prevDismissed } : {}),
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

  if (options.launcherOnly || !isSupportedMcpHost(host)) {
    const agentRegistration = {
      serverName: MCP_SERVER_NAME,
      transport: transportConfig,
      ...(skillsDirectory ? { skillsDirectory } : {}),
    };
    if (!dryRun) {
      await writeTextAtomic(launcherPath, managedLauncherForRuntime(repoRoot, projectsDir, env, appVersion));
      if (skillsDirectory) {
        await applyManagedSkillCopies(plannedSkills, {
          skillsDirectory,
          home,
          repoRoot,
          host,
          appVersion,
        });
      }
      if (writeState) {
        prevState.repoRoot = repoRoot;
        prevState.launcherPath = launcherPath;
        prevState.projectsDir = projectsDir;
        prevState.appVersion = appVersion;
        prevState.lastSyncedAt = new Date().toISOString();
        if (!isSupportedMcpHost(host)) {
          const nextDismissed = normalizeHostList(prevState.dismissedHosts).filter((h) => h !== host);
          if (nextDismissed.length > 0) prevState.dismissedHosts = nextDismissed;
          else delete prevState.dismissedHosts;
          prevState.hosts[host] = {
            transport: transportMode,
            skillsDirectory,
            launcherPath,
            endpoint,
            updatedAt: new Date().toISOString(),
          };
        }
        await writeJsonAtomic(statePath, prevState);
      }
    }
    notes.push(
      options.launcherOnly
        ? `Prepared managed launcher at ${launcherPath} without modifying ${host} config file.`
        : `No dedicated config adapter for "${host}". Register agentRegistration in your Agent's MCP settings.`,
    );
    return {
      ok: true,
      host,
      adapter: isSupportedMcpHost(host) ? host : 'generic',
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

  const configFile = path.resolve(
    options.configFile ?? savedHost?.configFile ?? defaultHostConfigPath(host, env, platform),
  );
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
  } else if (
    host === 'claude' ||
    host === 'claude-desktop' ||
    host === 'agy' ||
    host === 'cursor'
  ) {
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
    await writeTextAtomic(launcherPath, managedLauncherForRuntime(repoRoot, projectsDir, env, appVersion));
    if (skillsDirectory) {
      await applyManagedSkillCopies(plannedSkills, {
        skillsDirectory,
        home,
        repoRoot,
        host,
        appVersion,
      });
    }
    await commitHostConfig();
    if (writeState) {
      prevState.repoRoot = repoRoot;
      prevState.launcherPath = launcherPath;
      prevState.projectsDir = projectsDir;
      prevState.appVersion = appVersion;
      prevState.lastSyncedAt = new Date().toISOString();
      const nextDismissed = normalizeHostList(prevState.dismissedHosts).filter((h) => h !== host);
      if (nextDismissed.length > 0) prevState.dismissedHosts = nextDismissed;
      else delete prevState.dismissedHosts;
      if (!savedHost) {
        const nextAutoConnected = normalizeHostList(prevState.autoConnectedHosts).filter(
          (h) => h !== host,
        );
        if (nextAutoConnected.length > 0) prevState.autoConnectedHosts = nextAutoConnected;
        else delete prevState.autoConnectedHosts;
      }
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

export type McpHostConnectionStatus =
  | 'connected'
  | 'outdated'
  | 'not_installed'
  | 'external_conflict'
  | 'handoff_ready';

export interface McpHostStatusSummary {
  host: string;
  status: McpHostConnectionStatus;
  transport?: 'stdio' | 'http';
  configFile?: string;
  configExists: boolean;
  skillsDirectory?: string;
  installedSkills: string[];
  availableSkills: string[];
  skillsUpToDate: boolean;
  launcherUpToDate: boolean;
  autoConnected?: boolean;
  dismissed?: boolean;
  updatedAt?: string;
  reason?: string;
}

export interface InspectMcpHostsResult {
  translocated: boolean;
  launcherPath: string;
  launcherExists: boolean;
  launcherUpToDate: boolean;
  availableSkills: string[];
  appVersion: string;
  lastSyncedAt?: string;
  lastAutoConnectAt?: string;
  autoConnectedHosts: string[];
  dismissedHosts: string[];
  hosts: Record<string, McpHostStatusSummary>;
}

interface ParsedHostEntry {
  present: boolean;
  raw: unknown;
  transport?: 'stdio' | 'http';
  command?: string;
  url?: string;
}

// Startup repair requires the actual generated stdio argument. A path in a
// comment, environment value or unrelated command is not proof of ownership.
function usesManagedLauncher(entry: ParsedHostEntry, launcher: string): boolean {
  if (typeof entry.raw === 'string') {
    const args = /^\s*args\s*=\s*\[\s*("(?:\\.|[^"\\])*"|'[^']*')\s*,?\s*\]/m.exec(entry.raw);
    return Boolean(args && extractTomlStringValues(args[1])[0] === launcher);
  }
  const raw = entry.raw as { command?: unknown; args?: unknown };
  const args = Array.isArray(raw.command) ? raw.command.slice(1) : raw.args;
  return Array.isArray(args) && args.length === 1 && args[0] === launcher;
}

function parseCodexTomlField(section: string, key: string): string | undefined {
  const re = new RegExp(`^\\s*${key}\\s*=\\s*("(?:\\\\.|[^"\\\\])*"|'[^']*')`, 'm');
  const match = re.exec(section);
  if (!match?.[1]) return undefined;
  const token = match[1];
  if (token.startsWith('"')) {
    try {
      return JSON.parse(token) as string;
    } catch {
      return token.slice(1, -1);
    }
  }
  return token.slice(1, -1);
}

async function readExistingHostEntry(
  host: SupportedMcpHost,
  configFile: string,
): Promise<ParsedHostEntry> {
  if (!existsSync(configFile)) return { present: false, raw: null };
  if (host === 'codex') {
    const toml = await readFile(configFile, 'utf8').catch(() => '');
    const section = readCodexTomlSection(toml, MCP_SERVER_NAME);
    if (!section) return { present: false, raw: null };
    const url = parseCodexTomlField(section, 'url');
    const command = parseCodexTomlField(section, 'command');
    return {
      present: true,
      raw: section,
      transport: url ? 'http' : 'stdio',
      command,
      url,
    };
  }
  const parsed = await readJsonTolerant<Record<string, any>>(configFile);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { present: false, raw: null };
  }
  const container = host === 'opencode' ? parsed.mcp : parsed.mcpServers;
  if (!container || typeof container !== 'object' || Array.isArray(container)) {
    return { present: false, raw: null };
  }
  const entry = container[MCP_SERVER_NAME];
  if (!entry || typeof entry !== 'object') {
    return { present: false, raw: null };
  }
  const url = typeof entry.url === 'string' ? entry.url : undefined;
  const command =
    typeof entry.command === 'string'
      ? entry.command
      : Array.isArray(entry.command) && typeof entry.command[0] === 'string'
        ? entry.command[0]
        : undefined;
  const transport: 'stdio' | 'http' =
    url || entry.type === 'http' || entry.type === 'remote' ? 'http' : 'stdio';
  return { present: true, raw: entry, transport, command, url };
}

async function inspectManagedSkillsInDir(options: {
  skillsDirectory: string;
  availableSkills: string[];
  repoRoot: string;
  appVersion: string;
}): Promise<{ installedSkills: string[]; upToDate: boolean }> {
  const installedSkills: string[] = [];
  let upToDate = options.availableSkills.length > 0;
  for (const skillName of options.availableSkills) {
    const targetDir = path.join(options.skillsDirectory, skillName);
    if (!existsSync(path.join(targetDir, 'SKILL.md'))) {
      upToDate = false;
      continue;
    }
    const marker = await readJsonTolerant<ManagedSkillMarker>(path.join(targetDir, 'opentv-install.json'));
    if (marker?.managedBy === OPENTV_INSTALLER_OWNER) {
      installedSkills.push(skillName);
      if (marker.origin === 'hosted') continue;
      if (
        normalizeForMatch(marker.repoRoot ?? '') !== normalizeForMatch(options.repoRoot) ||
        marker.appVersion !== options.appVersion
      ) {
        upToDate = false;
      }
    } else {
      installedSkills.push(skillName);
    }
  }
  if (options.availableSkills.length === 0) upToDate = true;
  return { installedSkills, upToDate };
}

export async function inspectMcpHostStatuses(options: {
  repoRoot?: string;
  home?: string;
  projectsDir?: string;
  endpoint?: string;
  appVersion?: string;
  platform?: NodeJS.Platform;
  execPath?: string;
  env?: NodeJS.ProcessEnv;
} = {}): Promise<InspectMcpHostsResult> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const home = path.resolve(options.home ?? resolveOpenTvHome(env));
  const projectsDir = path.resolve(
    options.projectsDir ?? env.OPENTV_PROJECTS_DIR ?? path.join(os.homedir(), 'OpenTVProjects'),
  );
  const endpoint = (
    options.endpoint?.trim() || `http://127.0.0.1:${DEFAULT_OPENTV_PORT}/mcp`
  ).replace(/\/+$/, '');
  const appVersion = options.appVersion ?? OPENTV_INSTALLER_APP_VERSION;
  const launcherPath = path.join(home, 'run-mcp.mjs');
  const statePath = path.join(home, 'install-state.json');

  const translocated = isMacAppTranslocated({ platform, execPath, repoRoot, env });
  const availableSkills = await listBundledSkills(repoRoot);
  const expectedLauncher = managedLauncherForRuntime(repoRoot, projectsDir, env, appVersion);
  const launcherExists = existsSync(launcherPath);
  const launcherContent = launcherExists ? await readFile(launcherPath, 'utf8').catch(() => '') : '';
  const launcherUpToDate = launcherExists && launcherContent === expectedLauncher;

  const rawState = await readJsonTolerant<Partial<OpenTvInstallState>>(statePath);
  const savedHosts =
    rawState?.hosts && typeof rawState.hosts === 'object' && !Array.isArray(rawState.hosts)
      ? (rawState.hosts as Record<string, HostInstallRecord>)
      : {};
  const autoConnectedHosts = normalizeHostList(rawState?.autoConnectedHosts);
  const dismissedHosts = normalizeHostList(rawState?.dismissedHosts);
  const autoConnectedSet = new Set(autoConnectedHosts);
  const dismissedSet = new Set(dismissedHosts);

  const hosts: Record<string, McpHostStatusSummary> = {};
  const defaultHttpEndpoint = `http://127.0.0.1:${DEFAULT_OPENTV_PORT}/mcp`;

  for (const host of SUPPORTED_MCP_HOSTS) {
    const saved = Object.hasOwn(savedHosts, host) ? savedHosts[host] : undefined;
    const configFile = path.resolve(saved?.configFile ?? defaultHostConfigPath(host, env, platform));
    const configExists = existsSync(configFile);
    const skillsDirectory = path.resolve(saved?.skillsDirectory ?? defaultHostSkillsDir(host, env));
    const entry = await readExistingHostEntry(host, configFile);
    const skillInfo = await inspectManagedSkillsInDir({
      skillsDirectory,
      availableSkills,
      repoRoot,
      appVersion,
    });
    const isAutoConnected = autoConnectedSet.has(host);
    const isDismissed = dismissedSet.has(host);

    if (!entry.present) {
      hosts[host] = {
        host,
        status: 'not_installed',
        configFile,
        configExists,
        skillsDirectory,
        installedSkills: skillInfo.installedSkills,
        availableSkills,
        skillsUpToDate: skillInfo.upToDate,
        launcherUpToDate,
        ...(isDismissed ? { dismissed: true } : {}),
        updatedAt: saved?.updatedAt,
      };
      continue;
    }

    if (!isOwnedEntry(entry.raw, saved, launcherPath, endpoint, repoRoot)) {
      hosts[host] = {
        host,
        status: 'external_conflict',
        transport: entry.transport,
        configFile,
        configExists,
        skillsDirectory,
        installedSkills: skillInfo.installedSkills,
        availableSkills,
        skillsUpToDate: skillInfo.upToDate,
        launcherUpToDate,
        ...(isDismissed ? { dismissed: true } : {}),
        updatedAt: saved?.updatedAt,
        reason: 'Existing opentv MCP entry is not managed by OpenDesign TV installer.',
      };
      continue;
    }

    const reasons: string[] = [];
    if (entry.transport === 'stdio') {
      if (!launcherUpToDate) {
        reasons.push('Managed launcher points to an older OpenDesign TV path or build.');
      }
      if (entry.command && path.isAbsolute(entry.command) && !existsSync(entry.command)) {
        reasons.push('Configured runtime binary path no longer exists.');
      }
      if (isMacMainAppElectronBinary(entry.command, platform)) {
        reasons.push('Configured runtime uses main macOS app binary instead of Helper or Node.');
      }
      if (!entryReferencesPath(entry.raw, launcherPath)) {
        reasons.push('Host config does not point to the current managed launcher.');
      }
    } else if (entry.transport === 'http') {
      const normalizedUrl = (entry.url ?? '').replace(/\/+$/, '');
      if (normalizedUrl && normalizedUrl !== endpoint && normalizedUrl !== defaultHttpEndpoint) {
        reasons.push(`Configured HTTP endpoint (${normalizedUrl}) differs from ${endpoint}.`);
      }
    }
    if (saved?.skillsDirectory && !skillInfo.upToDate) {
      reasons.push('Bundled OpenDesign TV skills need sync.');
    }

    hosts[host] = {
      host,
      status: reasons.length > 0 ? 'outdated' : 'connected',
      transport: entry.transport,
      configFile,
      configExists,
      skillsDirectory,
      installedSkills: skillInfo.installedSkills,
      availableSkills,
      skillsUpToDate: skillInfo.upToDate,
      launcherUpToDate,
      ...(isAutoConnected ? { autoConnected: true } : {}),
      updatedAt: saved?.updatedAt,
      ...(reasons.length > 0 ? { reason: reasons.join(' ') } : {}),
    };
  }

  for (const [host, saved] of Object.entries(savedHosts)) {
    if (isSupportedMcpHost(host)) continue;
    const skillsDirectory = saved.skillsDirectory ? path.resolve(saved.skillsDirectory) : undefined;
    const skillInfo = skillsDirectory
      ? await inspectManagedSkillsInDir({ skillsDirectory, availableSkills, repoRoot, appVersion })
      : { installedSkills: [], upToDate: true };
    const stale = !launcherUpToDate || (Boolean(skillsDirectory) && !skillInfo.upToDate);
    hosts[host] = {
      host,
      status: stale ? 'outdated' : 'handoff_ready',
      transport: saved.transport,
      configExists: false,
      skillsDirectory,
      installedSkills: skillInfo.installedSkills,
      availableSkills,
      skillsUpToDate: skillInfo.upToDate,
      launcherUpToDate,
      ...(autoConnectedSet.has(host) ? { autoConnected: true } : {}),
      updatedAt: saved.updatedAt,
      ...(stale ? { reason: 'Managed launcher or bundled skills need sync.' } : {}),
    };
  }

  return {
    translocated,
    launcherPath,
    launcherExists,
    launcherUpToDate,
    availableSkills,
    appVersion,
    lastSyncedAt: rawState?.lastSyncedAt,
    lastAutoConnectAt:
      typeof rawState?.lastAutoConnectAt === 'string' ? rawState.lastAutoConnectAt : undefined,
    autoConnectedHosts,
    dismissedHosts,
    hosts,
  };
}

export interface UninstallMcpHostOptions {
  host: string;
  repoRoot?: string;
  home?: string;
  configFile?: string;
  removeSkills?: boolean;
  force?: boolean;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
}

export interface UninstallMcpHostResult {
  ok: boolean;
  host: string;
  configFile?: string;
  removedConfig: boolean;
  removedSkills: string[];
  keptSharedSkills: boolean;
  removedLauncher: boolean;
}

export async function uninstallMcpHost(
  options: UninstallMcpHostOptions,
): Promise<UninstallMcpHostResult> {
  const env = options.env ?? process.env;
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const run = setupQueue.catch(() => undefined).then(() =>
    withConfigLock(home, () => uninstallMcpHostUnlocked(options)),
  );
  setupQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function uninstallMcpHostUnlocked(
  options: UninstallMcpHostOptions,
): Promise<UninstallMcpHostResult> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const host = normalizeMcpHost(options.host);
  if (!isSupportedMcpHost(host) && !isGenericHostName(host)) {
    throw new McpSetupError(
      'MCP_HOST_INVALID',
      `Unsupported host "${options.host}".`,
      400,
    );
  }

  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const home = path.resolve(options.home ?? resolveOpenTvHome(env));
  const launcherPath = path.join(home, 'run-mcp.mjs');
  const statePath = path.join(home, 'install-state.json');
  const force = Boolean(options.force);
  const removeSkills = options.removeSkills !== false;
  const endpoint = `http://127.0.0.1:${DEFAULT_OPENTV_PORT}/mcp`;

  const rawState = await readJsonTolerant<Partial<OpenTvInstallState>>(statePath);
  const hostsMap: Record<string, HostInstallRecord> =
    rawState?.hosts && typeof rawState.hosts === 'object' && !Array.isArray(rawState.hosts)
      ? { ...(rawState.hosts as Record<string, HostInstallRecord>) }
      : {};
  const saved = Object.hasOwn(hostsMap, host) ? hostsMap[host] : undefined;

  let configFile: string | undefined;
  let removedConfig = false;

  if (isSupportedMcpHost(host)) {
    configFile = path.resolve(options.configFile ?? saved?.configFile ?? defaultHostConfigPath(host, env, platform));
    if (existsSync(configFile)) {
      if (host === 'codex') {
        const existingToml = await readFile(configFile, 'utf8');
        const existingSection = readCodexTomlSection(existingToml, MCP_SERVER_NAME);
        if (existingSection) {
          if (!isOwnedEntry(existingSection, saved, launcherPath, endpoint, repoRoot) && !force) {
            throw new McpSetupError(
              'MCP_OWNERSHIP_CONFLICT',
              `Existing Codex [mcp_servers.${MCP_SERVER_NAME}] in ${configFile} is not managed by OpenDesign TV installer. Pass --force to remove.`,
              409,
            );
          }
          const nextToml = removeCodexTomlSection(existingToml, MCP_SERVER_NAME);
          await writeTextAtomic(configFile, nextToml);
          removedConfig = true;
        }
      } else {
        const existing = (await readJsonStrict<Record<string, any>>(configFile)) ?? {};
        const key = host === 'opencode' ? 'mcp' : 'mcpServers';
        const container = existing[key];
        if (container && typeof container === 'object' && !Array.isArray(container) && MCP_SERVER_NAME in container) {
          const currentEntry = container[MCP_SERVER_NAME];
          if (!isOwnedEntry(currentEntry, saved, launcherPath, endpoint, repoRoot) && !force) {
            throw new McpSetupError(
              'MCP_OWNERSHIP_CONFLICT',
              `Existing "${MCP_SERVER_NAME}" entry in ${configFile} is not managed by OpenDesign TV installer. Pass --force to remove.`,
              409,
            );
          }
          const nextContainer = { ...container };
          delete nextContainer[MCP_SERVER_NAME];
          await writeJsonAtomic(configFile, {
            ...existing,
            [key]: nextContainer,
          });
          removedConfig = true;
        }
      }
    }
  }

  const targetSkillsDir = saved?.skillsDirectory ? path.resolve(saved.skillsDirectory) : undefined;
  delete hostsMap[host];

  const remainingHosts = Object.values(hostsMap);
  let otherDiskHostUsesLauncher = false;
  let otherDiskHostUsesSameSkillsDir = false;
  for (const otherHost of SUPPORTED_MCP_HOSTS) {
    if (otherHost === host) continue;
    const otherSaved = Object.hasOwn(hostsMap, otherHost) ? hostsMap[otherHost] : undefined;
    const otherConfigFile = path.resolve(
      otherSaved?.configFile ?? defaultHostConfigPath(otherHost, env, platform),
    );
    const otherEntry = await readExistingHostEntry(otherHost, otherConfigFile);
    if (!otherEntry.present) continue;
    if (
      isOwnedEntry(otherEntry.raw, otherSaved, launcherPath, endpoint, repoRoot) &&
      entryReferencesPath(otherEntry.raw, launcherPath)
    ) {
      otherDiskHostUsesLauncher = true;
      if (targetSkillsDir) {
        const otherSkillsDir = path.resolve(
          otherSaved?.skillsDirectory ?? defaultHostSkillsDir(otherHost, env),
        );
        if (normalizeForMatch(otherSkillsDir) === normalizeForMatch(targetSkillsDir)) {
          otherDiskHostUsesSameSkillsDir = true;
        }
      }
    }
  }

  const sharedSkillsStillUsed = Boolean(
    targetSkillsDir &&
      (otherDiskHostUsesSameSkillsDir ||
        remainingHosts.some(
          (rec) =>
            rec.skillsDirectory &&
            normalizeForMatch(path.resolve(rec.skillsDirectory)) === normalizeForMatch(targetSkillsDir),
        )),
  );

  const removedSkills: string[] = [];
  if (removeSkills && targetSkillsDir && !sharedSkillsStillUsed && existsSync(targetSkillsDir)) {
    const entries = await readdir(targetSkillsDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(targetSkillsDir, entry.name);
      const marker = await readJsonTolerant<{ managedBy?: string }>(
        path.join(skillDir, 'opentv-install.json'),
      );
      if (marker?.managedBy === OPENTV_INSTALLER_OWNER) {
        await rm(skillDir, { recursive: true, force: true });
        removedSkills.push(entry.name);
      }
    }
  }

  let removedLauncher = false;
  if (
    (removedConfig || Boolean(saved)) &&
    remainingHosts.length === 0 &&
    !otherDiskHostUsesLauncher &&
    existsSync(launcherPath)
  ) {
    await rm(launcherPath, { force: true });
    removedLauncher = true;
  }

  const nextDismissedHosts = normalizeHostList([
    ...normalizeHostList(rawState?.dismissedHosts),
    host,
  ]);
  const nextAutoConnectedHosts = normalizeHostList(rawState?.autoConnectedHosts).filter(
    (h) => h !== host,
  );
  const prevLastAutoConnectAt =
    typeof rawState?.lastAutoConnectAt === 'string' ? rawState.lastAutoConnectAt : undefined;

  if (rawState || existsSync(statePath) || removedConfig || Boolean(saved) || isSupportedMcpHost(host)) {
    const nextState: OpenTvInstallState = {
      managedBy: OPENTV_INSTALLER_OWNER,
      repoRoot: typeof rawState?.repoRoot === 'string' ? rawState.repoRoot : repoRoot,
      launcherPath,
      projectsDir:
        typeof rawState?.projectsDir === 'string'
          ? rawState.projectsDir
          : path.resolve(env.OPENTV_PROJECTS_DIR ?? path.join(os.homedir(), 'OpenTVProjects')),
      appVersion: rawState?.appVersion ?? OPENTV_INSTALLER_APP_VERSION,
      lastSyncedAt: new Date().toISOString(),
      ...(prevLastAutoConnectAt ? { lastAutoConnectAt: prevLastAutoConnectAt } : {}),
      ...(nextAutoConnectedHosts.length > 0 ? { autoConnectedHosts: nextAutoConnectedHosts } : {}),
      ...(nextDismissedHosts.length > 0 ? { dismissedHosts: nextDismissedHosts } : {}),
      hosts: hostsMap,
    };
    await writeJsonAtomic(statePath, nextState);
  }

  return {
    ok: true,
    host,
    configFile,
    removedConfig,
    removedSkills,
    keptSharedSkills: sharedSkillsStillUsed,
    removedLauncher,
  };
}

export interface SyncInstalledMcpHostsResult {
  synced: boolean;
  skippedTranslocated?: boolean;
  reason?: string;
  launcherUpdated: boolean;
  updatedHosts: string[];
  failedHosts?: string[];
  updatedSkills: string[];
  skippedSkills: string[];
}

export async function syncInstalledMcpHosts(options: {
  repoRoot?: string;
  home?: string;
  projectsDir?: string;
  appVersion?: string;
  platform?: NodeJS.Platform;
  execPath?: string;
  nodeBinary?: string;
  env?: NodeJS.ProcessEnv;
} = {}): Promise<SyncInstalledMcpHostsResult> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const home = path.resolve(options.home ?? resolveOpenTvHome(env));
  const statePath = path.join(home, 'install-state.json');

  const quickState = await readJsonTolerant<Partial<OpenTvInstallState>>(statePath);
  const quickHosts =
    quickState?.hosts && typeof quickState.hosts === 'object' && !Array.isArray(quickState.hosts)
      ? Object.keys(quickState.hosts)
      : [];
  // Cursor deep links can prepare the shared launcher without registering
  // a host. Only consider an existing installer-owned launcher in that case.
  if (quickState?.managedBy !== OPENTV_INSTALLER_OWNER ||
      (quickHosts.length === 0 && !existsSync(path.join(home, 'run-mcp.mjs')))) {
    return {
      synced: false,
      reason: 'no_installed_hosts',
      launcherUpdated: false,
      updatedHosts: [],
      updatedSkills: [],
      skippedSkills: [],
    };
  }

  if (isMacAppTranslocated({ platform, execPath, repoRoot, env })) {
    return {
      synced: false,
      skippedTranslocated: true,
      reason: 'app_translocated',
      launcherUpdated: false,
      updatedHosts: [],
      updatedSkills: [],
      skippedSkills: [],
    };
  }

  const lockHome = env.HOME || env.USERPROFILE || os.homedir();
  const run = setupQueue.catch(() => undefined).then(() =>
    withConfigLock(lockHome, () => syncInstalledMcpHostsUnlocked(options)),
  );
  setupQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function syncInstalledMcpHostsUnlocked(options: {
  repoRoot?: string;
  home?: string;
  projectsDir?: string;
  appVersion?: string;
  platform?: NodeJS.Platform;
  execPath?: string;
  nodeBinary?: string;
  env?: NodeJS.ProcessEnv;
}): Promise<SyncInstalledMcpHostsResult> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const home = path.resolve(options.home ?? resolveOpenTvHome(env));
  const projectsDir = path.resolve(
    options.projectsDir ?? env.OPENTV_PROJECTS_DIR ?? path.join(os.homedir(), 'OpenTVProjects'),
  );
  const appVersion = options.appVersion ?? OPENTV_INSTALLER_APP_VERSION;
  const launcherPath = path.join(home, 'run-mcp.mjs');
  const statePath = path.join(home, 'install-state.json');

  const rawState = await readJsonTolerant<Partial<OpenTvInstallState>>(statePath);
  const hostsMap: Record<string, HostInstallRecord> =
    rawState?.hosts && typeof rawState.hosts === 'object' && !Array.isArray(rawState.hosts)
      ? { ...(rawState.hosts as Record<string, HostInstallRecord>) }
      : {};
  const hostEntries = Object.entries(hostsMap);
  const currentLauncher = existsSync(launcherPath)
    ? await readFile(launcherPath, 'utf8').catch(() => '')
    : '';
  // Only refresh exact installer output, including launchers from before version forwarding.
  const previousRoot = rawState?.repoRoot;
  const previousProjects = rawState?.projectsDir;
  const launcherOnly = hostEntries.length === 0 && rawState?.launcherPath === launcherPath &&
    typeof previousRoot === 'string' && typeof previousProjects === 'string' &&
    [undefined, rawState.appVersion].some(desktopAppVersion => currentLauncher === buildManagedLauncherSource({
      repoRoot: previousRoot, projectsDir: previousProjects, desktopAppVersion,
    }));
  if (rawState?.managedBy !== OPENTV_INSTALLER_OWNER || (hostEntries.length === 0 && !launcherOnly)) {
    return {
      synced: false,
      reason: 'no_installed_hosts',
      launcherUpdated: false,
      updatedHosts: [],
      updatedSkills: [],
      skippedSkills: [],
    };
  }

  const expectedLauncher = managedLauncherForRuntime(repoRoot, projectsDir, env, appVersion);
  let launcherUpdated = false;
  if (currentLauncher !== expectedLauncher) {
    await writeTextAtomic(launcherPath, expectedLauncher);
    launcherUpdated = true;
  }

  const availableSkills = await listBundledSkills(repoRoot);
  const updatedSkills = new Set<string>();
  const skippedSkills = new Set<string>();
  const syncedSkillDirs = new Set<string>();

  for (const [host, record] of hostEntries) {
    if (!record.skillsDirectory) continue;
    const resolvedDir = path.resolve(record.skillsDirectory);
    const dirKey = normalizeForMatch(resolvedDir);
    if (syncedSkillDirs.has(dirKey)) continue;
    await syncSkillsNonDestructive({
      repoRoot,
      skillsDirectory: resolvedDir,
      availableSkills,
      home,
      host,
      appVersion,
      updatedSkills,
      skippedSkills,
    });
    syncedSkillDirs.add(dirKey);
  }

  // Heal stale runtime command paths in owned stdio host configs (e.g. moved/upgraded Electron app).
  const nodeRuntime = resolveExternalNodeRuntime({
    explicitNodeBinary: options.nodeBinary,
    env,
    platform,
    execPath,
  });
  const updatedHosts: string[] = [];
  const failedHosts: string[] = [];
  const defaultEndpoint = `http://127.0.0.1:${DEFAULT_OPENTV_PORT}/mcp`;

  for (const [host, record] of hostEntries) {
    if (!isSupportedMcpHost(host) || record.transport !== 'stdio') continue;
    const configFile = path.resolve(record.configFile ?? defaultHostConfigPath(host, env, platform));
    const existing = await readExistingHostEntry(host, configFile);
    if (!existing.present || existing.transport !== 'stdio') continue;
    if (!existing.command || !record.launcherPath || !usesManagedLauncher(existing, record.launcherPath)) continue;
    const staleCommand = path.isAbsolute(existing.command) && !existsSync(existing.command) &&
      existing.command !== nodeRuntime.command;
    const staleElectronMain =
      isMacMainAppElectronBinary(existing.command, platform) &&
      existing.command !== nodeRuntime.command;
    // Finder can leave both bundles installed. The old Helper still exists in
    // that case, but must not run the new sidecar. Use the runtime from the
    // running bundle even when Squirrel retained its original outer name.
    const oldHelper = platform === 'darwin' && repoRoot.endsWith('.app/Contents/Resources/app-server') &&
      existing.command.endsWith('.app/Contents/Frameworks/OpenTV Helper.app/Contents/MacOS/OpenTV Helper') &&
      existing.command !== nodeRuntime.command;
    if (!staleCommand && !staleElectronMain && !oldHelper && record.launcherPath === launcherPath) continue;

    try {
      await setupMcpHostUnlocked(
        {
          host,
          transport: 'stdio',
          endpoint: record.endpoint ?? defaultEndpoint,
          repoRoot,
          home,
          projectsDir,
          configFile,
          skillsDirectory: record.skillsDirectory,
          installSkills: false,
          force: false,
          nodeBinary: options.nodeBinary,
          appVersion,
          platform,
          execPath,
          env,
        },
        { writeState: false },
      );
      hostsMap[host] = {
        ...record,
        launcherPath,
        updatedAt: new Date().toISOString(),
      };
      updatedHosts.push(host);
    } catch {
      failedHosts.push(host);
    }
  }

  const stateChanged =
    launcherUpdated ||
    updatedSkills.size > 0 ||
    updatedHosts.length > 0 ||
    normalizeForMatch(rawState?.repoRoot ?? '') !== normalizeForMatch(repoRoot) ||
    normalizeForMatch(rawState?.projectsDir ?? '') !== normalizeForMatch(projectsDir) ||
    rawState?.appVersion !== appVersion;

  if (stateChanged) {
    const prevDismissedHosts = normalizeHostList(rawState?.dismissedHosts);
    const prevAutoConnectedHosts = normalizeHostList(rawState?.autoConnectedHosts);
    const prevLastAutoConnectAt =
      typeof rawState?.lastAutoConnectAt === 'string' ? rawState.lastAutoConnectAt : undefined;
    const nextState: OpenTvInstallState = {
      managedBy: OPENTV_INSTALLER_OWNER,
      repoRoot,
      launcherPath,
      projectsDir,
      appVersion,
      lastSyncedAt: new Date().toISOString(),
      ...(prevLastAutoConnectAt ? { lastAutoConnectAt: prevLastAutoConnectAt } : {}),
      ...(prevAutoConnectedHosts.length > 0 ? { autoConnectedHosts: prevAutoConnectedHosts } : {}),
      ...(prevDismissedHosts.length > 0 ? { dismissedHosts: prevDismissedHosts } : {}),
      hosts: hostsMap,
    };
    await writeJsonAtomic(statePath, nextState);
  }

  return {
    synced: stateChanged,
    launcherUpdated,
    updatedHosts,
    ...(failedHosts.length > 0 ? { failedHosts } : {}),
    updatedSkills: [...updatedSkills],
    skippedSkills: [...skippedSkills],
  };
}

export interface DetectInstalledMcpHostsOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (candidate: string) => boolean;
  isExecutable?: (candidate: string) => boolean;
  applicationsDirs?: string[];
}

function findExecutableInDirs(
  binaryNames: readonly string[],
  searchDirs: readonly string[],
  platform: NodeJS.Platform,
  checkExecutable: (candidate: string) => boolean,
): boolean {
  const extensions = platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  for (const dir of searchDirs) {
    for (const name of binaryNames) {
      for (const ext of extensions) {
        if (checkExecutable(path.join(dir, `${name}${ext}`))) {
          return true;
        }
      }
    }
  }
  return false;
}

export function detectInstalledMcpHosts(
  options: DetectInstalledMcpHostsOptions = {},
): SupportedMcpHost[] {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const exists = options.exists ?? existsSync;
  const checkExecutable = options.isExecutable ?? (options.exists ?? isExecutableSync);
  const homeDir = env.HOME || env.USERPROFILE || os.homedir();
  const delimiter = platform === 'win32' ? ';' : path.delimiter;
  const rawPath = env.PATH ?? (platform === 'win32' ? env.Path : undefined) ?? '';
  const pathDirs = rawPath.split(delimiter).filter(Boolean);
  const extraBinDirs =
    rawPath === ''
      ? []
      : platform === 'win32'
        ? [
            path.join(env.APPDATA || path.join(homeDir, 'AppData', 'Roaming'), 'npm'),
            path.join(env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'), 'Programs'),
            path.join(homeDir, '.bun', 'bin'),
          ]
        : [
            '/opt/homebrew/bin',
            '/usr/local/bin',
            path.join(homeDir, '.local', 'bin'),
            path.join(homeDir, '.claude', 'local'),
            path.join(homeDir, '.opencode', 'bin'),
            path.join(homeDir, '.cursor', 'bin'),
            path.join(homeDir, '.antigravity', 'bin'),
            path.join(homeDir, '.bun', 'bin'),
            path.join(homeDir, '.volta', 'bin'),
            path.join(homeDir, '.asdf', 'shims'),
            path.join(homeDir, '.npm-global', 'bin'),
          ];
  const searchDirs = [...new Set([...pathDirs, ...extraBinDirs])];
  const macAppDirs =
    platform === 'darwin'
      ? (options.applicationsDirs ?? ['/Applications', path.join(homeDir, 'Applications')])
      : [];

  const hasMacApp = (bundleName: string): boolean =>
    macAppDirs.some((dir) => exists(path.join(dir, bundleName)));

  const detected: SupportedMcpHost[] = [];
  for (const host of SUPPORTED_MCP_HOSTS) {
    const configFile = path.resolve(defaultHostConfigPath(host, env, platform));
    let present = exists(configFile);

    if (!present) {
      switch (host) {
        case 'codex':
          present =
            exists(path.dirname(configFile)) ||
            findExecutableInDirs(['codex'], searchDirs, platform, checkExecutable);
          break;
        case 'claude': {
          // Do not treat bare ~/.claude as Claude Code: claude-desktop skills also create ~/.claude/skills.
          const claudeDir = env.CLAUDE_CONFIG_DIR?.trim() || path.join(homeDir, '.claude');
          const hasClaudeCodeArtifacts = [
            'settings.json',
            'settings.local.json',
            'projects',
            '.credentials.json',
          ].some((entry) => exists(path.join(claudeDir, entry)));
          present =
            hasClaudeCodeArtifacts ||
            findExecutableInDirs(['claude'], searchDirs, platform, checkExecutable);
          break;
        }
        case 'claude-desktop': {
          const hasExplicitFile = Boolean(env.CLAUDE_DESKTOP_CONFIG_FILE?.trim());
          const hasDedicatedDir = !hasExplicitFile && exists(path.dirname(configFile));
          const hasWinApp =
            platform === 'win32' &&
            exists(
              path.join(
                env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'),
                'AnthropicClaude',
                'claude.exe',
              ),
            );
          present = hasDedicatedDir || hasMacApp('Claude.app') || hasWinApp;
          break;
        }
        case 'agy':
          present =
            exists(path.dirname(configFile)) ||
            hasMacApp('Antigravity.app') ||
            findExecutableInDirs(['agy', 'antigravity'], searchDirs, platform, checkExecutable);
          break;
        case 'cursor': {
          const hasWinApp =
            platform === 'win32' &&
            exists(
              path.join(
                env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'),
                'Programs',
                'cursor',
                'Cursor.exe',
              ),
            );
          present =
            exists(path.dirname(configFile)) ||
            hasMacApp('Cursor.app') ||
            hasWinApp ||
            findExecutableInDirs(['cursor', 'cursor-agent'], searchDirs, platform, checkExecutable);
          break;
        }
        case 'opencode':
          present =
            exists(path.dirname(configFile)) ||
            findExecutableInDirs(['opencode'], searchDirs, platform, checkExecutable);
          break;
      }
    }

    if (present) {
      detected.push(host);
    }
  }
  return detected;
}

export interface BootstrapMcpHostsOptions {
  repoRoot?: string;
  home?: string;
  projectsDir?: string;
  endpoint?: string;
  appVersion?: string;
  installSkills?: boolean;
  dryRun?: boolean;
  platform?: NodeJS.Platform;
  execPath?: string;
  nodeBinary?: string;
  env?: NodeJS.ProcessEnv;
  exists?: (candidate: string) => boolean;
  isExecutable?: (candidate: string) => boolean;
  applicationsDirs?: string[];
}

export interface BootstrapMcpHostsResult {
  bootstrapped: boolean;
  dryRun?: boolean;
  skippedTranslocated?: boolean;
  skippedEphemeralMount?: boolean;
  reason?: string;
  detectedHosts: SupportedMcpHost[];
  connectedHosts: SupportedMcpHost[];
  alreadyConnectedHosts: SupportedMcpHost[];
  skippedDismissedHosts: SupportedMcpHost[];
  skippedConflictHosts: SupportedMcpHost[];
  failedHosts?: SupportedMcpHost[];
  updatedSkills: string[];
  skippedSkills: string[];
}

async function syncSkillsNonDestructive(options: {
  repoRoot: string;
  skillsDirectory: string;
  availableSkills: string[];
  home: string;
  host: string;
  appVersion: string;
  updatedSkills: Set<string>;
  skippedSkills: Set<string>;
}): Promise<void> {
  const toCopy: PlannedSkillCopy[] = [];
  for (const skillName of options.availableSkills) {
    const srcDir = path.resolve(options.repoRoot, 'skills', skillName);
    const targetDir = path.resolve(options.skillsDirectory, skillName);
    if (targetDir === srcDir) continue;
    if (!existsSync(targetDir)) {
      toCopy.push({ skillName, srcDir, targetDir });
      continue;
    }
    const marker = await readJsonTolerant<ManagedSkillMarker>(path.join(targetDir, 'opentv-install.json'));
    // Hosted installations follow marketplace revisions independently of app updates.
    // Older marketplace markers already have origin, but lack repoRoot and appVersion.
    if (marker?.managedBy !== OPENTV_INSTALLER_OWNER || marker.origin === 'hosted') {
      options.skippedSkills.add(skillName);
      continue;
    }
    const needsRefresh =
      !existsSync(path.join(targetDir, 'SKILL.md')) ||
      normalizeForMatch(marker.repoRoot ?? '') !== normalizeForMatch(options.repoRoot) ||
      marker.appVersion !== options.appVersion;
    if (needsRefresh) {
      toCopy.push({ skillName, srcDir, targetDir });
    }
  }
  if (toCopy.length > 0) {
    await applyManagedSkillCopies(toCopy, {
      skillsDirectory: options.skillsDirectory,
      home: options.home,
      repoRoot: options.repoRoot,
      host: options.host,
      appVersion: options.appVersion,
    });
    for (const item of toCopy) options.updatedSkills.add(item.skillName);
  }
}

export function shouldAutoConnectMcpOnStartup(
  env: NodeJS.ProcessEnv = process.env,
  options: { isCandidate?: boolean } = {},
): boolean {
  if (env.OPENTV_AUTO_CONNECT_MCP === '0') return false;
  const ci = env.CI?.trim().toLowerCase();
  if ((ci && ci !== '0' && ci !== 'false') || env.NODE_ENV === 'test' || env.NODE_TEST_CONTEXT) {
    return false;
  }
  if (env.OPENTV_AUTO_CONNECT_MCP === '1') return true;
  if (env.OPENTV_DEV_MODE === '1') return false;
  const isCandidate = options.isCandidate ?? Boolean(desktopEnvironment?.candidate || desktopEnvironment?.testChannel);
  if (isCandidate) return false;
  return env.OPENTV_DESKTOP_APP === '1';
}

export async function bootstrapDetectedMcpHosts(
  options: BootstrapMcpHostsOptions = {},
): Promise<BootstrapMcpHostsResult> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const dryRun = Boolean(options.dryRun);

  if (env.OPENTV_AUTO_CONNECT_MCP === '0') {
    return {
      bootstrapped: false,
      ...(dryRun ? { dryRun: true } : {}),
      reason: 'disabled',
      detectedHosts: [],
      connectedHosts: [],
      alreadyConnectedHosts: [],
      skippedDismissedHosts: [],
      skippedConflictHosts: [],
      updatedSkills: [],
      skippedSkills: [],
    };
  }

  if (isMacAppTranslocated({ platform, execPath, repoRoot, env })) {
    return {
      bootstrapped: false,
      ...(dryRun ? { dryRun: true } : {}),
      skippedTranslocated: true,
      reason: 'app_translocated',
      detectedHosts: [],
      connectedHosts: [],
      alreadyConnectedHosts: [],
      skippedDismissedHosts: [],
      skippedConflictHosts: [],
      updatedSkills: [],
      skippedSkills: [],
    };
  }

  if (isEphemeralLinuxAppImage({ platform, execPath, repoRoot, env })) {
    return {
      bootstrapped: false,
      ...(dryRun ? { dryRun: true } : {}),
      skippedEphemeralMount: true,
      reason: 'ephemeral_appimage',
      detectedHosts: [],
      connectedHosts: [],
      alreadyConnectedHosts: [],
      skippedDismissedHosts: [],
      skippedConflictHosts: [],
      updatedSkills: [],
      skippedSkills: [],
    };
  }

  if (dryRun) {
    return bootstrapDetectedMcpHostsUnlocked(options);
  }

  const lockHome = env.HOME || env.USERPROFILE || os.homedir();
  const run = setupQueue.catch(() => undefined).then(() =>
    withConfigLock(lockHome, () => bootstrapDetectedMcpHostsUnlocked(options)),
  );
  setupQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function bootstrapDetectedMcpHostsUnlocked(
  options: BootstrapMcpHostsOptions,
): Promise<BootstrapMcpHostsResult> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const execPath = options.execPath ?? process.execPath;
  const repoRoot = path.resolve(options.repoRoot ?? OPENTV_REPO_ROOT);
  const home = path.resolve(options.home ?? resolveOpenTvHome(env));
  const projectsDir = path.resolve(
    options.projectsDir ?? env.OPENTV_PROJECTS_DIR ?? path.join(os.homedir(), 'OpenTVProjects'),
  );
  const endpoint = (
    options.endpoint?.trim() || `http://127.0.0.1:${DEFAULT_OPENTV_PORT}/mcp`
  ).replace(/\/+$/, '');
  const appVersion = options.appVersion ?? OPENTV_INSTALLER_APP_VERSION;
  const installSkills = options.installSkills !== false;
  const dryRun = Boolean(options.dryRun);
  const launcherPath = path.join(home, 'run-mcp.mjs');
  const statePath = path.join(home, 'install-state.json');

  const detectedHosts = detectInstalledMcpHosts({
    env,
    platform,
    exists: options.exists,
    isExecutable: options.isExecutable,
    applicationsDirs: options.applicationsDirs,
  });

  if (detectedHosts.length === 0) {
    return {
      bootstrapped: false,
      ...(dryRun ? { dryRun: true } : {}),
      reason: 'no_detected_hosts',
      detectedHosts: [],
      connectedHosts: [],
      alreadyConnectedHosts: [],
      skippedDismissedHosts: [],
      skippedConflictHosts: [],
      updatedSkills: [],
      skippedSkills: [],
    };
  }

  const rawState = await readJsonTolerant<Partial<OpenTvInstallState>>(statePath);
  const hostsMap: Record<string, HostInstallRecord> =
    rawState?.hosts && typeof rawState.hosts === 'object' && !Array.isArray(rawState.hosts)
      ? { ...(rawState.hosts as Record<string, HostInstallRecord>) }
      : {};
  const dismissedHosts = normalizeHostList(rawState?.dismissedHosts);
  const dismissedSet = new Set(dismissedHosts);
  const autoConnectedSet = new Set(normalizeHostList(rawState?.autoConnectedHosts));

  const availableSkills = await listBundledSkills(repoRoot);
  const connectedHosts: SupportedMcpHost[] = [];
  const alreadyConnectedHosts: SupportedMcpHost[] = [];
  const skippedDismissedHosts: SupportedMcpHost[] = [];
  const skippedConflictHosts: SupportedMcpHost[] = [];
  const failedHosts: SupportedMcpHost[] = [];
  const updatedSkills = new Set<string>();
  const skippedSkills = new Set<string>();
  const syncedSkillDirs = new Set<string>();

  for (const host of detectedHosts) {
    if (Object.hasOwn(hostsMap, host)) {
      alreadyConnectedHosts.push(host);
      continue;
    }
    if (dismissedSet.has(host)) {
      skippedDismissedHosts.push(host);
      continue;
    }

    const configFile = path.resolve(defaultHostConfigPath(host, env, platform));
    const existing = await readExistingHostEntry(host, configFile);
    if (existing.present && !isOwnedEntry(existing.raw, undefined, launcherPath, endpoint, repoRoot)) {
      skippedConflictHosts.push(host);
      continue;
    }

    const hostTransport: 'stdio' | 'http' =
      existing.present && existing.transport === 'http' ? 'http' : 'stdio';
    const hostEndpoint =
      hostTransport === 'http' && existing.url ? existing.url.replace(/\/+$/, '') : endpoint;
    const skillsDirectory = installSkills
      ? path.resolve(defaultHostSkillsDir(host, env))
      : undefined;

    try {
      await setupMcpHostUnlocked(
        {
          host,
          transport: hostTransport,
          endpoint: hostEndpoint,
          repoRoot,
          home,
          projectsDir,
          configFile,
          skillsDirectory,
          installSkills: false,
          dryRun,
          force: false,
          nodeBinary: options.nodeBinary,
          appVersion,
          platform,
          execPath,
          env,
        },
        { writeState: false },
      );
    } catch {
      failedHosts.push(host);
      continue;
    }

    const now = new Date().toISOString();
    hostsMap[host] = {
      transport: hostTransport,
      configFile,
      ...(skillsDirectory ? { skillsDirectory } : {}),
      launcherPath,
      endpoint: hostEndpoint,
      updatedAt: now,
    };
    if (!existing.present) {
      autoConnectedSet.add(host);
    }
    connectedHosts.push(host);

    if (skillsDirectory && !dryRun) {
      const dirKey = normalizeForMatch(skillsDirectory);
      if (!syncedSkillDirs.has(dirKey)) {
        try {
          await syncSkillsNonDestructive({
            repoRoot,
            skillsDirectory,
            availableSkills,
            home,
            host,
            appVersion,
            updatedSkills,
            skippedSkills,
          });
          syncedSkillDirs.add(dirKey);
        } catch {
          // Host MCP config is already committed and tracked; future sync retries skills.
        }
      }
    }
  }

  if (!dryRun && connectedHosts.length > 0) {
    const now = new Date().toISOString();
    const autoConnectedHosts = [...autoConnectedSet];
    const nextState: OpenTvInstallState = {
      managedBy: OPENTV_INSTALLER_OWNER,
      repoRoot,
      launcherPath,
      projectsDir,
      appVersion,
      lastSyncedAt: now,
      lastAutoConnectAt: now,
      ...(autoConnectedHosts.length > 0 ? { autoConnectedHosts } : {}),
      ...(dismissedHosts.length > 0 ? { dismissedHosts } : {}),
      hosts: hostsMap,
    };
    await writeJsonAtomic(statePath, nextState);
  }

  return {
    bootstrapped: !dryRun && connectedHosts.length > 0,
    ...(dryRun ? { dryRun: true } : {}),
    ...(connectedHosts.length === 0 ? { reason: 'up_to_date' } : {}),
    detectedHosts,
    connectedHosts,
    alreadyConnectedHosts,
    skippedDismissedHosts,
    skippedConflictHosts,
    ...(failedHosts.length > 0 ? { failedHosts } : {}),
    updatedSkills: [...updatedSkills],
    skippedSkills: [...skippedSkills],
  };
}
