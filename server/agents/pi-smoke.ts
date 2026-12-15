// Standalone packaging probe. Never prompt a provider or discover user extensions.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { InMemoryCredentialStore, InMemoryModelsStore } from '@earendil-works/pi-ai';
import {
  createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager, VERSION,
} from '@earendil-works/pi-coding-agent';

// Fail if a missing asset would silently fall back to checkout node_modules.
const resolveAsset = (specifier: string) => {
  const file = createRequire(import.meta.url).resolve(specifier);
  assert.ok(file.startsWith(fileURLToPath(new URL('../../node_modules/', import.meta.url))), specifier);
  return file;
};
assert.equal(VERSION, '1.10.0');
resolveAsset('@silvia-odwyer/photon-node');
const photon = await import('@silvia-odwyer/photon-node');
assert.equal(typeof photon.PhotonImage, 'function');
await WebAssembly.compile(await readFile(resolveAsset('quickjs-wasi/quickjs.wasm')));

const cwd = process.cwd();
const modelRuntime = await ModelRuntime.create({
  credentials: new InMemoryCredentialStore(),
  modelsStore: new InMemoryModelsStore(),
  modelsPath: null,
  allowModelNetwork: false,
  refreshOnCreate: false,
});
const settingsManager = SettingsManager.inMemory();
const { session } = await createAgentSession({
  cwd,
  agentDir: cwd,
  modelRuntime,
  model: modelRuntime.getModels()[0],
  noTools: 'builtin',
  sessionManager: SessionManager.inMemory(cwd),
  settingsManager,
  resourceLoader: new DefaultResourceLoader({
    cwd, agentDir: cwd, settingsManager,
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
  }),
});
try {
  assert.deepEqual(session.getActiveToolNames(), []);
  assert.ok(session.model);
} finally {
  session.dispose();
}
console.log('Pi offline session OK');
