import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, type Manifest } from './manifest.ts';

const testInstallScriptPath = fileURLToPath(new URL('./install-test-mac.sh', import.meta.url));

export interface Store {
  get(key: string, path: string): string | undefined;
  put(key: string, path: string, etag?: string): void;
  check(url: string, size: number): Promise<void>;
}

export function r2Store(bucket: string, endpoint: string): Store {
  function aws(operation: string, key: string, ...args: string[]) {
    const result = spawnSync('aws', [
      's3api', operation, '--bucket', bucket, '--key', key, '--endpoint-url', endpoint,
      '--region', 'auto', '--output', 'json', ...args,
    ], { encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status === 0) return JSON.parse(result.stdout);
    if (operation === 'get-object' && /\(NoSuchKey\)/.test(result.stderr)) return;
    throw new Error(`R2 ${operation} failed for ${key} (${result.stderr.match(/\(\w+\)/)?.[0] ?? result.status})`);
  }
  return {
    get(key, path) {
      const result = aws('get-object', key, path);
      if (result && !result.ETag) throw new Error(`Missing ETag for ${key}`);
      return result?.ETag;
    },
    put(key, path, etag) {
      const headers = key.endsWith('/latest.json')
        ? ['--content-type', 'application/json', '--cache-control', 'no-cache']
        : key.endsWith('/install.sh')
          ? ['--content-type', 'text/x-shellscript; charset=utf-8', '--cache-control', 'no-cache']
          : ['--content-type', 'application/octet-stream', '--content-disposition', 'attachment'];
      aws('put-object', key, '--body', path, ...headers, ...(etag ? ['--if-match', etag] : ['--if-none-match', '*']));
    },
    async check(url, size) {
      const response = await fetch(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(30_000) });
      if (!response.ok || Number(response.headers.get('content-length')) !== size) {
        throw new Error(`Public size check failed for ${url} (HTTP ${response.status})`);
      }
    },
  };
}

export function latestKey(manifest: Manifest) {
  return `opentv/desktop/${manifest.channel}/latest.json`;
}

export function installScriptKey(manifest: Manifest) {
  return `opentv/desktop/${manifest.channel}/install.sh`;
}

export async function publish(manifest: Manifest, dir: string, store: Store) {
  const previous = join(dir, 'previous');
  for (const file of manifest.files) {
    const key = new URL(file.url).pathname.slice(1);
    // Multipart ETags are not file hashes. Compare the existing bytes on retries.
    if (store.get(key, previous)) {
      if (await sha256(previous) !== file.sha256) throw new Error(`Refusing to overwrite ${key}`);
    } else {
      store.put(key, join(dir, 'files', file.name));
    }
    await store.check(file.url, file.size);
  }
  const key = latestKey(manifest);
  const etag = store.get(key, previous);
  if (etag) {
    const current = JSON.parse(readFileSync(previous, 'utf8'));
    const published = Date.parse(current.publishedAt);
    if (!Number.isFinite(published)) throw new Error('Invalid existing latest.json');
    if (published > Date.parse(manifest.publishedAt)) return 'Kept newer latest.json';
  }
  if (manifest.channel === 'test') {
    const scriptKey = installScriptKey(manifest);
    const scriptEtag = store.get(scriptKey, previous);
    store.put(scriptKey, testInstallScriptPath, scriptEtag);
  }
  store.put(key, join(dir, 'latest.json'), etag);
  return `Updated ${key}`;
}
