import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { BUILD_VERSION } from '../shared/app-version.ts';
import type { LocalAgentInfo, WorkflowJob } from '../shared/types.ts';
import { BUILTIN_LOCAL_AGENTS } from './agents/discovery.ts';
import type { MediaToolStatus } from './media/ffmpeg.ts';
import type { ProviderService } from './providers/store.ts';

// Even the suffix of a home-relative path can contain private directory names.
function homeMarker(file: unknown) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return undefined;
  try {
    const home = os.homedir();
    if (!home || !path.isAbsolute(home)) return undefined;
    const relative = path.relative(home, file);
    return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) ? '~' : undefined;
  } catch {
    return undefined;
  }
}

// An archive may be shared publicly. Only emit known values, never free text
// from config files, CLI output, job messages or upstream errors.
function allowed(value: unknown, choices: string[]) {
  return choices.find(choice => choice === value);
}

// The desktop sidecar receives app.getVersion() from Electron. Keep the
// standalone web version independent of desktop environment overrides.
export function healthVersion(env: NodeJS.ProcessEnv = process.env): string {
  const version = env.OPENTV_APP_VERSION?.trim();
  if (env.OPENTV_DESKTOP_APP === '1' && version) return version;
  return BUILD_VERSION;
}

export async function createDiagnosticsZip(
  providers: ProviderService,
  media: MediaToolStatus,
  agents: LocalAgentInfo[],
  jobs: WorkflowJob[],
) {
  const [settings, providerList, account] = await Promise.all([
    providers.getUserSettings(),
    providers.listProviderDiagnostics(),
    providers.getAccountStatus(false),
  ]);
  const zip = new JSZip();
  function add(name: string, data: unknown) {
    zip.file(name, JSON.stringify(data, null, 2));
  }
  const version = healthVersion();
  add('health.json', {
    ok: true,
    // Exclude free-form build labels from shareable diagnostics.
    version: /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version) ? version : 'unknown',
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    ffmpegAvailable: media?.ffmpegAvailable === true,
    ffprobeAvailable: media?.ffprobeAvailable === true,
    ffmpegPath: homeMarker(media?.ffmpegPath),
    ffprobePath: homeMarker(media?.ffprobePath),
  });
  add('settings.json', {
    followUpBehavior: allowed(settings.followUpBehavior, ['steer', 'queue']),
    autoGenerateMultimodal: settings.autoGenerateMultimodal === true,
    telemetryEnabled: settings.telemetryEnabled === true,
    defaultAspectRatio: allowed(settings.defaultAspectRatio, ['auto', '9:16', '16:9', '1:1', '4:3', '3:4']),
    defaultResolution: allowed(settings.defaultResolution, ['720p', '1080p']),
  });
  add('providers-redacted.json', providerList);
  add('agents.json', (Array.isArray(agents) ? agents : []).filter(Boolean).map(agent => ({
    id: agent.isCustom ? 'custom' : BUILTIN_LOCAL_AGENTS.find(def => def.id === agent.id)?.id,
    installed: agent.installed === true,
    auth: allowed(agent.auth, ['ready', 'missing', 'unknown']),
    supportsMcp: agent.supportsMcp === true,
    bin: homeMarker(agent.bin),
  })));
  add('account-redacted.json', {
    signedIn: account?.signedIn === true,
    mode: allowed(account?.mode, ['opendesign', 'byok', 'hybrid']),
    connectorInstalled: account?.connectorInstalled === true,
  });
  add('jobs.json', (Array.isArray(jobs) ? jobs.slice(0, 50) : []).filter(Boolean).map(job => ({
    kind: allowed(job.kind, [
      'node', 'workflow', 'stitch', 'director', 'extract-entities', 'export', 'template-canvas',
      'asset-copy', 'asset-upload', 'sculta-build', 'sculta-render', 'agent-compact', 'agent-message',
    ]),
    status: allowed(job.status, ['queued', 'running', 'waiting', 'completed', 'error', 'cancelled']),
  })));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
