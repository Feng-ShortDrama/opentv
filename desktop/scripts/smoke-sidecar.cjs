const { execFileSync } = require('node:child_process');
const { cpSync, existsSync, mkdtempSync, realpathSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { basename, isAbsolute, join, relative, resolve, sep } = require('node:path');
const { pathToFileURL } = require('node:url');

const checkServer = `
  const { startServer } = await import(process.argv[1]);
  const server = await startServer({ host: '127.0.0.1', port: 0, writeRuntimeState: false });
  try {
    const response = await fetch(server.url + '/api/health', { signal: AbortSignal.timeout(5000) });
    if (!response.ok || (await response.json()).ok !== true) throw new Error('Sidecar health check failed');
  } finally {
    await server.close();
  }
`;

function smoke(executable, resources) {
  const home = mkdtempSync(join(tmpdir(), 'opentv sidecar-'));
  try {
    // Keep module resolution away from the checkout's node_modules, even with a custom TMPDIR.
    const location = relative(realpathSync.native(join(__dirname, '../..')), realpathSync.native(home));
    if (!isAbsolute(location) && location.split(sep)[0] !== '..') {
      throw new Error('Packaged smoke tests need a temporary directory outside the checkout');
    }
    const sidecar = join(home, 'app-server');
    cpSync(join(resources, 'app-server'), sidecar, { recursive: true });
    for (const [entry, script] of [['server/index.mjs', checkServer], ['mcp/index.mjs', 'await import(process.argv[1])']]) {
      const url = pathToFileURL(join(sidecar, entry)).href;
      execFileSync(executable, ['--input-type=module', '--eval', script, url], {
        cwd: home,
        env: {
          PATH: '', HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home,
          LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH, SystemRoot: process.env.SystemRoot,
          ELECTRON_RUN_AS_NODE: '1', OPENTV_TELEMETRY: '0', OPENTV_DESKTOP_APP: '1',
        },
        // The MCP stdio transport should see EOF immediately.
        stdio: ['ignore', 'inherit', 'inherit'],
        timeout: 30000,
      });
      console.log(`Packaged ${entry} OK`);
    }
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

function smokeMac(app) {
  const product = basename(app, '.app');
  const root = join(app, 'Contents');
  const helper = product + ' Helper';
  const binary = join(root, 'Frameworks', helper + '.app', 'Contents', 'MacOS', helper);
  smoke(existsSync(binary) ? binary : join(root, 'MacOS', product), join(root, 'Resources'));
}

// electron-builder afterPack, before signing.
module.exports = ({ appOutDir, electronPlatformName, packager }) => {
  const product = packager.appInfo.productFilename;
  if (electronPlatformName === 'darwin') return smokeMac(join(appOutDir, product + '.app'));
  const binary = electronPlatformName === 'win32' ? product + '.exe' : packager.executableName;
  smoke(join(appOutDir, binary), join(appOutDir, 'resources'));
};

// Recheck the signed macOS bundle in the candidate workflow.
if (require.main === module) smokeMac(resolve(process.argv[2]));
