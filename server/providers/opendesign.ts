import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { findExecutable, pathCandidates } from '../executables.ts';
import { MissingProviderCredentialsError } from './errors.ts';
import { REPO_ROOT } from '../paths.ts';
import type { LinkBilling } from '../../shared/link-billing.ts';
import {
  parseOpenTvHookId,
  parseTrackingUuid,
  type OpenTvHookId,
} from '../../shared/tracking-config.ts';
import type {
  AccountStatus,
  ModelCapabilities,
  ModelCatalogWarning,
  ModelDescriptor,
  ModelModality,
  ModelOutputProfile,
  ModelParamSpec,
} from '../../shared/types.ts';
import {
  findResolutionMatch,
  getActiveImageProfiles,
  getAllowedDurations,
  getAllowedResolutions,
  isVideoResolution,
  normalizeImageResolution,
  pickClosestDuration,
  resolveSpeechVoice,
} from '../../shared/model-capabilities.ts';
import { videoFrameReferenceError } from '../../shared/node-validation.ts';
import { generateCompatibleText, type CompatibleTextOptions } from './compatible.ts';
import {
  createLinkCatalog,
  isLinkTextOutputModel,
  LinkError,
  linkRoot,
  parseUpstreamAvailability,
} from './link.ts';
import { mimeTypeFromPath } from './atlascloud.ts';

const execFileAsync = promisify(execFile);

export const OPENDESIGN_API_URL = 'https://amr-api.open-design.ai';
export const OPENDESIGN_MODELS_PATH = '/api/v1/media/models?include_audio=true&expand=schema';

const ACCOUNT_CACHE_TTL_MS = 30_000;
const MODELS_CACHE_TTL_MS = 15 * 60_000;

interface VelaProfile {
  linkUrl?: string;
  linkBaseUrl?: string;
  apiUrl?: string;
  controlKey?: string;
  controlKeyId?: string;
  runtimeKey?: string;
  pendingLogin?: unknown;
  user?: {
    id?: string;
    email?: string;
    name?: string;
  };
}

interface VelaConfigFile {
  profiles?: Record<string, VelaProfile>;
}

export interface AccountLoginAttribution {
  readonly hookId?: string;
  readonly entryId?: string;
  readonly entryOccurredAt?: string;
}

export interface AccountLoginFinishRecord {
  readonly outcome: 'success' | 'failure' | 'cancelled';
  readonly hookId: OpenTvHookId;
  readonly entryId: string;
  readonly entryOccurredAt: string;
  readonly durationMs: number;
  readonly error?: unknown;
}

export interface StartLoginOptions {
  readonly requireAuthUrl?: boolean;
  readonly attribution?: AccountLoginAttribution;
  readonly onFinish?: (record: AccountLoginFinishRecord) => void;
}

interface PendingLoginState {
  authUrl?: string;
  error?: string;
  stop: (reason: 'cancelled' | 'timeout' | 'invalid_authorization_url') => void;
}

let cachedStatus: { fetchedAt: number; status: AccountStatus; token?: string; apiUrl: string } | null = null;
let cachedModels: { key: string; fetchedAt: number; models: ModelDescriptor[] } | null = null;
let pendingBalance: { account: AccountStatus; result: Promise<number | null> } | null = null;
let cacheEpoch = 0;
let pendingLogin: PendingLoginState | null = null;

let loadCatalog = createLinkCatalog();

export function clearOpenDesignCaches(): void {
  cacheEpoch += 1;
  cachedStatus = null;
  cachedModels = null;
  pendingBalance = null;
  loadCatalog = createLinkCatalog();
}

export function getCachedAccountUserId(): string | null {
  if (!cachedStatus?.status.signedIn) return null;
  return cachedStatus.status.userId ?? null;
}

function resolveHomeDir(): string {
  const envHome = process.platform === 'win32' ? process.env.USERPROFILE : process.env.HOME;
  return envHome?.trim() || os.homedir();
}

function sharedOpenDesignCredentialsDir(): string {
  const home = resolveHomeDir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'OpenDesign', 'account', 'credentials');
  }
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'OpenDesign', 'account', 'credentials');
  }
  const xdg = process.env.XDG_DATA_HOME && path.isAbsolute(process.env.XDG_DATA_HOME)
    ? process.env.XDG_DATA_HOME
    : path.join(home, '.local', 'share');
  return path.join(xdg, 'OpenDesign', 'account', 'credentials');
}

export async function resolveVelaBinary(): Promise<string | null> {
  const windows = process.platform === 'win32';
  const native = windows ? 'vela.exe' : 'vela';
  const shim = windows ? 'vela.cmd' : 'vela';
  const local = import.meta.url.endsWith('.mjs')
    ? path.join(REPO_ROOT, 'connector', native)
    : path.resolve(process.cwd(), 'node_modules', '.bin', shim);
  return (await findExecutable([
    process.env.OPENTV_VELA_BIN,
    process.env.VELA_BIN,
    local,
    ...pathCandidates(windows ? [native, shim] : [native]),
  ])) ?? null;
}

async function readVelaConfigAt(dir: string): Promise<VelaProfile | null> {
  try {
    const raw = await readFile(path.join(dir, 'config.json'), 'utf8');
    const parsed = JSON.parse(raw) as VelaConfigFile;
    const prod = parsed?.profiles?.prod;
    if (!prod || typeof prod !== 'object') return null;
    return prod;
  } catch {
    return null;
  }
}

async function resolveActiveCredentials(): Promise<{
  amrHome?: string;
  profile: VelaProfile | null;
}> {
  const defaultAmrDir = process.env.AMR_HOME || path.join(resolveHomeDir(), '.amr');
  const defaultProfile = await readVelaConfigAt(defaultAmrDir);
  if (defaultProfile?.controlKey && !defaultProfile.pendingLogin) {
    return { amrHome: process.env.AMR_HOME ? defaultAmrDir : undefined, profile: defaultProfile };
  }

  const sharedDir = sharedOpenDesignCredentialsDir();
  const sharedProfile = await readVelaConfigAt(sharedDir);
  if (sharedProfile?.controlKey && !sharedProfile.pendingLogin) {
    return { amrHome: sharedDir, profile: sharedProfile };
  }

  return { amrHome: process.env.AMR_HOME ? defaultAmrDir : undefined, profile: defaultProfile ?? sharedProfile };
}

// Read the active profile again on enable so rotation invalidates old previews.
export async function getAgentLinkProfile() {
  const { profile } = await resolveActiveCredentials();
  if (!profile?.controlKey || profile.pendingLogin) return null;
  return {
    runtimeKey: profile.runtimeKey?.trim(),
    linkBaseUrl: profile.linkBaseUrl?.trim() || profile.linkUrl?.trim() || 'https://amr-link.open-design.ai',
  };
}

function parseWhoamiOutput(stdout: string): { email?: string; userId?: string } {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let email: string | undefined;
  let userId: string | undefined;
  for (const line of lines) {
    const idMatch = /^ID:\s*(.+)$/i.exec(line);
    if (idMatch) {
      userId = idMatch[1].trim();
      continue;
    }
    if (!email && line.includes('@')) {
      email = line;
    }
  }
  return { email, userId };
}

async function runVelaWhoami(
  bin: string,
  amrHome?: string,
): Promise<{ ok: boolean; email?: string; userId?: string; error?: string }> {
  try {
    const env = amrHome ? { ...process.env, AMR_HOME: amrHome } : process.env;
    const { stdout } = await execFileAsync(bin, ['whoami'], {
      env,
      timeout: 5_000,
      windowsHide: true,
    });
    const parsed = parseWhoamiOutput(stdout);
    return { ok: Boolean(parsed.email || parsed.userId), ...parsed };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// Fetch only on demand so a slow or older CLI never delays sign-in or model discovery.
async function readAvailableBalance(account: AccountStatus): Promise<number | null> {
  try {
    const bin = await resolveVelaBinary();
    if (!bin) return null;
    const { amrHome, profile } = await resolveActiveCredentials();
    if (profile?.user?.id && account.userId && profile.user.id !== account.userId) return null;
    const { stdout } = await execFileAsync(bin, ['billing', 'summary', '--format', 'json'], {
      env: amrHome ? { ...process.env, AMR_HOME: amrHome } : process.env,
      timeout: 5_000,
      windowsHide: true,
    });
    const value: unknown = JSON.parse(stdout)?.totalAvailableCreditsUsd;
    if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))) return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  } catch {
    return null;
  }
}

