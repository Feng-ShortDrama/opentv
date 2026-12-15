import { execFile, spawn } from 'node:child_process';
import { access, readFile, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { LocalAgentInfo } from '../../shared/types.ts';
import { getOpenTvConfigPath, getProviderService, type CustomAgentConfig } from '../providers/store.ts';

const execFileAsync = promisify(execFile);

const DISCOVERY_CACHE_TTL_MS = 60_000;
const PROBE_TIMEOUT_MS = 5_000;

interface BuiltinAgentDef {
  id: string;
  label: string;
  bin: string;
  binAliases?: string[];
  supportsMcp: boolean;
  defaultModels: string[];
  description: string;
}

const BUILTIN_LOCAL_AGENTS: BuiltinAgentDef[] = [
  {
    id: 'codex',
    label: 'Codex CLI',
    bin: 'codex',
    supportsMcp: true,
    defaultModels: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra'],
    description: 'OpenAI Codex CLI (`codex exec --json`) with workspace access & MCP.',
  },
  {
    id: 'dsh',
    label: 'DeepSeek Harness (dsh)',
    bin: 'dsh',
    supportsMcp: true,
    defaultModels: ['deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash', 'deepseek-v4.1', 'deepseek-chat'],
    description: 'DeepSeek Harness CLI (`dsh --profile headless`) with Cordis plugin & MCP support.',
  },
  {
    id: 'agy',
    label: 'Antigravity (agy)',
    bin: 'agy',
    binAliases: ['antigravity'],
    supportsMcp: true,
    defaultModels: ['gemini-4-neon-high', 'claude-sonnet-5-5-medium', 'claude-opus-5-5-high'],
    description: 'Antigravity CLI (`agy --output-format stream-json --mode auto`) with MCP.',
  },
  {
    id: 'claude',
    label: 'Claude Code',
    bin: 'claude',
    supportsMcp: true,
    defaultModels: ['sonnet', 'opus', 'haiku'],
    description: 'Anthropic Claude Code CLI (`claude -p --output-format stream-json`).',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    bin: 'opencode',
    supportsMcp: true,
    defaultModels: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5'],
    description: 'OpenCode CLI agent.',
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    bin: 'gemini',
    supportsMcp: true,
    defaultModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    description: 'Google Gemini CLI agent.',
  },
  {
    id: 'cursor-agent',
    label: 'Cursor Agent',
    bin: 'cursor-agent',
    binAliases: ['agent'],
    supportsMcp: true,
    defaultModels: ['auto', 'claude-sonnet-4-5', 'gpt-5'],
    description: 'Cursor headless CLI agent.',
  },
];

let cachedAgents: { fetchedAt: number; agents: LocalAgentInfo[]; binMap: Map<string, string> } | null = null;

export function clearAgentDiscoveryCache(): void {
  cachedAgents = null;
}

function candidateSearchDirs(): string[] {
  const home = os.homedir();
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const extraDirs = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.bun', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.opencode', 'bin'),
    path.join(home, '.cursor', 'bin'),
    path.join(home, '.antigravity', 'bin'),
    path.join(home, '.claude', 'local'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  return [...new Set([...pathDirs, ...extraDirs])];
}

async function isExecutableFile(candidate: string): Promise<boolean> {
  try {
    const info = await stat(candidate);
    if (!info.isFile()) return false;
    await access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolveCliBinary(bin: string, aliases: string[] = []): Promise<string | null> {
  const names = [bin, ...aliases];
  const suffixes = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];

  for (const name of names) {
    const envOverride = process.env[`${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_BIN`];
    if (envOverride && (await isExecutableFile(envOverride))) {
      return envOverride;
    }
    if (path.isAbsolute(name) && (await isExecutableFile(name))) {
      return name;
    }
  }

  const dirs = candidateSearchDirs();
  for (const name of names) {
    for (const dir of dirs) {
      for (const suffix of suffixes) {
        const full = path.join(dir, name + suffix);
        if (await isExecutableFile(full)) {
          return full;
        }
      }
    }
  }
  return null;
}

async function safeExec(bin: string, args: string[], timeoutMs = PROBE_TIMEOUT_MS): Promise<{ ok: boolean; text: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, text: `${stdout}\n${stderr}`.trim() };
  } catch (err: any) {
    const out = [err?.stdout, err?.stderr].filter(Boolean).join('\n').trim();
    return { ok: false, text: out };
  }
}

function parseVersion(text: string): string | undefined {
  return text.match(/\b\d+\.\d+\.\d+(?:[-+][\w.-]+)?\b/)?.[0];
}

