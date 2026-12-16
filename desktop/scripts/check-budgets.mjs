import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkBudgets } from './budgets.cjs';
import { readSidecarRss, waitForSidecar } from '../src/sidecar-ipc.ts';
import { findFreePort } from '../src/sidecar.ts';

const desktop = join(import.meta.dirname, '..');
const stage = join(desktop, '.stage');
const web = join(desktop, '../web/dist');
const html = await readFile(join(web, 'index.html'), 'utf8');
const assets = Array.from(html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g), m => m[1]);
const startup = JSON.parse(await readFile(join(stage, 'startup-files.json'), 'utf8'));
async function total(dir, files) {
  const sizes = await Promise.all(files.map(async name => (await stat(join(dir, name))).size));
  return sizes.reduce((a, b) => a + b, 0);
}
async function modules(dir) {
  return total(dir, (await readdir(dir)).filter(file => file.endsWith('.mjs')));
}
checkBudgets('desktop-bytes', {
  entryJs: await total(web, assets.filter(file => file.endsWith('.js'))),
  entryCss: await total(web, assets.filter(file => file.endsWith('.css'))),
  mainJs: await modules(join(desktop, 'dist')),
  serverEntry: await total(stage, ['server/index.mjs']),
  serverStartup: await total(stage, startup),
  serverChunks: await modules(join(stage, 'chunks')),
});

// PRs run the actual bundled CLI, without Electron downloads or signing.
const home = await mkdtemp(join(tmpdir(), 'opentv-startup-'));
const port = await findFreePort();
const start = performance.now();
const child = fork(join(stage, 'server/index.mjs'), [], {
  cwd: home, execArgv: [],
  env: {
    HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, PATH: '',
    TMPDIR: home, TMP: home, TEMP: home, PORT: String(port), CI: 'true',
    OPENTV_TELEMETRY: '0', OPENTV_DESKTOP_APP: '1', OPENTV_PROJECTS_DIR: join(home, 'projects'),
  },
});
const exit = once(child, 'exit');
try {
  await waitForSidecar(child, 'http://127.0.0.1:' + port, 10_000);
  const sidecarMs = Math.ceil(performance.now() - start);
  checkBudgets('desktop-sidecar', { sidecarMs, sidecarMiB: Math.ceil(await readSidecarRss(child) / 2 ** 20) });
} finally {
  if (child.connected) child.send('opentv:shutdown');
  const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
  const [code] = await exit;
  clearTimeout(kill);
  await rm(home, { recursive: true, force: true });
  if (code !== 0) throw new Error('Sidecar did not shut down cleanly');
}
