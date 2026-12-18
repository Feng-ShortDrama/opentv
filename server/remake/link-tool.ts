// Optional private copy. Never run a shell/package manager or accept an asset URL from the caller.
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { findExecutable } from '../executables.ts';
import { runCommand } from '../child-processes.ts';
import { resolveOpenTvHome } from '../mcp/runtime-path.ts';

// Refresh both digests with the version from the official yt-dlp release manifest.
const version = '2026.12.12';
const mac = { name: 'yt-dlp_macos', size: 37929376, sha256: '1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619' };
const win = { name: 'yt-dlp.exe', size: 23676803, sha256: '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6' };

export function linkToolTarget(platform = process.platform, arch = process.arch, home = resolveOpenTvHome()) {
  const asset = platform === 'darwin' && (arch === 'arm64' || arch === 'x64') ? mac
    : platform === 'win32' && arch === 'x64' ? win : null;
  return asset && {
    ...asset, url: 'https://github.com/yt-dlp/yt-dlp/releases/download/' + version + '/' + asset.name,
    file: path.join(home, 'tools', 'yt-dlp', version, asset.name),
  };
}
type Target = NonNullable<ReturnType<typeof linkToolTarget>>;
function check(target: Target, data: Buffer) {
  if (data.length !== target.size || createHash('sha256').update(data).digest('hex') !== target.sha256) {
    throw new Error('Invalid video resolver checksum');
  }
}

export async function installedLinkTool(target = linkToolTarget()) {
  if (!target || !(await findExecutable([target.file]))) return;
  try {
    if ((await stat(target.file)).size !== target.size) return;
    check(target, await readFile(target.file));
    return target.file;
  } catch {
    // fail-open: A corrupt optional tool must never execute. Fall back to the system installation.
    return;
  }
}

async function install(target: Target, get: typeof fetch) {
  if (await installedLinkTool(target)) return;
  const dir = path.dirname(target.file);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = await mkdtemp(path.join(dir, '.install-'));
  try {
    const response = await get(target.url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok || !response.body) throw new Error('Download failed');
    const bytes = Buffer.alloc(target.size);
    let size = 0;
    for await (const part of response.body) {
      bytes.set(part, size);
      size += part.length;
    }
    check(target, bytes.subarray(0, size));
    const file = path.join(tmp, target.name);
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    await chmod(file, 0o700);
    const { stdout } = await runCommand(file, ['--ignore-config', '--no-plugin-dirs', '--version'], {
      timeout: 30_000, windowsHide: true, cwd: tmp,
    });
    if (stdout.trim() !== version) throw new Error('Unexpected video resolver version');
    await rename(file, target.file);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

const pending = new Map<string, Promise<void>>();
export function installLinkTool(target: Target, get = fetch) {
  const running = pending.get(target.file);
  if (running) return running;
  const task = install(target, get).finally(() => pending.delete(target.file));
  pending.set(target.file, task);
  return task;
}
