import { app, dialog, type BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { get, type IncomingMessage } from 'node:http';
import { pipeline } from 'node:stream/promises';

export async function saveMedia(win: BrowserWindow, source: unknown, title: unknown, trusted: () => boolean) {
  if (!trusted() || typeof source !== 'string' || typeof title !== 'string') return false;
  const origin = new URL(win.webContents.mainFrame.url).origin;
  const url = new URL(source, origin);
  // Only the local file endpoint can resolve project paths. Never proxy arbitrary URLs.
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.origin !== origin || url.username || url.password ||
      !/^\/api\/projects\/[^/]+\/assets\/file$/.test(url.pathname)) return false;
  const ext = path.extname(url.searchParams.get('path') ?? '').toLowerCase();
  if (!/^\.(png|jpe?g|gif|webp|bmp|avif|svg|mp4|mov|webm|m4v|mkv|avi)$/.test(ext)) return false;
  const stem = title.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 72);
  const name = (stem.toLowerCase().endsWith(ext) ? stem.slice(0, -ext.length) : stem) || 'OpenTV';
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('downloads'), name + ext),
  });
  if (canceled) return null;
  if (!filePath || !trusted()) return false;

  // Stream large cuts beside the destination so a failed transfer preserves an existing file.
  const temp = path.join(path.dirname(filePath), '.' + randomUUID() + '.part');
  try {
    // A direct loopback request bypasses environment proxies and never follows redirects.
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const request = get(url, { agent: false }, resolve);
      request.setTimeout(30_000, () => request.destroy(new Error('Media transfer timed out')));
      request.on('error', reject);
    });
    if (response.statusCode !== 200 || !/^(image|video)\//.test(response.headers['content-type'] ?? '')) {
      response.destroy();
      return false;
    }
    const stream = createWriteStream(temp, { flags: 'wx', mode: 0o600 });
    await pipeline(response, stream);
    if (!stream.bytesWritten || !trusted()) return false;
    await rename(temp, filePath);
    return path.basename(filePath);
  } finally {
    await rm(temp, { force: true });
  }
}
