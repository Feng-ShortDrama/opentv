import { resourceDeliveryOrigin } from '@powerformer/prism-client/contract';
import { testEndpointDefine } from '../../shared/test-endpoints.ts';
import { generateLicenses } from './licenses.mjs';
import { updateChannel } from './update-channel.mjs';
import { createPublicKey } from 'node:crypto';
import roots from '../config/runtime-config-roots.json' with { type: 'json' };
import { build } from 'esbuild';
import { access, chmod, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { vela } from './check-vela.mjs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
await access('../web/dist/index.html');
for (const dir of ['dist', '.stage']) {
  await rm(dir, { recursive: true, force: true });
}

const apiEnv = process.env.OPENTV_API_ENV || 'prod';
if (!['prod', 'test'].includes(apiEnv)) throw new Error('Expected OPENTV_API_ENV=prod or test');
const candidate = apiEnv === 'test';
// A switchable test binary stays on test even after switching its account to prod.
const channel = candidate ? 'test' : 'stable';
const rootSpki = roots[channel];
if (rootSpki !== null) {
  const key = createPublicKey({ key: Buffer.from(rootSpki, 'base64'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ed25519' || key.export({ format: 'der', type: 'spki' }).toString('base64') !== rootSpki) {
    throw new Error('Expected Ed25519 SPKI for ' + channel);
  }
}
const environment = candidate
  ? { inject: ['src/candidate.ts'] }
  : { define: { __OPENTV_DESKTOP_ENV__: JSON.stringify({ environment: 'prod' }) } };
const endpoints = testEndpointDefine(process.env);
const common = { platform: 'node', target: 'node22', bundle: true };
for (const [name, format, ext] of [['main', 'esm', 'mjs'], ['preload', 'cjs', 'cjs']]) {
  await build({
    ...common,
    ...(name === 'main' ? environment : {}),
    define: {
      ...environment.define, ...endpoints,
      __OPENTV_UPDATE_CHANNEL__: JSON.stringify(updateChannel(process.env)), __OPENTV_TEST_BUILD__: JSON.stringify(candidate),
    },
    entryPoints: [`src/${name}.ts`],
    outfile: `dist/${name}.${ext}`,
    format,
    external: ['electron', 'electron-updater'],
  });
}

// Bundle the server, MCP and offline packaging probe with shared chunks
// outside the asar so Electron's Node runtime needs no install at first run.
const { metafile } = await build({
  ...common,
  metafile: true,
  // The SDK embeds its own dev and internal CDN origins. Replace only those
  // literals in the dependency, keeping the production public CDN untouched.
  plugins: [{
    name: 'prism-origins',
    setup(builder) {
      const { prism } = JSON.parse(endpoints.__OPENTV_TEST_ENDPOINTS__);
      const dev = resourceDeliveryOrigin('dev');
      const internal = resourceDeliveryOrigin('prod', 'internal');
      if ([dev, internal].includes(resourceDeliveryOrigin('prod'))) throw new Error('Unexpected Prism SDK origins');
      builder.onLoad({ filter: /[\\/]@powerformer[\\/]prism-client[\\/].*\.js$/ }, async ({ path }) => ({
        contents: (await readFile(path, 'utf8'))
          .replaceAll(dev, prism)
          .replaceAll(internal, 'https://internal.example.invalid'),
        loader: 'js',
      }));
    },
  }],
  entryPoints: ['../server/index.ts', '../mcp/index.ts', '../cli/index.ts', '../server/agents/pi-smoke.ts', '../server/mcp/cleanup-cli.ts'],
  outbase: '..',
  outdir: '.stage',
  outExtension: { '.js': '.mjs' },
  format: 'esm',
  splitting: true,
  // The UMD factory hides relative require calls from esbuild.
  alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
  // Use pi's embedded module loader and jiti/static, which bundles Babel
  // instead of requiring ../dist/babel.cjs relative to a generated chunk.
  ...environment,
  define: {
    ...environment.define, ...endpoints, PI_BUNDLED_NODE: 'true',
    __OPENTV_SIGNED_CONFIG__: JSON.stringify(rootSpki ? { channel, rootSpki } : null),
  },
  // Photon reads its WASM relative to its CommonJS __dirname.
  external: ['@silvia-odwyer/photon-node'],
  chunkNames: 'chunks/[name]-[hash]',
  // CommonJS dependencies can still require Node built-ins.
  banner: { js: "import { createRequire as createSidecarRequire } from 'node:module'; globalThis.require ??= createSidecarRequire(import.meta.url);" },
});

// Pi walks up from config.js's import.meta.url to find its version. Follow
// the emitted code even if esbuild moves it out of the shared chunks.
const config = Object.keys(metafile.inputs).find(input =>
  input.endsWith('/@earendil-works/pi-coding-agent/dist/config.js'));
const configDirs = new Set();
for (const [file, output] of Object.entries(metafile.outputs)) {
  if (config && output.inputs[config]?.bytesInOutput > 0) configDirs.add(dirname(file));
}
if (!configDirs.size) throw new Error('Cannot locate bundled pi-coding-agent/dist/config.js');
for (const dir of configDirs) {
  await copyFile(join(dirname(config), '../package.json'), join(dir, 'package.json'));
}

// Desktop does not support pi codemode, Bedrock or pi OAuth. QuickJS WASM
// is only needed by codemode. Headless sessions also skip pi-tui native addons.
const photon = 'node_modules/@silvia-odwyer/photon-node';
await mkdir(join('.stage', photon), { recursive: true });
for (const file of ['package.json', 'photon_rs.js', 'photon_rs_bg.wasm', 'LICENSE.md']) {
  await copyFile(join('..', photon, file), join('.stage', photon, file));
}

// Resolve the locked platform dependency, not the npm shim (which needs
// node on PATH). The account commands do not require the OpenCode payload.
const target = '.stage/connector/' + (process.platform === 'win32' ? 'vela.exe' : 'vela');
await mkdir('.stage/connector');
await copyFile(vela, target);
await chmod(target, 0o755);

await writeFile('.stage/THIRD_PARTY_LICENSES', generateLicenses(process.cwd()));
