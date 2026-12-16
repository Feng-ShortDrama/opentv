import { API_ENV, desktopEnvironment } from '../../shared/api-environment.ts';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { renameWithRetry } from '../rename-with-retry.ts';

export { DEFAULT_OPENTV_PORT } from '../../shared/ports.ts';

export function desktopProfileId(configPath: string) {
  const inputs = [API_ENV, path.resolve(configPath), desktopEnvironment?.candidate?.velaHome ?? null];
  return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
}

export interface OpenTvRuntimeState {
  desktop?: { profile: string; instance: string };
  pid: number;
  port: number;
  host: string;
  origin: string;
  mcpUrl: string;
  projectsDir: string;
  version: string;
  startedAt: string;
  managedBy: 'server' | 'desktop-sidecar';
  desktopAppPath?: string;
}

export function resolveOpenTvHome(env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.OPENTV_HOME?.trim();
  return path.resolve(custom || path.join(os.homedir(), '.opentv'));
}

export function resolveRuntimeStatePath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.OPENTV_RUNTIME_PATH?.trim();
  if (override) return path.resolve(override);
  return path.join(resolveOpenTvHome(env), 'runtime.json');
}

export async function readRuntimeState(
  runtimePath = resolveRuntimeStatePath(),
): Promise<OpenTvRuntimeState | null> {
  if (!existsSync(runtimePath)) return null;
  try {
    const raw = await readFile(runtimePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<OpenTvRuntimeState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.port !== 'number' ||
      typeof parsed.origin !== 'string' ||
      typeof parsed.mcpUrl !== 'string'
    ) {
      return null;
    }
    return parsed as OpenTvRuntimeState;
  } catch {
    return null;
  }
}

export async function writeRuntimeState(
  state: OpenTvRuntimeState,
  runtimePath = resolveRuntimeStatePath(),
): Promise<void> {
  await mkdir(path.dirname(runtimePath), { recursive: true });
  const tmpPath = `${runtimePath}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(tmpPath, JSON.stringify(state, null, 2) + '\n', 'utf8');
    await renameWithRetry(tmpPath, runtimePath);
  } finally {
    await rm(tmpPath, { force: true }).catch(() => undefined);
  }
}

export async function clearRuntimeStateIfOwned(
  pid = process.pid,
  runtimePath = resolveRuntimeStatePath(),
): Promise<boolean> {
  const current = await readRuntimeState(runtimePath);
  if (!current || current.pid !== pid) return false;
  await rm(runtimePath, { force: true }).catch(() => undefined);
  return true;
}
