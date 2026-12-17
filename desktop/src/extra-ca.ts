import { constants } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// Electron 43 removes NODE_EXTRA_CA_CERTS together with NODE_OPTIONS before
// main JS runs. Recover just this one launch setting, never argv or another
// process's environment. Do not restore it to the browser/renderer environment.
async function initialExtraCa(): Promise<string | undefined> {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (process.platform === 'darwin' && resources) {
    return createRequire(import.meta.url)(path.join(resources, 'app-server', 'launch-ca.node'));
  }
  if (process.platform === 'linux') {
    const initial = await readFile('/proc/self/environ');
    const prefix = Buffer.from('NODE_EXTRA_CA_CERTS=');
    for (let start = 0; start < initial.length;) {
      const end = initial.indexOf(0, start);
      if (end < 0) break;
      if (initial.subarray(start, start + prefix.length).equals(prefix)) {
        return initial.toString('utf8', start + prefix.length, end);
      }
      start = end + 1;
    }
  }
}

export async function readableExtraCa(env: NodeJS.ProcessEnv): Promise<string | undefined> {
  try {
    // Windows has no separate launch environment after Electron deletes the
    // variable. Accept an explicit desktop-only alias there and on other OSes.
    const value = env.NODE_EXTRA_CA_CERTS ?? env.OPENTV_EXTRA_CA_CERTS ??
      (env === process.env && process.versions.electron ? await initialExtraCa() : undefined);
    if (!value) return;
    // The sidecar changes cwd to app-server. Preserve absolute paths verbatim.
    const file = path.isAbsolute(value) ? value : path.resolve(value);
    if (!(await stat(file)).isFile()) return;
    await access(file, constants.R_OK);
    return file;
  } catch {
    // A missing, inaccessible or stale PEM must not prevent offline startup.
    return;
  }
}
