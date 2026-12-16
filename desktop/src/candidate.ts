import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ApiEnvironment } from '../../shared/api-environment.ts';

const root = path.join(os.homedir(), '.opentv', 'desktop-candidate');
const preference = path.join(root, 'environment');

function readSelection() {
  try {
    const match = /^(prod|test) ([a-f0-9-]{36})$/.exec(readFileSync(preference, 'utf8'));
    if (match) return { environment: match[1] as ApiEnvironment, session: match[2] };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return { environment: 'test' as const, session: 'initial' };
}

// Injected into candidate main, sidecar and stdio MCP only. A process never
// changes environment underneath an in-flight request or Vela subprocess.
const { environment, session } = readSelection();
const home = path.join(root, environment);
export const __OPENTV_DESKTOP_ENV__ = {
  environment,
  candidate: { home, velaHome: path.join(home, 'vela', session), saveSelection },
};

function saveSelection(next: ApiEnvironment) {
  if (next !== 'prod' && next !== 'test') throw new Error('Unknown API environment');
  // Never re-open old credentials, even if a late login finishes during shutdown.
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const tmp = preference + '.' + randomUUID();
  writeFileSync(tmp, next + ' ' + randomUUID(), { mode: 0o600 });
  // Remove only the outgoing candidate's private Vela file. Shared CLI and
  // release credentials live outside this directory.
  rmSync(path.join(__OPENTV_DESKTOP_ENV__.candidate.velaHome, 'config.json'), { force: true });
  renameSync(tmp, preference);
}