export async function getAccountBalanceUsd(): Promise<number | null> {
  const account = await getAccountStatus();
  if (!account.signedIn || !account.connectorInstalled) return null;
  if (pendingBalance?.account !== account) {
    pendingBalance = { account, result: readAvailableBalance(account) };
  }
  const request = pendingBalance;
  const amount = await request.result;
  if (pendingBalance === request) pendingBalance = null;
  return cachedStatus?.status === account ? amount : null;
}

async function readVelaVersion(bin: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(bin, ['--version'], {
      timeout: 3_000,
      windowsHide: true,
    });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function getOpenDesignBearer(): Promise<{
  token: string;
  apiUrl: string;
  email?: string;
  userId?: string;
} | null> {
  const status = await getAccountStatus(false);
  if (!status.signedIn || !cachedStatus?.token) return null;
  return {
    token: cachedStatus.token,
    apiUrl: cachedStatus.apiUrl,
    email: status.email,
    userId: status.userId,
  };
}

export async function getAccountStatus(forceRefresh = false): Promise<AccountStatus> {
  if (!forceRefresh && cachedStatus && Date.now() - cachedStatus.fetchedAt < ACCOUNT_CACHE_TTL_MS && !pendingLogin) {
    return cachedStatus.status;
  }

  const bin = await resolveVelaBinary();
  const checkedAt = new Date().toISOString();

  if (!bin) {
    const { profile } = await resolveActiveCredentials();
    const signedIn = Boolean(profile?.controlKey && !profile.pendingLogin);
    const status: AccountStatus = {
      mode: signedIn ? 'hybrid' : 'byok',
      signedIn,
      email: profile?.user?.email,
      userId: profile?.user?.id,
      displayName: profile?.user?.name,
      connectorInstalled: false,
      ...(pendingLogin?.authUrl ? { authUrl: pendingLogin.authUrl } : {}),
      checkedAt,
    };
    cachedStatus = {
      fetchedAt: Date.now(),
      status,
      token: signedIn ? profile?.controlKey : undefined,
      apiUrl: (profile?.apiUrl || OPENDESIGN_API_URL).replace(/\/$/, ''),
    };
    return status;
  }

  const [{ amrHome, profile }, connectorVersion] = await Promise.all([
    resolveActiveCredentials(),
    readVelaVersion(bin),
  ]);

  const whoami = await runVelaWhoami(bin, amrHome);
  const signedIn = Boolean(whoami.ok || (profile?.controlKey && !profile.pendingLogin));
  const email = whoami.email || profile?.user?.email;
  const userId = whoami.userId || profile?.user?.id;
  const displayName = profile?.user?.name;
  const apiUrl = (profile?.apiUrl || OPENDESIGN_API_URL).replace(/\/$/, '');

  const status: AccountStatus = {
    mode: signedIn ? 'hybrid' : 'byok',
    signedIn,
    ...(email ? { email } : {}),
    ...(userId ? { userId } : {}),
    ...(displayName ? { displayName } : {}),
    connectorInstalled: true,
    ...(connectorVersion ? { connectorVersion } : {}),
    ...(pendingLogin?.authUrl ? { authUrl: pendingLogin.authUrl } : {}),
    ...(pendingLogin?.error ? { error: pendingLogin.error } : {}),
    checkedAt,
  };

  cachedStatus = {
    fetchedAt: Date.now(),
    status,
    token: signedIn ? profile?.controlKey : undefined,
    apiUrl,
  };
  return status;
}

// Vela output is meant for a terminal. Never forward arbitrary output or credential-bearing links.
export function authorizationUrl(value?: string): string | undefined {
  if (!value || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol !== 'https:' || !/(^|\.)open-design\.ai$/i.test(url.hostname) ||
      url.username || url.password || url.hash ||
      [...url.searchParams.keys()].some(key => /token|cookie|secret|password|authorization|(?:control|runtime|api)[_-]?key/i.test(key))) return;
  return url.href;
}

// The npm launcher spawns a native vela process. Stop both before the parent exits.
function terminateLoginTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true, stdio: 'ignore', timeout: 3000,
      });
    } else {
      process.kill(-child.pid, 'SIGKILL');
    }
  } catch {
    child.kill('SIGKILL');
  }
}

let loginGeneration = 0;

export function cancelPendingLogin(): void {
  // A request still checking whoami must not spawn a new child after shutdown.
  loginGeneration++;
  pendingLogin?.stop('cancelled');
}

export function isLoginPending(): boolean {
  return pendingLogin !== null;
}

// Share the initial URL wait as well as the child across Studio and MCP requests.
let startingLogin: Promise<AccountStatus> | undefined;

export async function startLogin(options?: StartLoginOptions): Promise<AccountStatus> {
  if (startingLogin) return startingLogin;
  startingLogin = beginLogin(options);
  try {
    return await startingLogin;
  } finally {
    startingLogin = undefined;
  }
}