function parseAgyModelsOutput(raw: string): string[] {
  const models: string[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^fetching\b/i.test(line) || /^available\b/i.test(line)) continue;
    const match = /^([a-zA-Z0-9][a-zA-Z0-9._:/-]{1,120})(?:\t+|\s{2,})/.exec(line);
    if (match?.[1]) {
      models.push(match[1]);
    }
  }
  return [...new Set(models)];
}

function parseLineModels(raw: string): string[] {
  const models: string[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^(?:fetching|available|loading|error|warning|usage)\b/i.test(line)) continue;
    const token = /^([a-zA-Z0-9][a-zA-Z0-9._:/-]{2,120})(?:\s|$)/.exec(line)?.[1];
    if (token && (token.includes('-') || token.includes('/') || token.includes('.'))) {
      models.push(token);
    }
  }
  return [...new Set(models)];
}

async function readCustomAgentsFromConfig(): Promise<CustomAgentConfig[]> {
  try {
    const raw = await readFile(getOpenTvConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as { customAgents?: CustomAgentConfig[] };
    return Array.isArray(parsed?.customAgents) ? parsed.customAgents : [];
  } catch {
    return [];
  }
}

async function probeCodexModels(binPath: string, timeoutMs = 4_000): Promise<string[]> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (models: string[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      resolve(models);
    };
    const child = spawn(binPath, ['app-server', '--listen', 'stdio://'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const timer = setTimeout(() => finish([]), timeoutMs);
    timer.unref();
    let buf = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      buf += chunk;
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line) as any;
          if (msg.id === 1) {
            child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n');
            child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'model/list', params: {} }) + '\n');
          } else if (msg.id === 2) {
            const items = Array.isArray(msg.result?.data) ? msg.result.data : Array.isArray(msg.result?.models) ? msg.result.models : [];
            const ids = items
              .map((item: any) => (typeof item === 'string' ? item : item?.id || item?.slug || item?.model))
              .filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0);
            finish([...new Set<string>(ids)]);
          }
        } catch {
          /* ignore */
        }
      }
    });
    child.once('error', () => finish([]));
    child.once('close', () => finish([]));
    child.stdin?.on('error', () => {});
    child.stdin?.write(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'opentv', version: '1' } } }) + '\n',
    );
  });
}

async function probeBuiltinAgent(def: BuiltinAgentDef): Promise<{ info: LocalAgentInfo; binPath: string | null }> {
  const binPath = await resolveCliBinary(def.bin, def.binAliases);
  if (!binPath) {
    return {
      binPath: null,
      info: {
        id: def.id,
        label: def.label,
        bin: def.bin,
        installed: false,
        auth: 'missing',
        models: def.defaultModels,
        supportsMcp: def.supportsMcp,
        description: def.description,
      },
    };
  }

  const versionPromise = safeExec(binPath, ['--version']);
  let auth: LocalAgentInfo['auth'] = 'unknown';
  let models: string[] = [...def.defaultModels];

  if (def.id === 'codex') {
    const [verRes, authRes, discoveredModels] = await Promise.all([
      versionPromise,
      safeExec(binPath, ['login', 'status']),
      probeCodexModels(binPath),
    ]);
    if (discoveredModels.length > 0) {
      models = discoveredModels;
    }
    if (authRes.ok && /logged in|authenticated/i.test(authRes.text)) {
      auth = 'ready';
    } else if (/not logged in|please log in|unauthenticated/i.test(authRes.text)) {
      auth = 'missing';
    }
    return {
      binPath,
      info: {
        id: def.id,
        label: def.label,
        bin: binPath,
        installed: true,
        version: parseVersion(verRes.text),
        auth,
        models,
        supportsMcp: def.supportsMcp,
        description: def.description,
      },
    };
  }

  if (def.id === 'agy') {
    const [verRes, modelsRes] = await Promise.all([
      versionPromise,
      safeExec(binPath, ['models'], 6_000),
    ]);
    const parsed = parseAgyModelsOutput(modelsRes.text);
    if (parsed.length > 0) {
      models = parsed;
      auth = 'ready';
    } else if (/not logged in|sign in|unauthorized/i.test(modelsRes.text)) {
      auth = 'missing';
    }
    return {
      binPath,
      info: {
        id: def.id,
        label: def.label,
        bin: binPath,
        installed: true,
        version: parseVersion(verRes.text),
        auth,
        models,
        supportsMcp: def.supportsMcp,
        description: def.description,
      },
    };
  }

  if (def.id === 'claude') {
    const [verRes, authRes] = await Promise.all([
      versionPromise,
      safeExec(binPath, ['auth', 'status']),
    ]);
    try {
      const jsonMatch = /\{[\s\S]*\}/.exec(authRes.text);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { loggedIn?: boolean };
        if (parsed.loggedIn === true) auth = 'ready';
        else if (parsed.loggedIn === false) auth = 'missing';
      }
    } catch {
      if (authRes.ok && /logged in|authenticated/i.test(authRes.text)) auth = 'ready';
      else if (/not logged in/i.test(authRes.text)) auth = 'missing';
    }
    return {
      binPath,
      info: {
        id: def.id,
        label: def.label,
        bin: binPath,
        installed: true,
        version: parseVersion(verRes.text),
        auth,
        models,
        supportsMcp: def.supportsMcp,
        description: def.description,
      },
    };
  }

  if (def.id === 'dsh') {
    const [verRes, dumpRes] = await Promise.all([
      versionPromise,
      safeExec(binPath, ['--profile', 'headless', '--help'], 4_000),
    ]);
    if (dumpRes.ok || /headless|dsh/i.test(dumpRes.text)) {
      auth = 'ready';
    }
    return {
      binPath,
      info: {
        id: def.id,
        label: def.label,
        bin: binPath,
        installed: true,
        version: parseVersion(verRes.text),
        auth,
        models,
        supportsMcp: def.supportsMcp,
        description: def.description,
      },
    };
  }

  if (def.id === 'opencode' || def.id === 'cursor-agent') {
    const [verRes, modelsRes] = await Promise.all([
      versionPromise,
      safeExec(binPath, ['models']),
    ]);
    const parsed = parseLineModels(modelsRes.text);
    if (parsed.length > 0) {
      models = parsed;
      auth = 'ready';
    }
    return {
      binPath,
      info: {
        id: def.id,
        label: def.label,
        bin: binPath,
        installed: true,
        version: parseVersion(verRes.text),
        auth,
        models,
        supportsMcp: def.supportsMcp,
        description: def.description,
      },
    };
  }

  const verRes = await versionPromise;
  return {
    binPath,
    info: {
      id: def.id,
      label: def.label,
      bin: binPath,
      installed: true,
      version: parseVersion(verRes.text),
      auth,
      models,
      supportsMcp: def.supportsMcp,
      description: def.description,
    },
  };
}

