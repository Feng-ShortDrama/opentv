import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import baseline from '../../shared/yt-dlp.json' with { type: 'json' };

export async function stageResolver(platform, arch, desktop = path.resolve(import.meta.dirname, '..')) {
  if (!['win32', 'darwin', 'linux'].includes(platform) ||
      !(arch === 'x64' || (platform === 'darwin' && arch === 'arm64'))) {
    throw new Error('Unsupported video resolver target');
  }
  const asset = baseline[platform];
  const release = 'https://github.com/yt-dlp/yt-dlp/releases/download/' + baseline.version;
  const cache = path.join(desktop, '.media-src');
  const dir = path.join(desktop, '.stage', 'resolver');
  await mkdir(cache, { recursive: true });
  await mkdir(dir, { recursive: true });

  async function get(url, sha256) {
    const file = path.join(cache, sha256);
    const valid = data => createHash('sha256').update(data).digest('hex') === sha256;
    const cached = await readFile(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (cached && valid(cached)) return cached;
    const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error('Resolver download failed: HTTP ' + res.status);
    const data = Buffer.from(await res.arrayBuffer());
    if (!valid(data)) throw new Error('Resolver asset digest mismatch');
    await writeFile(file, data);
    return data;
  }

  const data = await get(release + '/' + asset.name, asset.sha256);
  const binary = path.join(dir, asset.name);
  await writeFile(binary, data);
  await chmod(binary, 0o755);
  // Vendor the unmodified GPL text so offline runners never depend on gnu.org.
  const license = await readFile(new URL('../licenses/yt-dlp-GPL-3.0.txt', import.meta.url));
  await writeFile(path.join(dir, 'COPYING.txt'), license);
  await writeFile(path.join(dir, 'NOTICE.txt'), [
    'yt-dlp ' + baseline.version + ' (' + asset.name + ')',
    'Standalone PyInstaller distribution, GPL-3.0-or-later. See COPYING.txt.',
    'Source and build scripts: https://github.com/yt-dlp/yt-dlp/tree/' + baseline.version,
    'Release source archive: ' + release + '/yt-dlp.tar.gz',
    'Third-party components and licenses: https://github.com/yt-dlp/yt-dlp/blob/' + baseline.version + '/README.md#dependencies',
    '',
  ].join('\n'));
}