async function beginLogin(options?: StartLoginOptions): Promise<AccountStatus> {
  const hookId = parseOpenTvHookId(options?.attribution?.hookId) ?? 'settings_account_signin';
  const entryId = parseTrackingUuid(options?.attribution?.entryId) ?? randomUUID();
  const rawEntryAt = options?.attribution?.entryOccurredAt;
  const entryOccurredAt =
    typeof rawEntryAt === 'string' && Number.isFinite(Date.parse(rawEntryAt))
      ? new Date(rawEntryAt).toISOString()
      : new Date().toISOString();
  const startedAt = Date.now();
  let reported = false;
  const finishOnce = (outcome: 'success' | 'failure' | 'cancelled', error?: unknown) => {
    if (reported) return;
    reported = true;
    try {
      options?.onFinish?.({
        outcome,
        hookId,
        entryId,
        entryOccurredAt,
        durationMs: Math.max(0, Date.now() - startedAt),
        ...(error !== undefined ? { error } : {}),
      });
    } catch {
      // Never affect login flow on telemetry callback error.
    }
  };

  const generation = loginGeneration;
  const current = await getAccountStatus(true);
  if (current.signedIn) return current;

  const bin = await resolveVelaBinary();
  if (generation !== loginGeneration) {
    finishOnce('cancelled');
    return current;
  }
  if (!bin) {
    const errorMsg = 'OpenDesign connector (@powerformer/vela-cli) was not found.';
    finishOnce('failure', errorMsg);
    return {
      ...current,
      error: errorMsg,
    };
  }

  if (pendingLogin) {
    return {
      ...current,
      ...(pendingLogin.authUrl ? { authUrl: pendingLogin.authUrl } : {}),
      ...(pendingLogin.error ? { error: pendingLogin.error } : {}),
    };
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OPEN_DESIGN_AMR_PROFILE: 'prod',
    VELA_PROFILE: 'prod',
  };
  const child = spawn(bin, ['login'], {
    env,
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let output = '';
  const initialUrl = Promise.withResolvers<void>();
  const state: PendingLoginState = {
    stop(reason) {
      if (pendingLogin !== state) return;
      state.error = reason;
      release();
      terminateLoginTree(child);
      finishOnce(reason === 'cancelled' ? 'cancelled' : 'failure', reason);
    },
  };
  pendingLogin = state;
  const expiry = setTimeout(() => state.stop('timeout'), 5 * 60_000);
  expiry.unref();

  function release() {
    clearTimeout(expiry);
    if (pendingLogin === state) pendingLogin = null;
    clearOpenDesignCaches();
    initialUrl.resolve();
  }

  const handleChunk = (chunk: Buffer) => {
    if (pendingLogin !== state || state.authUrl) return;
    output = (output + chunk.toString('utf8')).slice(-16_384);
    const urlMatch = /(?:Open this URL to continue:\s*\r?\n\s*|https:\/\/\S*open-design\.ai\S*)(https:\/\/\S+)/i.exec(output) ??
      /(https:\/\/[^\s"'<>]*open-design\.ai[^\s"'<>]*)/i.exec(output);
    if (!urlMatch?.[1]) return;
    const url = authorizationUrl(urlMatch[1]);
    if (!url) return state.stop('invalid_authorization_url');
    state.authUrl = url;
    initialUrl.resolve();
  };

  child.stdout?.on('data', handleChunk);
  child.stderr?.on('data', handleChunk);
  child.stdin?.end();

  child.once('close', (code) => {
    if (pendingLogin !== state) return;
    release();
    if (code !== 0 && !state.authUrl) {
      state.error = `vela login exited with status ${code ?? 'unknown'}`;
    }
    if (code === 0) {
      void getAccountStatus(true)
        .then((after) => {
          if (after.signedIn) {
            finishOnce('success');
          } else {
            finishOnce('failure', 'credentials_not_persisted');
          }
        })
        .catch((err) => {
          finishOnce('failure', err);
        });
    } else {
      finishOnce('failure', state.error ?? `vela login exited with status ${code ?? 'unknown'}`);
    }
  });

  child.once('error', (err) => {
    if (pendingLogin !== state) return;
    state.error = err.message;
    release();
    finishOnce('failure', err);
  });

  // Wait briefly (up to 2.5s) to capture the browser authorization URL before returning non-blocking.
  const waitAbort = new AbortController();
  try {
    await Promise.race([
      initialUrl.promise,
      delay(2_500, undefined, { signal: waitAbort.signal }).catch(() => undefined),
    ]);
  } finally {
    waitAbort.abort();
  }

  if (pendingLogin === state && state.authUrl) return { ...current, authUrl: state.authUrl };
  if (options?.requireAuthUrl && !state.authUrl) state.stop('timeout');
  if (state.error) return { ...current, error: state.error };
  const refreshed = await getAccountStatus(true);
  return {
    ...refreshed,
    ...(state.authUrl ? { authUrl: state.authUrl } : {}),
    ...(state.error ? { error: state.error } : {}),
  };
}

export async function logoutOpenDesign(): Promise<AccountStatus> {
  cancelPendingLogin();
  const bin = await resolveVelaBinary();
  if (bin) {
    const { amrHome } = await resolveActiveCredentials();
    await execFileAsync(bin, ['logout'], {
      env: amrHome ? { ...process.env, AMR_HOME: amrHome } : process.env,
      timeout: 10_000,
      windowsHide: true,
    }).catch(() => {});
  }
  clearOpenDesignCaches();
  return getAccountStatus(true);
}

function parseProfileGroup(group: unknown): {
  profiles: ModelOutputProfile[];
  defaultProfile?: ModelOutputProfile;
} {
  if (!group || typeof group !== 'object') return { profiles: [] };
  const obj = group as Record<string, unknown>;
  const rawList = Array.isArray(obj.profiles) ? obj.profiles : [];
  const profiles: ModelOutputProfile[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const aspectRatio = typeof rec.aspect_ratio === 'string' ? rec.aspect_ratio.trim() : '';
    const resolution = typeof rec.resolution === 'string' ? rec.resolution.trim() : '';
    if (aspectRatio && resolution) {
      profiles.push({ aspectRatio, resolution });
    }
  }
  let defaultProfile: ModelOutputProfile | undefined;
  if (obj.default && typeof obj.default === 'object') {
    const def = obj.default as Record<string, unknown>;
    const aspectRatio = typeof def.aspect_ratio === 'string' ? def.aspect_ratio.trim() : '';
    const resolution = typeof def.resolution === 'string' ? def.resolution.trim() : '';
    if (aspectRatio && resolution) {
      defaultProfile = { aspectRatio, resolution };
    }
  }
  return { profiles, defaultProfile };
}

function parseSpeechCapabilities(row: Record<string, unknown>, caps: Record<string, unknown>): ModelCapabilities {
  const schema = row.input_schema as {
    required?: unknown;
    properties?: { voice?: { enum?: unknown; default?: unknown }; parameters?: { properties?: { text?: { maxLength?: number } } } };
  } | undefined;
  const voice = schema?.properties?.voice;
  const group = caps.voices as { values?: unknown; default?: unknown } | undefined;
  const choices = Array.isArray(voice?.enum) ? voice.enum : Array.isArray(caps.voices) ? caps.voices : group?.values;
  const preferred = voice?.default ?? caps.default_voice ?? group?.default;
  const ids = (Array.isArray(choices) ? choices : [preferred]).map(item =>
    typeof item === 'string' ? item : item?.id,
  );
  const voices = [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id.trim()).map(id => id.trim()))];
  const defaultVoice = typeof preferred === 'string' && voices.includes(preferred.trim()) ? preferred.trim() : voices[0];
  const max = schema?.properties?.parameters?.properties?.text?.maxLength
    ?? (row.limits as { max_prompt_length?: number } | undefined)?.max_prompt_length;
  return {
    ...(voices.length ? { voices, defaultVoice } : {}),
    ...(Array.isArray(schema?.required) && schema.required.includes('voice') ? { voiceRequired: true } : {}),
    ...(typeof max === 'number' && Number.isSafeInteger(max) && max > 0 ? { maxTextLength: max } : {}),
  };
}

function parseOpenDesignCapabilities(
  caps: Record<string, unknown>,
  modality: ModelModality,
  row: Record<string, unknown>,
): { capabilities?: ModelCapabilities; defaultParams?: Record<string, string | number | boolean> } {
  const result: ModelCapabilities = {};
  const defaults: Record<string, string | number | boolean> = {};

  if (row.kind === 'audio_speech' || row.kind === 'audio') {
    Object.assign(result, parseSpeechCapabilities(row, caps));
    if (result.defaultVoice) defaults.voice = result.defaultVoice;
  }

  if (modality === 'video' && typeof caps.max_input_images === 'number' && caps.max_input_images >= 0) {
    result.maxInputImages = caps.max_input_images;
  }

  if (caps.durations && typeof caps.durations === 'object') {
    const d = caps.durations as Record<string, unknown>;
    const values = Array.isArray(d.values)
      ? Array.from(
          new Set(
            d.values
              .map((v) => (typeof v === 'number' ? v : Number(v)))
              .filter((v) => Number.isFinite(v) && v > 0),
          ),
        ).sort((a, b) => a - b)
      : [];
    if (values.length > 0) {
      result.durations = values;
      const def = typeof d.default === 'number' && values.includes(d.default) ? d.default : values[0];
      result.defaultDuration = def;
      defaults.durationSec = def;
    }
  }

  if (caps.resolutions && typeof caps.resolutions === 'object') {
    const r = caps.resolutions as Record<string, unknown>;
    const values = Array.isArray(r.values)
      ? Array.from(new Set(r.values.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())))
      : [];
    if (values.length > 0) {
      result.resolutions = values;
      const def = typeof r.default === 'string' && values.includes(r.default.trim()) ? r.default.trim() : values[0];
      result.defaultResolution = def;
      defaults.resolution = def;
    }
  }

  if (caps.ratios && typeof caps.ratios === 'object') {
    const r = caps.ratios as Record<string, unknown>;
    const values = Array.isArray(r.values)
      ? Array.from(new Set(r.values.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())))
      : [];
    if (values.length > 0) {
      result.aspectRatios = values;
      const def = typeof r.default === 'string' && values.includes(r.default.trim()) ? r.default.trim() : values[0];
      result.defaultAspectRatio = def;
      defaults.aspectRatio = def === 'adaptive' ? 'auto' : def;
    }
  }

  if (modality === 'image') {
    if (caps.sizes && typeof caps.sizes === 'object') {
      const s = caps.sizes as Record<string, unknown>;
      const values = Array.isArray(s.values)
        ? Array.from(new Set(s.values.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())))
        : [];
      if (values.length > 0 && !result.resolutions?.length) {
        result.resolutions = values;
        const def = typeof s.default === 'string' && values.includes(s.default.trim()) ? s.default.trim() : values[0];
        result.defaultResolution = def;
        defaults.resolution = def;
      }
    }

    if (caps.profiles && typeof caps.profiles === 'object') {
      const p = caps.profiles as Record<string, unknown>;
      const gen = parseProfileGroup(p.generations);
      const edit = parseProfileGroup(p.edits);
      if (gen.profiles.length > 0) {
        result.imageProfiles = gen.profiles;
        if (gen.defaultProfile) result.defaultImageProfile = gen.defaultProfile;
        if (!result.resolutions?.length) {
          result.resolutions = Array.from(new Set(gen.profiles.map((pr) => pr.resolution)));
        }
        if (!result.aspectRatios?.length) {
          result.aspectRatios = Array.from(new Set(gen.profiles.map((pr) => pr.aspectRatio)));
        }
        if (gen.defaultProfile) {
          result.defaultResolution = gen.defaultProfile.resolution;
          result.defaultAspectRatio = gen.defaultProfile.aspectRatio;
          defaults.resolution = gen.defaultProfile.resolution;
          defaults.aspectRatio = gen.defaultProfile.aspectRatio;
        }
      }
      if (edit.profiles.length > 0) {
        result.imageEditProfiles = edit.profiles;
        if (edit.defaultProfile) result.defaultImageEditProfile = edit.defaultProfile;
      }
    }
  }

  const hasCapabilities = Object.keys(result).length > 0;
  const hasDefaults = Object.keys(defaults).length > 0;
  return {
    ...(hasCapabilities ? { capabilities: result } : {}),
    ...(hasDefaults ? { defaultParams: defaults } : {}),
  };
}