async function probeCustomAgent(custom: CustomAgentConfig): Promise<{ info: LocalAgentInfo; binPath: string | null }> {
  const binPath = await resolveCliBinary(custom.bin);
  const installed = Boolean(binPath);
  let version: string | undefined;
  if (binPath) {
    const verRes = await safeExec(binPath, ['--version'], 3_000);
    version = parseVersion(verRes.text);
  }
  return {
    binPath,
    info: {
      id: custom.id,
      label: custom.label || custom.id,
      bin: binPath ?? custom.bin,
      installed,
      ...(version ? { version } : {}),
      auth: installed ? 'unknown' : 'missing',
      models: custom.models?.length ? custom.models : ['default'],
      supportsMcp: custom.supportsMcp ?? false,
      isCustom: true,
      ...(custom.argsTemplate ? { argsTemplate: custom.argsTemplate } : {}),
      ...(custom.description ? { description: custom.description } : {}),
    },
  };
}

export async function discoverLocalAgents(options: { refresh?: boolean } = {}): Promise<LocalAgentInfo[]> {
  if (!options.refresh && cachedAgents && Date.now() - cachedAgents.fetchedAt < DISCOVERY_CACHE_TTL_MS) {
    return cachedAgents.agents;
  }

  const customDefs = await readCustomAgentsFromConfig();
  const [builtinResults, customResults] = await Promise.all([
    Promise.all(BUILTIN_LOCAL_AGENTS.map(probeBuiltinAgent)),
    Promise.all(customDefs.filter((c) => c && c.id && c.bin).map(probeCustomAgent)),
  ]);

  const binMap = new Map<string, string>();
  const agents: LocalAgentInfo[] = [];

  for (const item of [...builtinResults, ...customResults]) {
    agents.push(item.info);
    if (item.binPath) {
      binMap.set(item.info.id, item.binPath);
    }
  }

  cachedAgents = { fetchedAt: Date.now(), agents, binMap };
  return agents;
}

export async function resolveDiscoveredAgentBinary(agentId: string): Promise<string | null> {
  if (!cachedAgents || Date.now() - cachedAgents.fetchedAt >= DISCOVERY_CACHE_TTL_MS) {
    await discoverLocalAgents({ refresh: false });
  }
  return cachedAgents?.binMap.get(agentId) ?? null;
}

export async function saveCustomAgent(agent: CustomAgentConfig): Promise<LocalAgentInfo[]> {
  await getProviderService().saveCustomAgent(agent);
  clearAgentDiscoveryCache();
  return discoverLocalAgents({ refresh: true });
}

export async function deleteCustomAgent(id: string): Promise<boolean> {
  const removed = await getProviderService().deleteCustomAgent(id);
  clearAgentDiscoveryCache();
  return removed;
}
