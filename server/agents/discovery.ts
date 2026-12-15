import { execFile, spawn } from 'node:child_process';
import { access, readFile, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { LocalAgentInfo } from '../../shared/types.ts';
import { getOpenTvConfigPath, getProviderService, type CustomAgentConfig } from '../providers/store.ts';

const execFileAsync = promisify(execFile);

const DISCOVERY_CACHE_TTL_MS = 10 * 60_000;
const PROBE_TIMEOUT_MS = 5_000;
const FAST_PROBE_TIMEOUT_MS = 1_500;

interface BuiltinAgentDef {
  id: string;
  label: string;
  bin: string;
  binAliases?: string[];
  supportsMcp: boolean;
  defaultModels: string[];
  description: string;
  website: string;
  loginHint: string;
}

const BUILTIN_LOCAL_AGENTS: BuiltinAgentDef[] = [
  {
    id: 'agy',
    label: 'Antigravity',
    bin: 'agy',
    binAliases: ['antigravity'],
    supportsMcp: true,
    defaultModels: [
      'gemini-4-neon-high',
      'gemini-4-carbon',
      'gemini-4-hydrogen-high',
      'claude-sonnet-5-5-medium',
      'claude-opus-5-5-high',
    ],
    description: 'Antigravity CLI (`agy --output-format stream-json --mode auto`) with MCP.',
    website: 'https://antigravity.google/cli',
    loginHint: 'Sign in on first launch',
  },
  {
    id: 'codex',
    label: 'Codex',
    bin: 'codex',
    supportsMcp: true,
    defaultModels: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra'],
    description: 'OpenAI Codex CLI (`codex exec --json`) with workspace access & MCP.',
    website: 'https://github.com/openai/codex',
    loginHint: 'Run `codex login` in your terminal',
  },
  {
    id: 'dsh',
    label: 'DeepSeek Harness (dsh)',
    bin: 'dsh',
    supportsMcp: true,
    defaultModels: ['deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash', 'deepseek-v4.1', 'deepseek-chat'],
    description: 'DeepSeek Harness CLI (`dsh --profile headless`) with Cordis plugin & MCP support.',
    website: 'https://github.com/deepseek-ai/dsh',
    loginHint: 'Configure API key in DSH Settings or `~/.dsh/.credentials.yaml`',
  },
  {
    id: 'claude',
    label: 'Claude Code',
    bin: 'claude',
    supportsMcp: true,
    defaultModels: ['sonnet', 'opus', 'haiku'],
    description: 'Anthropic Claude Code CLI (`claude -p --output-format stream-json`).',
    website: 'https://code.claude.com/docs/en/setup',
    loginHint: 'Run `claude auth login` in your terminal',
  },
  {
    id: 'kimi',
    label: 'Kimi Code',
    bin: 'kimi',
    supportsMcp: true,
    defaultModels: ['kimi-k2', 'kimi-k2-thinking'],
    description: 'Moonshot Kimi Code CLI agent.',
    website: 'https://github.com/MoonshotAI/kimi-code',
    loginHint: 'Run `/login` inside Kimi Code',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    bin: 'opencode',
    supportsMcp: true,
    defaultModels: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5'],
    description: 'OpenCode CLI agent.',
    website: 'https://opencode.ai/docs/',
    loginHint: 'Run `opencode auth login` in your terminal',
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    bin: 'gemini',
    supportsMcp: true,
    defaultModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    description: 'Google Gemini CLI agent.',
    website: 'https://github.com/google-gemini/gemini-cli',
    loginHint: 'Sign in on first launch',
  },
  {
    id: 'cursor-agent',
    label: 'Cursor Agent',
    bin: 'cursor-agent',
    binAliases: ['agent'],
    supportsMcp: true,
    defaultModels: ['auto', 'claude-sonnet-4-5', 'gpt-5'],
    description: 'Cursor headless CLI agent.',
    website: 'https://cursor.com/docs/cli/overview',
    loginHint: 'Run `cursor-agent login` in your terminal',
  },
  {
    id: 'copilot',
    label: 'GitHub Copilot CLI',
    bin: 'copilot',
    supportsMcp: true,
    defaultModels: ['claude-sonnet-4.5', 'gpt-5'],
    description: 'GitHub Copilot CLI agent.',
    website: 'https://github.com/github/copilot-cli',
    loginHint: 'Run `/login` inside Copilot CLI',
  },
  {
    id: 'deepseek-harness',
    label: 'DeepSeek Harness',
    bin: 'dsh',
    supportsMcp: true,
    defaultModels: ['deepseek-v4.1-flash', 'deepseek-v4-pro'],
    description: 'DeepSeek Harness CLI agent.',
    website: 'https://github.com/deepseek-ai/deepseek-harness',
    loginHint: 'Configure using the official DeepSeek Harness guide',
  },
  {
    id: 'qwen',
    label: 'Qwen Code',
    bin: 'qwen',
    supportsMcp: true,
    defaultModels: ['qwen3-coder-plus'],
    description: 'Alibaba Qwen Code CLI agent.',
    website: 'https://github.com/QwenLM/qwen-code',
    loginHint: 'Sign in on first launch',
  },
  {
    id: 'pi',
    label: 'Pi',
    bin: 'pi',
    supportsMcp: false,
    defaultModels: ['default'],
    description: 'Pi coding agent.',
    website: 'https://github.com/badlogic/pi-mono',
    loginHint: 'Run `/login` inside Pi',
  },
  {
    id: 'hermes',
    label: 'Hermes Agent',
    bin: 'hermes',
    supportsMcp: true,
    defaultModels: ['default'],
    description: 'Nous Research Hermes Agent.',
    website: 'https://hermes-agent.nousresearch.com/docs/',
    loginHint: 'Run `hermes setup` in your terminal',
  },
  {
    id: 'kiro',
    label: 'Kiro CLI',
    bin: 'kiro-cli',
    supportsMcp: true,
    defaultModels: ['default'],
    description: 'AWS Kiro CLI agent.',
    website: 'https://kiro.dev/docs/cli/',
    loginHint: 'Run `kiro-cli login` in your terminal',
  },
  {
    id: 'kilo',
    label: 'Kilo Code',
    bin: 'kilo',
    supportsMcp: true,
    defaultModels: ['default'],
    description: 'Kilo Code CLI agent.',
    website: 'https://kilo.ai/docs/cli',
    loginHint: 'Sign in on first launch',
  },
  {
    id: 'vibe',
    label: 'Mistral Vibe',
    bin: 'vibe',
    supportsMcp: true,
    defaultModels: ['devstral'],
    description: 'Mistral Vibe CLI agent.',
    website: 'https://github.com/mistralai/mistral-vibe',
    loginHint: 'Configure using the official Mistral Vibe guide',
  },
  {
    id: 'amp',
    label: 'Amp',
    bin: 'amp',
    supportsMcp: true,
    defaultModels: ['default'],
    description: 'Sourcegraph Amp CLI agent.',
    website: 'https://ampcode.com/manual#install',
    loginHint: 'Sign in on first launch',
  },
  {
    id: 'devin',
    label: 'Devin',
    bin: 'devin',
    supportsMcp: true,
    defaultModels: ['default'],
    description: 'Cognition Devin CLI agent.',
    website: 'https://cli.devin.ai/docs',
    loginHint: 'Sign in on first launch',
  },
  {
    id: 'grok-build',
    label: 'Grok Build',
    bin: 'grok',
    supportsMcp: true,
    defaultModels: ['grok-4'],
    description: 'xAI Grok Build CLI agent.',
    website: 'https://x.ai/cli',
    loginHint: 'Run `grok login --oauth` in your terminal',
  },
];

let cachedAgents: {
  fetchedAt: number;
  deepProbed: boolean;
  agents: LocalAgentInfo[];
  binMap: Map<string, string>;
} | null = null;
let inFlightFast: Promise<LocalAgentInfo[]> | null = null;
let inFlightDeep: Promise<void> | null = null;

export function clearAgentDiscoveryCache(): void {
  cachedAgents = null;
  inFlightFast = null;
  inFlightDeep = null;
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

async function probeBuiltinAgent(
  def: BuiltinAgentDef,
  probeModels = true,
): Promise<{ info: LocalAgentInfo; binPath: string | null }> {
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
        ...(def.website ? { website: def.website } : {}),
        ...(def.loginHint ? { loginHint: def.loginHint } : {}),
      },
    };
  }

  const probeTimeout = probeModels ? PROBE_TIMEOUT_MS : FAST_PROBE_TIMEOUT_MS;
  const versionPromise = safeExec(binPath, ['--version'], probeTimeout);
  let auth: LocalAgentInfo['auth'] = 'unknown';
  let models: string[] = [...def.defaultModels];

  const makeResult = (versionText: string) => ({
    binPath,
    info: {
      id: def.id,
      label: def.label,
      bin: binPath,
      installed: true,
      version: parseVersion(versionText),
      auth,
      models,
      supportsMcp: def.supportsMcp,
      description: def.description,
      ...(def.website ? { website: def.website } : {}),
      ...(def.loginHint ? { loginHint: def.loginHint } : {}),
    } satisfies LocalAgentInfo,
  });

  if (def.id === 'codex') {
    const [verRes, authRes, discoveredModels] = await Promise.all([
      versionPromise,
      safeExec(binPath, ['login', 'status'], probeTimeout),
      probeModels ? probeCodexModels(binPath) : Promise.resolve<string[]>([]),
    ]);
    if (discoveredModels.length > 0) {
      models = discoveredModels;
    }
    if (authRes.ok && /logged in|authenticated/i.test(authRes.text)) {
      auth = 'ready';
    } else if (/not logged in|please log in|unauthenticated/i.test(authRes.text)) {
      auth = 'missing';
    }
    return makeResult(verRes.text);
  }

  if (def.id === 'agy') {
    const [verRes, modelsRes] = await Promise.all([
      versionPromise,
      probeModels ? safeExec(binPath, ['models'], 6_000) : Promise.resolve({ ok: false, text: '' }),
    ]);
    const parsed = probeModels ? parseAgyModelsOutput(modelsRes.text) : [];
    if (parsed.length > 0) {
      models = parsed;
      auth = 'ready';
    } else if (probeModels && /not logged in|sign in|unauthorized/i.test(modelsRes.text)) {
      auth = 'missing';
    }
    return makeResult(verRes.text);
  }

  if (def.id === 'claude') {
    const [verRes, authRes] = await Promise.all([
      versionPromise,
      safeExec(binPath, ['auth', 'status'], probeTimeout),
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
    return makeResult(verRes.text);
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
      probeModels ? safeExec(binPath, ['models']) : Promise.resolve({ ok: false, text: '' }),
    ]);
    const parsed = probeModels ? parseLineModels(modelsRes.text) : [];
    if (parsed.length > 0) {
      models = parsed;
      auth = 'ready';
    }
    return makeResult(verRes.text);
  }

  const verRes = await versionPromise;
  return makeResult(verRes.text);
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