// Video models whose output geometry follows the input first_frame/last_frame image;
// AMR enforces omitting `ratio` or setting `ratio: "adaptive"` when frame inputs are attached.
const FIRST_FRAME_RATIO_VIDEO_MODELS = new Set([
  'wan-2.7',
  'doubao-seedance-2-5-260628',
  'doubao-seedance-2-5-flash-261115',
  'kling-4.5-preview',
]);

// Video models that always generate native audio and reject `generate_audio: false`.
const ALWAYS_ON_AUDIO_VIDEO_MODELS = new Set(['magi-2']);

// Video models whose AMR input schema does not accept a `generate_audio` field.
const NO_AUDIO_PARAM_VIDEO_MODELS = new Set(['wan-2.7']);

// Video models known to produce native audio output.
const NATIVE_AUDIO_VIDEO_MODELS = new Set([
  'doubao-seedance-2-5-260628',
  'doubao-seedance-2-5-flash-261115',
  'magi-2',
  'wan-2.7',
  'happywan',
]);

function buildOpenDesignParamSpecs(
  modelId: string,
  modality: ModelModality,
  kind: string,
  capabilities?: ModelCapabilities,
  defaultParams?: Record<string, string | number | boolean>,
): ModelParamSpec[] {
  const specs: ModelParamSpec[] = [];

  if (capabilities?.aspectRatios?.length) {
    const mappedRatios = Array.from(
      new Set(capabilities.aspectRatios.map((r) => (r === 'adaptive' ? 'auto' : r))),
    );
    const followsFirstFrame = modality === 'video' && FIRST_FRAME_RATIO_VIDEO_MODELS.has(modelId);
    specs.push({
      key: 'aspectRatio',
      label: 'Aspect Ratio',
      type: 'select',
      options: mappedRatios,
      ...(typeof defaultParams?.aspectRatio === 'string' ? { defaultValue: defaultParams.aspectRatio } : {}),
      ...(followsFirstFrame
        ? {
            description:
              'Mapped to AMR "ratio" for text-to-video. When a first_frame/last_frame image is provided, output follows the input image ratio ("adaptive").',
          }
        : modality === 'video'
          ? { description: 'Mapped to AMR "ratio" parameter.' }
          : {}),
    });
  }

  if (capabilities?.resolutions?.length) {
    specs.push({
      key: 'resolution',
      label: 'Resolution',
      type: 'select',
      options: [...capabilities.resolutions],
      ...(typeof defaultParams?.resolution === 'string' ? { defaultValue: defaultParams.resolution } : {}),
    });
  }

  if (modality === 'video' && capabilities?.durations?.length) {
    const sorted = [...capabilities.durations].sort((a, b) => a - b);
    const contiguous = sorted.length > 4 && sorted.every((v, i) => v === sorted[0] + i);
    specs.push({
      key: 'durationSec',
      label: 'Duration (seconds)',
      type: contiguous ? 'number' : 'select',
      ...(contiguous
        ? { min: sorted[0], max: sorted[sorted.length - 1], step: 1 }
        : { options: sorted }),
      ...(typeof defaultParams?.durationSec === 'number' ? { defaultValue: defaultParams.durationSec } : {}),
    });
  }

  if (modality === 'video' && !NO_AUDIO_PARAM_VIDEO_MODELS.has(modelId) && !ALWAYS_ON_AUDIO_VIDEO_MODELS.has(modelId)) {
    if (NATIVE_AUDIO_VIDEO_MODELS.has(modelId)) {
      specs.push({
        key: 'generateAudio',
        label: 'Generate Audio',
        type: 'boolean',
        defaultValue: true,
      });
    }
  }

  if (kind === 'audio' || kind === 'audio_speech') {
    specs.push({
      key: 'voice',
      label: 'Voice ID',
      type: capabilities?.voices?.length ? 'select' : 'string',
      ...(capabilities?.voices?.length ? { options: capabilities.voices, defaultValue: capabilities.defaultVoice } : {}),
      description: 'Provider voice identifier for text-to-speech synthesis.',
    });
  } else if (kind === 'audio_music') {
    specs.push({
      key: 'durationSec',
      label: 'Duration (seconds)',
      type: 'number',
      min: 3,
      max: 600,
      step: 1,
    });
  }

  return specs;
}

export function normalizeOpenDesignRow(row: Record<string, unknown>): ModelDescriptor | null {
  const modelId = typeof row.model === 'string' ? row.model.trim() : '';
  const kind = typeof row.kind === 'string' ? row.kind.trim() : '';
  if (!modelId) return null;
  const { available, disabledReason } = parseUpstreamAvailability(row);

  let modality: ModelModality | null = null;
  const categories: string[] = [];
  if (kind === 'image') {
    modality = 'image';
    categories.push('TEXT-TO-IMAGE');
  } else if (kind === 'video') {
    modality = 'video';
    categories.push('IMAGE-TO-VIDEO', 'TEXT-TO-VIDEO');
  } else if (kind === 'audio' || kind === 'audio_speech') {
    modality = 'audio';
    categories.push('TEXT-TO-SPEECH');
  } else if (kind === 'audio_music') {
    modality = 'audio';
    categories.push('TEXT-TO-MUSIC');
  } else if (kind === 'audio_sound_effects') {
    modality = 'audio';
    categories.push('TEXT-TO-SFX');
  } else {
    return null;
  }

  const caps = row.capabilities && typeof row.capabilities === 'object' ? (row.capabilities as Record<string, unknown>) : {};
  const { capabilities, defaultParams } = parseOpenDesignCapabilities(caps, modality, row);
  const recommended = Array.isArray(row.recommended_capabilities)
    ? row.recommended_capabilities.filter((v): v is string => typeof v === 'string')
    : [];
  const label =
    (typeof row.display_name === 'string' && row.display_name.trim()) ||
    modelId;
  const description =
    (typeof row.llm_description === 'string' && row.llm_description.trim()) ||
    (typeof row.description === 'string' && row.description.trim()) ||
    undefined;

  const supportsReferenceImages =
    caps.edits === true || (typeof caps.max_input_images === 'number' && caps.max_input_images > 0);
  const supportsFirstLastFrame =
    modality === 'video' && typeof caps.max_input_images === 'number' && caps.max_input_images >= 2;
  const supportsVideoInput =
    modality === 'video' && typeof caps.max_input_videos === 'number' && caps.max_input_videos > 0;
  const supportsAudioOutput =
    modality === 'audio' || (modality === 'video' && NATIVE_AUDIO_VIDEO_MODELS.has(modelId));

  const supportedModes: string[] = [];
  if (modality === 'image') {
    supportedModes.push('text-to-image');
    if (supportsReferenceImages) supportedModes.push('image-to-image');
  } else if (modality === 'video') {
    supportedModes.push('text-to-video');
    if (supportsReferenceImages) supportedModes.push('image-to-video');
    if (supportsFirstLastFrame) supportedModes.push('first-last-frame-to-video');
    if (supportsVideoInput) supportedModes.push('video-to-video');
    if (supportsVideoInput || recommended.some((value) => value.toLowerCase() === 'multi_reference')) {
      supportedModes.push('reference-to-video');
    }
  } else if (kind === 'audio_music') {
    supportedModes.push('text-to-music');
  } else if (kind === 'audio_sound_effects') {
    supportedModes.push('text-to-sound-effects');
  } else {
    supportedModes.push('text-to-speech');
  }

  const paramSpecs = buildOpenDesignParamSpecs(modelId, modality, kind, capabilities, defaultParams);

  return {
    id: `opendesign:${modelId}`,
    name: label,
    displayName: label,
    providerId: 'opendesign-account',
    providerKind: 'opendesign-account',
    modality,
    categories: [...new Set([...categories, ...recommended.map((r) => r.toUpperCase())])],
    ...(description ? { description: description.slice(0, 500) } : {}),
    costTier: 'standard',
    priceLabel: 'OpenDesign Cloud',
    supportedModes,
    ...(capabilities ? { capabilities } : {}),
    ...(defaultParams ? { defaultParams } : {}),
    ...(paramSpecs.length > 0 ? { paramSpecs } : {}),
    ...(supportsAudioOutput ? { supportsAudioOutput: true } : {}),
    supportsReferenceImages,
    supportsFirstLastFrame,
    ...(available ? {} : { available: false, ...(disabledReason ? { disabledReason } : {}) }),
  };
}

