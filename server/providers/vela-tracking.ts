import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { API_ENDPOINTS } from '../../shared/api-environment.ts';
import { sharedVelaHome, velaUserHome } from './vela-paths.ts';
import type { VelaProfile } from './vela-profile.ts';

function profile(dir: string): VelaProfile | undefined {
  const file = path.join(dir, 'config.json');
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry) return;
  if (!entry.isFile()) throw new Error('Invalid profile file');
  return JSON.parse(readFileSync(file, 'utf8'))?.profiles?.prod;
}

function signedIn(value?: VelaProfile) {
  return value?.controlKey?.trim() && !value.pendingLogin;
}

function official(url: string | undefined, expected: string) {
  return !url?.trim() || url.trim().replace(/\/$/, '') === expected;
}

// Match resolveLegacyCredentials when a source install shares the OpenDesign login.
export function sourcePlatform(env: NodeJS.ProcessEnv) {
  try {
    const primary = profile(env.AMR_HOME || path.join(velaUserHome(env), '.amr'));
    const fallback = signedIn(primary) ? undefined : profile(sharedVelaHome(env));
    const active = signedIn(fallback) ? fallback : primary ?? fallback;
    return official(active?.apiUrl, API_ENDPOINTS.prod.api) && official(active?.linkUrl, API_ENDPOINTS.prod.link)
      && official(active?.linkBaseUrl, API_ENDPOINTS.prod.link) ? 'prod' : 'custom';
  } catch {
    // fail-open: an unreadable platform profile must not block startup or enable production tracking.
    return 'unreadable';
  }
}