async function buildAgentSnapshot(probeModels: boolean): Promise<LocalAgentInfo[]> {
  const [customDefs, userSettings] = await Promise.all([
    readCustomAgentsFromConfig(),
    getProviderService().getUserSettings().catch(() => ({})),
  ]);
  const [builtinResults, customResults] = await Promise.all([
    Promise.all(BUILTIN_LOCAL_AGENTS.map((def) => probeBuiltinAgent(def, probeModels))),
    Promise.all(customDefs.filter((c) => c && c.id && c.bin).map(probeCustomAgent)),
  ]);

  const customModelsByAgent =
    userSettings && typeof userSettings === 'object' && 'customAgentModels' in userSettings && userSettings.customAgentModels
      ? userSettings.customAgentModels
      : {};

  const binMap = new Map<string, string>();
  const agents: LocalAgentInfo[] = [];

  for (const item of [...builtinResults, ...customResults]) {
    const extraModels = Array.isArray(customModelsByAgent[item.info.id]) ? customModelsByAgent[item.info.id] : [];
    const mergedModels = extraModels.length
      ? [...new Set([...item.info.models, ...extraModels])]
      : item.info.models;
    agents.push({ ...item.info, models: mergedModels });
    if (item.binPath) {
      binMap.set(item.info.id, item.binPath);
    }
  }

  // Sort installed agents first (matching OpenGame's Local Agents list), preserving relative order.
  agents.sort((a, b) => Number(b.installed) - Number(a.installed));

  cachedAgents = { fetchedAt: Date.now(), deepProbed: probeModels, agents, binMap };
  return agents;
}

function enrichAgentModelsInBackground(): void {
  if (inFlightDeep) return;
  const run = buildAgentSnapshot(true)
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      if (inFlightDeep === run) {
        inFlightDeep = null;
      }
    });
  inFlightDeep = run;
}

export async function discoverLocalAgents(options: { refresh?: boolean } = {}): Promise<LocalAgentInfo[]> {
  if (options.refresh === true) {
    return buildAgentSnapshot(true);
  }

  if (cachedAgents) {
    const isFresh = Date.now() - cachedAgents.fetchedAt < DISCOVERY_CACHE_TTL_MS;
    if (!isFresh || !cachedAgents.deepProbed) {
      enrichAgentModelsInBackground();
    }
    return cachedAgents.agents;
  }

  if (!inFlightFast) {
    const fastRun = buildAgentSnapshot(false).finally(() => {
      if (inFlightFast === fastRun) {
        inFlightFast = null;
      }
      enrichAgentModelsInBackground();
    });
    inFlightFast = fastRun;
  }

  return inFlightFast;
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