async function requireLinkProfile() {
  const profile = await getAgentLinkProfile();
  if (!profile?.runtimeKey) throw new LinkError(401);
  return { ...profile, runtimeKey: profile.runtimeKey };
}

function buildOpenDesignTextModels(
  data: Awaited<ReturnType<typeof loadCatalog>>['data'],
  options?: { excludeModelIds?: ReadonlySet<string>; failClosedUntyped?: boolean },
): ModelDescriptor[] {
  const excluded = options?.excludeModelIds;
  const failClosedUntyped = Boolean(options?.failClosedUntyped);
  const models: ModelDescriptor[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    const rawId = item.id.trim();
    if (!rawId) continue;
    const prefixedId = `opendesign:${rawId}`;
    if (seen.has(prefixedId)) continue;
    if (!isLinkTextOutputModel(item)) continue;
    if (excluded?.has(rawId) || excluded?.has(prefixedId)) continue;
    const isUntyped = !item.architecture?.output_modalities?.length;
    if (isUntyped && failClosedUntyped) continue;
    seen.add(prefixedId);

    const { available, disabledReason } = parseUpstreamAvailability(item as unknown as Record<string, unknown>);
    models.push({
      id: prefixedId,
      name: item.name || rawId,
      displayName: item.name || rawId,
      providerId: 'opendesign-account',
      providerKind: 'opendesign-account',
      modality: 'text',
      ...(available && item.default ? { isDefault: true } : {}),
      categories: ['LLM'],
      costTier: 'standard',
      priceLabel: 'OpenDesign Cloud',
      ...(available ? {} : { available: false, ...(disabledReason ? { disabledReason } : {}) }),
    });
  }
  return models;
}

export async function listOpenDesignTextModels(
  refresh = false,
  signal?: AbortSignal,
  options?: { excludeModelIds?: ReadonlySet<string>; failClosedUntyped?: boolean },
): Promise<ModelDescriptor[]> {
  const { linkBaseUrl, runtimeKey } = await requireLinkProfile();
  try {
    const { data } = await loadCatalog(linkBaseUrl, runtimeKey, { refresh, signal });
    let excludeModelIds = options?.excludeModelIds;
    let failClosedUntyped = Boolean(options?.failClosedUntyped);
    const hasUntypedEntry = data.some((item) => !item.architecture?.output_modalities?.length);
    if (!excludeModelIds && hasUntypedEntry) {
      const mediaResult = await listOpenDesignMediaModelsDetailed(false);
      if (mediaResult.warning) {
        failClosedUntyped = true;
      } else if (mediaResult.models.length > 0) {
        excludeModelIds = new Set(mediaResult.models.map((m) => m.id));
      }
    }
    return buildOpenDesignTextModels(data, { excludeModelIds, failClosedUntyped });
  } catch (error) {
    signal?.throwIfAborted();
    throw error instanceof LinkError ? error : new LinkError();
  }
}

export async function listOpenDesignModelsWithWarnings(
  forceRefresh = false,
  modality?: ModelModality,
): Promise<{ models: ModelDescriptor[]; warnings: ModelCatalogWarning[] }> {
  const warnings: ModelCatalogWarning[] = [];
  const wantsText = !modality || modality === 'text';

  const mediaPromise = listOpenDesignMediaModelsDetailed(forceRefresh);
  const linkDataPromise: Promise<Awaited<ReturnType<typeof loadCatalog>>['data'] | null> = wantsText
    ? (async () => {
        const profile = await getAgentLinkProfile();
        if (!profile) return null;
        if (!profile.runtimeKey) {
          warnings.push({
            providerId: 'opendesign-account',
            modality: 'text',
            code: 'missing_runtime_key',
            message: 'OpenDesign credentials are missing runtimeKey; sign in again to sync text models.',
          });
          return null;
        }
        try {
          const { data } = await loadCatalog(profile.linkBaseUrl, profile.runtimeKey, { refresh: forceRefresh });
          return data;
        } catch (error) {
          warnings.push({
            providerId: 'opendesign-account',
            modality: 'text',
            code: 'text_catalog_failed',
            message: error instanceof LinkError ? error.message : 'Failed to load OpenDesign text models.',
          });
          return null;
        }
      })()
    : Promise.resolve(null);

  const [mediaResult, linkData] = await Promise.all([mediaPromise, linkDataPromise]);
  if (mediaResult.warning) {
    warnings.push(mediaResult.warning);
  }

  const mediaIds = new Set(mediaResult.models.map((m) => m.id));
  const filteredText = linkData
    ? buildOpenDesignTextModels(linkData, {
        excludeModelIds: mediaIds,
        failClosedUntyped: Boolean(mediaResult.warning),
      })
    : [];
  const combined = modality === 'text'
    ? filteredText
    : wantsText
      ? [...mediaResult.models, ...filteredText]
      : mediaResult.models.filter((m) => m.modality === modality);

  return { models: combined, warnings };
}

export async function listOpenDesignModels(forceRefresh = false, modality?: ModelModality): Promise<ModelDescriptor[]> {
  const { models } = await listOpenDesignModelsWithWarnings(forceRefresh, modality);
  return models;
}

