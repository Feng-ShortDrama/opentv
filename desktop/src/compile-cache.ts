import { createHash } from 'node:crypto';
import { cachedDataVersionTag } from 'node:v8';
import { existsSync, readFileSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';

export function cacheDirectory(profile: string, version: string, appImage = process.env.APPIMAGE, execPath = process.execPath) {
  // FUSE mounts and Gatekeeper translocation can assign a different path on every launch.
  if (appImage || execPath.includes('/AppTranslocation/') || !/^\d+\.\d+\.\d+[\w.+-]*$/.test(version)) return;
  return path.join(profile, 'compile-cache', version);
}

export async function pruneOldCaches(directory: string) {
  const root = path.dirname(directory);
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name !== path.basename(directory) && /^\d+\.\d+\.\d+[\w.+-]*$/.test(entry.name)) {
      await rm(path.join(root, entry.name), { recursive: true, force: true });
    }
  }
}

// Node keys entries by absolute module URL and runtime. A relocated install
// must never treat a different installation's files as a warm cache.
export function cachePlan(profile: string, version: string, dist: string) {
  const directory = cacheDirectory(profile, version);
  if (!directory) return;
  let build: string;
  try { build = readFileSync(path.join(dist, 'cache-id'), 'utf8'); }
  catch { /* fail-open: missing build metadata disables the optional cache. */ return undefined; }
  const key = createHash('sha256').update(JSON.stringify([build, dist, process.versions.node, cachedDataVersionTag()]))
    .digest('hex').slice(0, 20);
  const target = path.join(directory, key);
  return { directory, target, ready: existsSync(target) };
}

export function cacheController(profile: string, version: string, dist: string, root: string, env: NodeJS.ProcessEnv,
  record: (stage: 'compile_cache', started: number) => void) {
  const plan = cachePlan(profile, version, dist);
  let stop: (() => void) | undefined;
  let stopped = false;
  return {
    sidecar: plan?.ready && !env.OPENTV_NODE_BINARY?.trim() ? plan.target : undefined,
    warm() {
      if (!plan || plan.ready || stopped || stop || env.NODE_DISABLE_COMPILE_CACHE === '1') return;
      void import('./cache-process.ts').then(({ startWriter }) => {
        if (stopped || stop) return;
        const started = performance.now();
        stop = startWriter(dist, root, plan.target, env, () => record('compile_cache', started));
      }).catch(() => { /* fail-open: a cache miss only costs compilation on the next launch. */ });
    },
    stop() { stopped = true; stop?.(); },
    prune() {
      if (plan) void pruneOldCaches(plan.directory).catch(() => { /* fail-open: retry cleanup at the next launch */ });
    },
  };
}
