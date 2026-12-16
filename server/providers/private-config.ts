import { chmod, lstat, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWrite, readBytes, restrictWindows } from '../agent-models/engine/io.ts';

const windows = process.platform === 'win32';

// Check every managed component before recursive mkdir can follow a link.
async function checkParents(dir: string) {
  const parent = path.dirname(dir);
  if (parent !== dir && parent.split(path.sep).includes('.opentv')) await checkParents(parent);
  return checkDirectory(dir);
}

async function checkDirectory(dir: string) {
  const entry = await lstat(dir).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (entry && !entry.isDirectory()) throw new Error('Expected a private directory, not a symbolic link.');
  return entry;
}

export async function preparePrivateDirectory(dir: string) {
  await checkParents(dir);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await checkDirectory(dir);
  if (windows) await restrictWindows(dir, undefined, true);
  else await chmod(dir, 0o700);
}

export async function readConfigBytes(file: string) {
  await checkParents(path.dirname(file));
  return readBytes(file);
}

export async function prepareConfigDirectory(file: string, managed = managedConfigPath(file)) {
  const dir = path.dirname(file);
  // OPENTV_CONFIG_PATH can point into an existing project or even the user's home.
  // Never change permissions on those caller-owned directories.
  if (managed || !(await checkParents(dir))) await preparePrivateDirectory(dir);
}

export async function writePrivateConfig(file: string, data: string, managed = true, assertLocked?: () => void) {
  await prepareConfigDirectory(file, managed);
  await readConfigBytes(file);
  await atomicWrite(file, data, assertLocked && (async () => assertLocked()), 'required');
}

export function managedConfigPath(file: string) {
  const relative = path.relative(path.join(os.homedir(), '.opentv'), file);
  return !path.isAbsolute(relative) && !relative.startsWith('..' + path.sep) && relative !== '..';
}