async function listOpenDesignMediaModelsDetailed(
  forceRefresh: boolean,
): Promise<{ models: ModelDescriptor[]; warning?: ModelCatalogWarning; status?: number }> {
  const epoch = cacheEpoch;
  const auth = await getOpenDesignBearer();
  if (!auth) return { models: [] };

  const key = createHash('sha256').update(JSON.stringify([auth.apiUrl, auth.token])).digest('hex');
  const matchingCache = cachedModels && cachedModels.key === key ? cachedModels : null;
  if (!forceRefresh && matchingCache && Date.now() - matchingCache.fetchedAt < MODELS_CACHE_TTL_MS) {
    return { models: matchingCache.models };
  }

  try {
    const res = await fetch(`${auth.apiUrl}${OPENDESIGN_MODELS_PATH}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      return {
        models: matchingCache?.models ?? [],
        status: res.status,
        warning: {
          providerId: 'opendesign-account',
          code: 'media_catalog_failed',
          message: `Failed to load OpenDesign media models (HTTP ${res.status}).`,
        },
      };
    }
    const json = (await res.json()) as { models?: unknown[] };
    const rows = Array.isArray(json?.models) ? json.models : [];
    const seen = new Set<string>();
    const models: ModelDescriptor[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const normalized = normalizeOpenDesignRow(row as Record<string, unknown>);
      if (!normalized || seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      models.push(normalized);
    }

    if (epoch === cacheEpoch) {
      cachedModels = { key, fetchedAt: Date.now(), models };
    }
    return { models };
  } catch {
    return {
      models: matchingCache?.models ?? [],
      warning: {
        providerId: 'opendesign-account',
        code: 'media_catalog_failed',
        message: 'Failed to load OpenDesign media models.',
      },
    };
  }
}

async function listOpenDesignMediaModels(forceRefresh: boolean): Promise<ModelDescriptor[]> {
  const { models } = await listOpenDesignMediaModelsDetailed(forceRefresh);
  return models;
}

export function deriveOpenDesignUploadKeys(
  taskKey: string,
  slot: string,
): { initKey: string; commitKey: string } {
  const prefix = `${taskKey.trim()}-${slot}`;
  return {
    initKey: `${prefix}-init`,
    commitKey: `${prefix}-commit`,
  };
}

async function uploadOpenDesignReference(
  apiBase: string,
  token: string,
  input: string | Buffer,
  signal?: AbortSignal,
  taskKey?: string,
  slot = 'upload',
): Promise<string> {
  let bytes: Buffer;
  let mimeType = 'image/png';
  if (Buffer.isBuffer(input)) {
    bytes = input;
  } else if (/^data:([^;]+);base64,(.+)$/i.test(input)) {
    const m = /^data:([^;]+);base64,(.+)$/i.exec(input)!;
    mimeType = m[1];
    bytes = Buffer.from(m[2], 'base64');
  } else if (/^https?:\/\//i.test(input)) {
    const fetched = await fetch(input, { signal });
    if (!fetched.ok) throw new Error(`Failed to fetch reference image (${fetched.status})`);
    mimeType = fetched.headers.get('content-type')?.split(';')[0] || 'image/png';
    bytes = Buffer.from(await fetched.arrayBuffer());
  } else {
    bytes = await readFile(input);
    mimeType = mimeTypeFromPath(input);
  }

  const { initKey, commitKey } = deriveOpenDesignUploadKeys(taskKey?.trim() || randomUUID(), slot);
  const baseHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  const createRes = await fetch(`${apiBase}/api/v1/media/uploads`, {
    method: 'POST',
    headers: { ...baseHeaders, 'Idempotency-Key': initKey },
    body: JSON.stringify({ size_bytes: bytes.length, mime_type: mimeType }),
    signal: signal ?? AbortSignal.timeout(30_000),
  });
  if (!createRes.ok) {
    throw new Error(`OpenDesign upload init failed (HTTP ${createRes.status})`);
  }
  const created = (await createRes.json()) as { asset_id?: string; upload_url?: string };
  if (!created.asset_id || !created.upload_url) {
    throw new Error('OpenDesign upload init returned invalid payload');
  }

  const putRes = await fetch(created.upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType, 'Content-Length': String(bytes.length) },
    body: bytes as unknown as BodyInit,
    signal: signal ?? AbortSignal.timeout(60_000),
  });
  if (!putRes.ok) {
    throw new Error(`OpenDesign upload storage PUT failed (HTTP ${putRes.status})`);
  }

  const commitRes = await fetch(`${apiBase}/api/v1/media/uploads/${encodeURIComponent(created.asset_id)}/commit`, {
    method: 'POST',
    headers: { ...baseHeaders, 'Idempotency-Key': commitKey },
    body: '{}',
    signal: signal ?? AbortSignal.timeout(30_000),
  });
  if (!commitRes.ok) {
    throw new Error(`OpenDesign upload commit failed (HTTP ${commitRes.status})`);
  }
  return created.asset_id;
}

export class OpenDesignMediaError extends Error {
  readonly status: number;
  readonly billing?: LinkBilling;
  readonly authExpired?: boolean;

  constructor(modality: 'image' | 'video' | 'audio', status: number, errText: string) {
    const summary = errText.slice(0, 300);
    super(`OpenDesign ${modality} submit HTTP ${status}: ${summary}`);
    this.status = status;
    if (status === 402) {
      this.billing = {
        code: 'insufficient_balance',
        rechargeUrl: 'https://open-design.ai/cloud/dashboard?billing=recharge',
      };
    } else if (status === 403) {
      this.billing = {
        code: 'tier_limit_exceeded',
        rechargeUrl: 'https://open-design.ai/cloud/dashboard?billing=plan',
      };
    } else if (status === 401) {
      this.authExpired = true;
    }
  }
}

function stripProviderPrefix(modelId: string): string {
  return modelId.startsWith('opendesign:') ? modelId.slice('opendesign:'.length) : modelId;
}

async function pollOpenDesignTask(
  taskUrl: string,
  token: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Record<string, any>> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    await delay(2_500, undefined, { signal });
    const res = await fetch(taskUrl, {
      headers: { Authorization: `Bearer ${token}` },
      signal: signal ?? AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) continue;
      throw new Error(`OpenDesign task poll HTTP ${res.status}`);
    }
    const task = (await res.json()) as Record<string, any>;
    if (task.status === 'succeeded') return task;
    if (['failed', 'expired', 'cancelled', 'canceled'].includes(String(task.status))) {
      throw new Error(`OpenDesign task ${task.status}: ${JSON.stringify(task.error ?? {})}`);
    }
  }
  throw new Error('OpenDesign media generation timed out');
}

export function buildOpenDesignImagePayload(
  opts: {
    modelId: string;
    prompt: string;
    aspectRatio?: string;
    resolution?: string;
    uploadedAssetIds?: string[];
  },
  modelDesc?: ModelDescriptor,
): Record<string, unknown> {
  const uploaded = opts.uploadedAssetIds ?? [];
  const modeHint = uploaded.length > 0 ? 'image-to-image' : 'text-to-image';
  const { profiles, defaultProfile } = getActiveImageProfiles(modelDesc, modeHint);

  let output: { aspect_ratio: string; resolution: string } | undefined;
  let size: string | undefined;
  const requestedAspect = opts.aspectRatio && opts.aspectRatio !== 'auto' ? opts.aspectRatio.trim() : undefined;
  const requestedRes = normalizeImageResolution(opts.resolution);

  if (profiles.length > 0) {
    if (requestedAspect) {
      const byAspect = profiles.filter((p) => p.aspectRatio === requestedAspect);
      if (byAspect.length > 0) {
        const exact = requestedRes
          ? byAspect.find((p) => p.resolution.toLowerCase() === requestedRes.toLowerCase())
          : undefined;
        const picked =
          exact ??
          (defaultProfile ? byAspect.find((p) => p.resolution === defaultProfile.resolution) : undefined) ??
          byAspect[0];
        output = { aspect_ratio: picked.aspectRatio, resolution: picked.resolution };
      } else {
        const fallback = defaultProfile ?? profiles[0];
        output = { aspect_ratio: fallback.aspectRatio, resolution: fallback.resolution };
      }
    } else if (requestedRes) {
      const byRes = profiles.filter((p) => p.resolution.toLowerCase() === requestedRes.toLowerCase());
      if (byRes.length > 0) {
        const picked =
          (defaultProfile ? byRes.find((p) => p.aspectRatio === defaultProfile.aspectRatio) : undefined) ??
          byRes[0];
        output = { aspect_ratio: picked.aspectRatio, resolution: picked.resolution };
      }
    }
  } else if (requestedAspect) {
    const allowedRes = getAllowedResolutions('image', modelDesc, requestedAspect, modeHint);
    const safeRes =
      findResolutionMatch(allowedRes, requestedRes) ??
      (modelDesc?.capabilities?.defaultResolution && !isVideoResolution(modelDesc.capabilities.defaultResolution)
        ? modelDesc.capabilities.defaultResolution
        : undefined) ??
      (allowedRes[0] && !isVideoResolution(allowedRes[0]) ? allowedRes[0] : '1K');
    output = { aspect_ratio: requestedAspect, resolution: safeRes };
  } else if (requestedRes) {
    const publishedRes = (modelDesc?.capabilities?.resolutions ?? []).filter(
      (r) => !isVideoResolution(r),
    );
    if (publishedRes.length > 0) {
      size =
        findResolutionMatch(publishedRes, requestedRes) ??
        findResolutionMatch(publishedRes, modelDesc?.capabilities?.defaultResolution) ??
        publishedRes[0];
    }
  }

  return {
    model: opts.modelId,
    prompt: opts.prompt,
    ...(uploaded.length ? { images: uploaded } : {}),
    ...(output ? { output } : size ? { size } : {}),
  };
}

export async function generateOpenDesignImage(opts: {
  model: string;
  prompt: string;
  aspectRatio?: string;
  resolution?: string;
  referenceImages?: Array<string | Buffer>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}): Promise<{ urls: string[]; taskId: string }> {
  const auth = await getOpenDesignBearer();
  if (!auth) throw new MissingProviderCredentialsError('OpenDesign account is not signed in');
  const modelId = stripProviderPrefix(opts.model);
  const taskKey = opts.idempotencyKey?.trim() || randomUUID();
  const headers = {
    Authorization: `Bearer ${auth.token}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': taskKey,
  };

  const uploaded = opts.referenceImages?.length
    ? await Promise.all(
        opts.referenceImages.map((r, idx) =>
          uploadOpenDesignReference(auth.apiUrl, auth.token, r, opts.signal, taskKey, `ref-${idx}`),
        ),
      )
    : [];

  const endpoint = uploaded.length > 0 ? '/api/v1/media/images/edits' : '/api/v1/media/images/generations';
  const catalog = await listOpenDesignMediaModels(false).catch(() => []);
  const modelDesc = catalog.find((m) => m.id === `opendesign:${modelId}`);
  const payload = buildOpenDesignImagePayload(
    {
      modelId,
      prompt: opts.prompt,
      aspectRatio: opts.aspectRatio,
      resolution: opts.resolution,
      uploadedAssetIds: uploaded,
    },
    modelDesc,
  );

  const submitRes = await fetch(`${auth.apiUrl}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: opts.signal ?? AbortSignal.timeout(90_000),
  });
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    throw new OpenDesignMediaError('image', submitRes.status, errText);
  }
  const submitted = (await submitRes.json()) as { task_id?: string };
  if (!submitted.task_id) throw new Error('OpenDesign did not return task_id');

  const task = await pollOpenDesignTask(
    `${auth.apiUrl}/api/v1/media/images/tasks/${encodeURIComponent(submitted.task_id)}`,
    auth.token,
    180_000,
    opts.signal,
  );
  const urls = Array.isArray(task.assets)
    ? task.assets.map((a: any) => a?.url).filter((u: unknown): u is string => typeof u === 'string')
    : [];
  if (!urls.length) throw new Error('OpenDesign image task succeeded without assets');
  return { urls, taskId: submitted.task_id };
}

function checkVideoImages(modelId: string, frames: number, references: number, model?: ModelDescriptor) {
  if (frames && references) {
    const conflict = videoFrameReferenceError(`opendesign:${modelId}`, model);
    if (conflict) throw new Error(conflict);
  }
  const limit = model?.capabilities?.maxInputImages;
  if (limit !== undefined && frames + references > limit) {
    throw new Error(`${model?.displayName || modelId} 最多支持 ${limit} 张输入图片，请移除多余图片、关闭角色一致性参考或切换模型。`);
  }
}

export function buildOpenDesignVideoPayload(
  opts: {
    modelId: string;
    prompt: string;
    images?: Array<{ asset_id: string; role: string }>;
    videos?: Array<{ asset_id: string; role: string }>;
    duration?: number;
    resolution?: string;
    aspectRatio?: string;
    generateAudio?: boolean;
  },
  modelDesc?: ModelDescriptor,
): Record<string, unknown> {
  const caps = modelDesc?.capabilities;
  const images = opts.images ?? [];
  const videos = opts.videos ?? [];
  const frameCount = images.filter((img) => img.role === 'first_frame' || img.role === 'last_frame').length;
  checkVideoImages(opts.modelId, frameCount, images.length - frameCount, modelDesc);

  let effectiveDuration = opts.duration;
  if (caps?.durations?.length) {
    const allowedDurations = getAllowedDurations(modelDesc);
    if (effectiveDuration !== undefined && !allowedDurations.includes(effectiveDuration)) {
      effectiveDuration = pickClosestDuration(allowedDurations, effectiveDuration, caps.defaultDuration);
    }
  }

  let effectiveResolution = opts.resolution;
  if (caps?.resolutions?.length) {
    const allowedRes = getAllowedResolutions('video', modelDesc);
    if (effectiveResolution) {
      effectiveResolution =
        findResolutionMatch(allowedRes, effectiveResolution) ??
        findResolutionMatch(allowedRes, caps.defaultResolution) ??
        allowedRes[0];
    }
  }

  // AMR /api/v1/media/videos/tasks expects `ratio` (not `aspect_ratio`).
  // For models whose first-frame geometry controls output dimensions, AMR enforces
  // omitting `ratio` or sending `ratio: "adaptive"` when frame inputs are attached.
  let effectiveRatio: string | undefined;
  const trimmedAspect = opts.aspectRatio?.trim();
  const supportsAdaptive = Boolean(caps?.aspectRatios?.includes('adaptive'));
  if (frameCount && FIRST_FRAME_RATIO_VIDEO_MODELS.has(opts.modelId)) {
    effectiveRatio = supportsAdaptive ? 'adaptive' : undefined;
  } else if (trimmedAspect === 'auto' || trimmedAspect === 'adaptive') {
    effectiveRatio = supportsAdaptive ? 'adaptive' : undefined;
  } else if (trimmedAspect) {
    if (!caps?.aspectRatios?.length || caps.aspectRatios.includes(trimmedAspect)) {
      effectiveRatio = trimmedAspect;
    } else if (caps.defaultAspectRatio && caps.defaultAspectRatio !== 'adaptive') {
      effectiveRatio = caps.defaultAspectRatio;
    }
  }

  // Respect per-model `generate_audio` wire constraints so AMR never rejects valid requests.
  // Models without native audio controls (e.g. kling-4.5-preview) have supportsAudioOutput unset/false
  // and reject `generate_audio: false`.
  let effectiveGenerateAudio: boolean | undefined = opts.generateAudio;
  if (
    NO_AUDIO_PARAM_VIDEO_MODELS.has(opts.modelId) ||
    (modelDesc ? modelDesc.supportsAudioOutput !== true : !NATIVE_AUDIO_VIDEO_MODELS.has(opts.modelId))
  ) {
    effectiveGenerateAudio = undefined;
  } else if (ALWAYS_ON_AUDIO_VIDEO_MODELS.has(opts.modelId) && effectiveGenerateAudio === false) {
    effectiveGenerateAudio = undefined;
  }

  return {
    model: opts.modelId,
    prompt: opts.prompt,
    ...(images.length ? { images } : {}),
    ...(videos.length ? { videos } : {}),
    ...(effectiveDuration ? { duration: effectiveDuration } : {}),
    ...(effectiveResolution ? { resolution: effectiveResolution } : {}),
    ...(effectiveRatio ? { ratio: effectiveRatio } : {}),
    ...(effectiveGenerateAudio !== undefined ? { generate_audio: effectiveGenerateAudio } : {}),
  };
}

export function dedupeOpenDesignVideoReferenceImages(opts: {
  image?: string | Buffer;
  lastImage?: string | Buffer;
  referenceImages?: Array<string | Buffer>;
}): Array<string | Buffer> {
  if (!opts.referenceImages?.length) return [];
  const sameInput = (a: string | Buffer | undefined, b: string | Buffer): boolean => {
    if (a === undefined) return false;
    if (typeof a === 'string' && typeof b === 'string') return a === b;
    if (Buffer.isBuffer(a) && Buffer.isBuffer(b)) return a.equals(b);
    return false;
  };
  const deduped: Array<string | Buffer> = [];
  for (const ref of opts.referenceImages) {
    if (sameInput(opts.image, ref) || sameInput(opts.lastImage, ref)) continue;
    if (deduped.some((existing) => sameInput(existing, ref))) continue;
    deduped.push(ref);
  }
  return deduped;
}

export async function generateOpenDesignVideo(opts: {
  model: string;
  prompt: string;
  image?: string | Buffer;
  lastImage?: string | Buffer;
  referenceImages?: Array<string | Buffer>;
  video?: string | Buffer;
  duration?: number;
  resolution?: string;
  aspectRatio?: string;
  generateAudio?: boolean;
  idempotencyKey?: string;
  signal?: AbortSignal;
}): Promise<{ buffers: Buffer[]; taskId: string }> {
  const modelId = stripProviderPrefix(opts.model);
  const treatFirstImageAsStyleRef = Boolean(opts.video && !opts.lastImage);
  const uniqueRefs = dedupeOpenDesignVideoReferenceImages(opts);
  const frameCount = Number(Boolean(opts.image) && !treatFirstImageAsStyleRef) + Number(Boolean(opts.lastImage));
  const referenceCount = uniqueRefs.length + Number(Boolean(opts.image) && treatFirstImageAsStyleRef);
  checkVideoImages(modelId, frameCount, referenceCount);
  const auth = await getOpenDesignBearer();
  if (!auth) throw new MissingProviderCredentialsError('OpenDesign account is not signed in');
  const catalog = await listOpenDesignMediaModels(false).catch(() => []);
  const modelDesc = catalog.find((m) => m.id === `opendesign:${modelId}`);
  checkVideoImages(modelId, frameCount, referenceCount, modelDesc);
  const taskKey = opts.idempotencyKey?.trim() || randomUUID();
  const headers = {
    Authorization: `Bearer ${auth.token}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': taskKey,
  };

  const videos: Array<{ asset_id: string; role: string }> = [];
  if (opts.video) {
    const vidId = await uploadOpenDesignReference(
      auth.apiUrl,
      auth.token,
      opts.video,
      opts.signal,
      taskKey,
      'video-ref',
    );
    videos.push({ asset_id: vidId, role: 'reference' });
  }

  // When an input reference video is supplied without a separate lastImage (V2V stylization, e.g. HappyWan),
  // attach the accompanying image as a style `reference` so it doesn't conflict with video-conditioned motion.
  const images: Array<{ asset_id: string; role: string }> = [];
  if (opts.image) {
    const id = await uploadOpenDesignReference(
      auth.apiUrl,
      auth.token,
      opts.image,
      opts.signal,
      taskKey,
      'first-frame',
    );
    images.push({ asset_id: id, role: treatFirstImageAsStyleRef ? 'reference' : 'first_frame' });
  }
  if (opts.lastImage) {
    const id = await uploadOpenDesignReference(
      auth.apiUrl,
      auth.token,
      opts.lastImage,
      opts.signal,
      taskKey,
      'last-frame',
    );
    images.push({ asset_id: id, role: 'last_frame' });
  }
  // Never re-upload first/last frame paths as redundant `reference` entries;
  // workflow executor includes frame paths inside `referenceImagePaths`, which
  // otherwise causes AMR models with max_input_images=2 (e.g. Kling 4.5) to HTTP 400.
  if (uniqueRefs.length) {
    const refIds = await Promise.all(
      uniqueRefs.map((ref, idx) =>
        uploadOpenDesignReference(auth.apiUrl, auth.token, ref, opts.signal, taskKey, `ref-${idx}`),
      ),
    );
    for (const id of refIds) {
      images.push({ asset_id: id, role: 'reference' });
    }
  }

  const payload = buildOpenDesignVideoPayload(
    {
      modelId,
      prompt: opts.prompt,
      images,
      videos,
      duration: opts.duration,
      resolution: opts.resolution,
      aspectRatio: opts.aspectRatio,
      generateAudio: opts.generateAudio,
    },
    modelDesc,
  );

  const submitRes = await fetch(`${auth.apiUrl}/api/v1/media/videos/tasks`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: opts.signal ?? AbortSignal.timeout(90_000),
  });
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    throw new OpenDesignMediaError('video', submitRes.status, errText);
  }
  const submitted = (await submitRes.json()) as { task_id?: string };
  if (!submitted.task_id) throw new Error('OpenDesign did not return task_id');

  const taskUrl = `${auth.apiUrl}/api/v1/media/videos/tasks/${encodeURIComponent(submitted.task_id)}`;
  await pollOpenDesignTask(taskUrl, auth.token, 600_000, opts.signal);

  const contentRes = await fetch(`${taskUrl}/content`, {
    headers: { Authorization: `Bearer ${auth.token}` },
    redirect: 'follow',
    signal: opts.signal ?? AbortSignal.timeout(120_000),
  });
  if (!contentRes.ok) {
    throw new Error(`OpenDesign video download HTTP ${contentRes.status}`);
  }
  const buf = Buffer.from(await contentRes.arrayBuffer());
  return { buffers: [buf], taskId: submitted.task_id };
}

