import { WebContentsView, type Session } from 'electron';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_OPENTV_PORT } from '../../shared/ports.ts';

// Electron has no API to list localStorage origins. On the first upgrade only,
// look for loopback port hints in Chromium's Local Storage keys. Never open
// the live LevelDB as a database or copy user data from its (possibly stale) files.
// Chromium itself will read the current entries for each candidate below.
async function legacyPorts(profile: string, preferred: number) {
  const dir = path.join(profile, 'Local Storage', 'leveldb');
  const files = await readdir(dir).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  // LocalStorage metadata is keyed by META:<origin>. Its first protobuf
  // field is the last write time (varint microseconds), so an older origin
  // must not win a conflict merely because it sorts first in the same file.
  const modified = new Map<string, number>();
  for (const file of files.filter(f => /^\d+\.(log|ldb)$/.test(f))) {
    let tail = '';
    try {
      for await (const chunk of createReadStream(path.join(dir, file), { encoding: 'latin1' })) {
        const data = tail + chunk;
        const hints = /(?:META:|_)http:\/\/127\.0\.0\.1:([1-9]\d{0,4})(?:\x00|[\x0a-\x14]\x08([\x80-\xff]{7}[\x01-\x7f]))/g;
        for (const [, port, time] of data.matchAll(hints)) {
          if (Number(port) > 65535) continue;
          let stamp = 0;
          if (time) for (let i = time.length - 1; i >= 0; i--) stamp = stamp * 128 + (time.charCodeAt(i) & 127);
          modified.set(port, Math.max(stamp, modified.get(port) ?? 0));
        }
        tail = data.slice(-48);
      }
    } catch (error) {
      // A compaction can retire a file during the scan.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  // Bound the number of speculative renderer navigations. Ports missed by
  // the scan can still contribute their keys the next time they are used.
  const ports = new Set([...modified].sort((a, b) => b[1] - a[1]).slice(0, 32).map(([port]) => port));
  if (preferred > 0 && preferred <= 65535) ports.add(String(preferred));
  ports.add(String(DEFAULT_OPENTV_PORT));
  return ports;
}

// Chromium keys localStorage by port. The profile remembers only the last
// port, never the draft text. A sandboxed, preload-free data document can
// access that origin's storage without contacting whoever now owns its port.
export async function migrateRendererStorage(session: Session, url: string, warmProfile: boolean, preferred: number) {
  const profile = session.storagePath;
  if (!profile) return;
  const target = new URL(url);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port) return;
  const marker = path.join(profile, 'renderer-port');
  const record = await readFile(marker, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  // v2:<active>[:<pending cleanup>...] records only ports. Finish an
  // interrupted retirement before exposing the workspace, even on a same-port
  // restart. Otherwise a later deletion could be undone by that stale copy.
  const v2 = record.startsWith('v2:');
  const [old, ...pending] = v2 ? record.slice(3).split(':') : [record];
  const valid = (port: string) => /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535;
  const known = valid(old);
  const save = async (value: string) => {
    await writeFile(marker + '.tmp', value, { mode: 0o600 });
    await rename(marker + '.tmp', marker);
  };
  const retire = async (active: string, ports: string[]) => {
    for (const port of ports) {
      await session.clearStorageData({ origin: 'http://127.0.0.1:' + port, storages: ['localstorage'] });
    }
    await save('v2:' + active);
  };
  if (known && pending.length && pending.every(port => valid(port) && port !== old)) await retire(old, pending);
  if (old === target.port) return;
  // Avoid another renderer on the cold path, including a first-ever custom port.
  if (!record && !warmProfile && !existsSync(path.join(profile, 'Local Storage'))) return save('v2:' + target.port);

  const ports = known ? new Set([old]) : await legacyPorts(profile, preferred);
  ports.delete(target.port);
  const view = new WebContentsView({ webPreferences: { session, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
  const page = view.webContents;
  async function blank(base: string) {
    await page.loadURL('data:text/html,<html></html>', { baseURLForDataURL: base + '/' });
    if (await page.executeJavaScript('origin') !== base) throw new Error('Unexpected storage origin');
  }
  try {
    const values = new Map<string, string>();
    const sources = [];
    for (const port of ports) {
      const origin = 'http://127.0.0.1:' + port;
      await blank(origin);
      const entries: [string, string][] = await page.executeJavaScript('Object.entries(localStorage)');
      if (!entries.length) continue;
      for (const [key, value] of entries) {
        if (!values.has(key)) values.set(key, value);
      }
      sources.push(port);
    }
    // On first upgrade, keep existing target preferences and fill gaps only.
    // After that, the last active port always wins conflicts. In v2, migrated
    // ports are empty, so target-only keys must be previously unseen data.
    // Numeric v1 markers are authoritative even for deleted keys.
    // Write before pruning, so failed writes never clear the target or commit
    // a new marker. The intact source can be retried.
    await blank(target.origin);
    await page.executeJavaScript(`{
      const values = new Map(${JSON.stringify([...values])});
      for (const [key, value] of values) {
        if (${known} || localStorage.getItem(key) === null) localStorage.setItem(key, value);
      }
      if (${known && !v2}) for (const key of Object.keys(localStorage)) {
        if (!values.has(key)) localStorage.removeItem(key);
      }
    }`);
    session.flushStorageData();
    if (sources.length) await save(['v2', target.port, ...sources].join(':'));
    await retire(target.port, sources);
  } finally {
    // Keep the owner alive while the offscreen page is loading.
    view.webContents.close();
  }
}
