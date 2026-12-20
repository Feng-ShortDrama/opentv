import { readFile } from 'node:fs/promises';

const lock = JSON.parse(await readFile(new URL('../../package-lock.json', import.meta.url), 'utf8'));
export const connectorVersion = lock.packages?.['node_modules/@powerformer/vela-cli']?.version;
if (!connectorVersion) throw new Error('Missing @powerformer/vela-cli in package-lock.json');
const runtime = await import('node:process');
export const disposableUser = runtime.env.OPENTV_DISPOSABLE_USER;
export const updateChannel = runtime.env.OPENTV_UPDATE_CHANNEL;
export const executablePath = runtime.env.OPENTV_E2E_EXE;