export async function generateOpenDesignAudio(opts: {
  model: string;
  prompt: string;
  voice?: string;
  duration?: number;
  categories?: string[];
  idempotencyKey?: string;
  signal?: AbortSignal;
}): Promise<{ urls: string[]; taskId: string }> {
  const auth = await getOpenDesignBearer();
  if (!auth) throw new MissingProviderCredentialsError('OpenDesign account is not signed in');
  const modelId = stripProviderPrefix(opts.model);
  const headers = {
    Authorization: `Bearer ${auth.token}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': opts.idempotencyKey?.trim() || randomUUID(),
  };
  const cats = (opts.categories ?? []).join(' ').toLowerCase();
  const isSfx = cats.includes('sfx') || modelId.includes('sound-effects') || modelId === 'elevenlabs-sound-v3';
  const isMusic = cats.includes('music') || modelId.includes('music');

  const endpoint = isSfx
    ? '/api/v1/media/audio/sound-effects'
    : isMusic
      ? '/api/v1/media/audio/music'
      : '/api/v1/media/audio/speech';

  const text = opts.prompt.trim();
  let voice: string | undefined;
  if (!isSfx && !isMusic) {
    if (!text) throw new Error('OpenDesign speech parameters.text must not be empty.');
    const catalog = await listOpenDesignMediaModelsDetailed(false);
    let model = catalog.models.find(item => item.id === `opendesign:${modelId}`);
    if (!model && catalog.warning) {
      if (catalog.status && catalog.status < 500) throw new Error(catalog.warning.message);
      const schemaUrl = `${auth.apiUrl}/api/v1/media/models/${encodeURIComponent(modelId)}/schema`;
      const response = await fetch(schemaUrl, {
        headers: { Authorization: headers.Authorization },
        signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000),
      });
      const schema = response.ok ? await response.json().catch(() => null) : null;
      if (!schema?.properties?.voice) {
        throw new Error(`OpenDesign ${modelId}: voice schema unavailable (HTTP ${response.status}).`);
      }
      model = normalizeOpenDesignRow({ model: modelId, kind: 'audio_speech', input_schema: schema }) ?? undefined;
    }
    voice = resolveSpeechVoice(model, opts.voice);
    if (!model || (!voice && model.capabilities?.voiceRequired)) {
      throw new Error(`OpenDesign ${modelId}: no supported voice available. Refresh the model catalog.`);
    }
    const max = model.capabilities?.maxTextLength;
    if (max && Array.from(text).length > max) {
      throw new Error(`OpenDesign ${modelId}: parameters.text exceeds ${max} characters.`);
    }
  }
  const payload = isSfx
    ? { model: modelId, parameters: { text: opts.prompt } }
    : isMusic
      ? {
          model: modelId,
          parameters: {
            prompt: opts.prompt,
            ...(opts.duration ? { music_length_ms: Math.round(opts.duration * 1000) } : {}),
          },
        }
      : {
          model: modelId,
          ...(voice ? { voice } : {}),
          parameters: { text },
        };

  const submitRes = await fetch(`${auth.apiUrl}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: opts.signal ?? AbortSignal.timeout(90_000),
  });
  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    const detail = !isSfx && !isMusic && submitRes.status === 400 && !errText.includes('"issues"')
      ? `${modelId}: check voice and parameters.text. ${errText}` : errText;
    throw new OpenDesignMediaError('audio', submitRes.status, detail);
  }
  const submitted = (await submitRes.json()) as { task_id?: string };
  if (!submitted.task_id) throw new Error('OpenDesign did not return task_id');

  const task = await pollOpenDesignTask(
    `${auth.apiUrl}/api/v1/media/audio/tasks/${encodeURIComponent(submitted.task_id)}`,
    auth.token,
    180_000,
    opts.signal,
  );
  const urls = Array.isArray(task.assets)
    ? task.assets.map((a: any) => a?.url).filter((u: unknown): u is string => typeof u === 'string')
    : [];
  if (!urls.length) throw new Error('OpenDesign audio task succeeded without assets');
  return { urls, taskId: submitted.task_id };
}

export async function generateOpenDesignText(
  opts: Omit<CompatibleTextOptions, 'baseUrl' | 'apiKey' | 'redirect' | 'httpError'>,
) {
  const { linkBaseUrl, runtimeKey } = await requireLinkProfile();
  try {
    return await generateCompatibleText({
      ...opts,
      baseUrl: linkRoot(linkBaseUrl) + '/v1',
      apiKey: runtimeKey,
      model: stripProviderPrefix(opts.model),
      redirect: 'error',
      httpError: (status, body) => new LinkError(status, body),
    });
  } catch (error) {
    if (opts.signal?.aborted || error instanceof LinkError) throw error;
    throw new LinkError();
  }
}
