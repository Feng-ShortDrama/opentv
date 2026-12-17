import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';

export async function digest(path, algorithm, encoding) {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest(encoding);
}

export function versionParts(version) {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  return version.split('.').map(Number);
}

const host = 'releases.open-design.ai';
const prefix = '/opentv/desktop/stable/';

// Scope trust to this launch and this ephemeral key. Never edit the OS trust
// store, the installed bundle or the updater's production URL policy.
async function certificate() {
  const dir = await mkdtemp(join(tmpdir(), 'desktop-tls-'));
  try {
    const path = join(dir, 'key.pem');
    const cert = execFileSync('openssl', ['req', '-x509', '-nodes', '-newkey', 'rsa:2048',
      '-days', '1', '-subj', '/CN=' + host, '-keyout', path], { stdio: ['ignore', 'pipe', 'pipe'] });
    const spki = new X509Certificate(cert).publicKey.export({ format: 'der', type: 'spki' });
    return { cert, key: await readFile(path), pin: createHash('sha256').update(spki).digest('base64') };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function serveUpdate(directory, previous, {
  platform = process.platform, arch = process.arch, oldDirectory, work, packaged = false,
} = {}) {
  const windows = platform === 'win32';
  const manifest = windows ? 'latest.yml' : 'latest-mac.yml';
  const { version, files } = parse(await readFile(join(directory, manifest), 'utf8'));
  const old = versionParts(previous);
  const delta = versionParts(version).map((v, i) => v - old[i]);
  assert.ok(delta.find(Boolean) > 0, 'Candidate must be newer than the installed release');
  const suffix = windows ? 'win-x64-setup.exe' : 'mac-' + arch + '.zip';
  const name = v => 'OpenDesign-TV-' + v + '-' + suffix;
  const url = version + '/' + name(version);
  const file = files.find(f => f.url === name(version) || f.url === url);
  assert.ok(file, 'Missing update file in ' + manifest);
  const payload = join(directory, name(version));
  const { size } = await stat(payload);
  assert.equal(size, file.size);
  const sha512 = await digest(payload, 'sha512', 'base64');
  assert.equal(sha512, file.sha512);
  const routes = new Map([['/' + url, payload], ['/' + url + '.blockmap', payload + '.blockmap']]);
  assert.ok((await stat(payload + '.blockmap')).size);
  const previousMap = '/' + previous + '/' + name(previous) + '.blockmap';
  if (oldDirectory) {
    const old = join(oldDirectory, name(previous));
    let oldMap = old + '.blockmap';
    // The 0.1.2 public release shipped only the installer. NSIS caches
    // its bytes on install, so derive its map in the disposable workspace.
    if (windows && work && !existsSync(oldMap)) {
      const { buildBlockMap } = await import('app-builder-lib/out/targets/blockmap/blockmap.js');
      oldMap = join(work, 'baseline.blockmap');
      await buildBlockMap(old, 'gzip', oldMap);
    }
    if (existsSync(oldMap)) routes.set(previousMap, oldMap);
  }
  const body = JSON.stringify({ version, files: [{ url, size, sha512 }], path: url, sha512 });
  const stats = { manifests: 0, ranges: 0, full: 0, maps: 0 };
  const tls = packaged && await certificate();
  const server = tls ? createSecureServer({ key: tls.key, cert: tls.cert }) : createServer();
  let offline = packaged;
  let offlineChecks = 0;
  let rangeBytes = 0;
  server.on('request', async (req, res) => {
    try {
      let path = req.url.split('?')[0];
      if (req.method !== 'GET') return res.writeHead(405).end();
      if (tls) {
        const authority = req.headers.host?.toLowerCase();
        if ((authority !== host && authority !== host + ':443') || !path.startsWith(prefix)) return res.writeHead(404).end();
        path = path.slice(prefix.length - 1);
      }
      if (offline) {
        if (path === '/' + manifest) offlineChecks++;
        return res.writeHead(503, { 'Cache-Control': 'no-store' }).end();
      }
      if (path === '/' + manifest) {
        stats.manifests++;
        return res.writeHead(200, { 'Cache-Control': 'no-store' }).end(body);
      }
      const target = routes.get(path);
      if (!target) return res.writeHead(404).end();
      const length = (await stat(target)).size;
      const range = req.headers.range;
      let start = 0, end = length - 1;
      if (range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(range);
        if (!match || +match[1] >= length || (match[2] && +match[2] < +match[1])) return res.writeHead(416).end();
        start = +match[1];
        if (match[2]) end = Math.min(end, +match[2]);
        res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + length);
      }
      if (target !== payload) stats.maps++;
      else if (range) {
        stats.ranges++;
        rangeBytes += end - start + 1;
      } else stats.full++;
      res.writeHead(range ? 206 : 200, { 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
      createReadStream(target, { start, end }).on('error', () => res.destroy()).pipe(res);
    } catch { res.destroy(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = '127.0.0.1:' + server.address().port;
  return {
    version, name: name(version), sha512, stats, url: (tls ? 'https://' : 'http://') + address + '/',
    size,
    get rangeBytes() { return rangeBytes; },
    requireRanges: windows && routes.has(previousMap),
    get offlineChecks() { return offlineChecks; },
    ...(tls && { cert: tls.cert, args: [
      '--host-resolver-rules=MAP ' + host + ' ' + address + ', MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--ignore-certificate-errors-spki-list=' + tls.pin,
    ] }),
    setOffline(value) { offline = value; },
    close() { server.close(); server.closeAllConnections(); },
  };
}
