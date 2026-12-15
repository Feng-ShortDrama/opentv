import { build } from 'esbuild';
import { access, chmod, copyFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { findPiMetadata } from './pi-metadata.mjs';
import { vela } from './check-vela.mjs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
await access('../web/dist/index.html');
for (const dir of ['dist', '.stage']) {
  await rm(dir, { recursive: true, force: true });
}

const common = { platform: 'node', target: 'node22', bundle: true };
for (const [name, format, ext] of [['main', 'esm', 'mjs'], ['preload', 'cjs', 'cjs']]) {
  await build({
    ...common,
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
  entryPoints: ['../server/index.ts', '../mcp/index.ts', '../server/agents/pi-smoke.ts'],
  outbase: '..',
  outdir: '.stage',
  outExtension: { '.js': '.mjs' },
  format: 'esm',
  splitting: true,
  // The UMD factory hides relative require calls from esbuild.
  alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
  // Use pi's embedded module loader and jiti/static, which bundles Babel
  // instead of requiring ../dist/babel.cjs relative to a generated chunk.
  define: { PI_BUNDLED_NODE: 'true' },
  // Photon reads its WASM relative to its CommonJS __dirname.
  external: ['@silvia-odwyer/photon-node'],
  chunkNames: 'chunks/[name]-[hash]',
  // CommonJS dependencies can still require Node built-ins.
  banner: { js: `import { createRequire as createSidecarRequire } from 'node:module';
if (globalThis.require == null) {
  Object.defineProperty(globalThis, 'require', {
    value: createSidecarRequire(import.meta.url), enumerable: false, writable: true, configurable: true,
  });
}` },
});

const { source, directories } = findPiMetadata(metafile);
for (const dir of directories) {
  await copyFile(source, join(dir, 'package.json'));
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
