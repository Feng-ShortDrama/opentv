const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

// Run the actual packaged sidecar runtime before producing installers.
module.exports = ({ appOutDir, electronPlatformName, packager }) => {
  const product = packager.appInfo.productFilename;
  const mac = electronPlatformName === 'darwin';
  const root = mac ? join(appOutDir, product + '.app', 'Contents') : appOutDir;
  const executable = mac ? join(root, 'MacOS', product)
    : join(root, electronPlatformName === 'win32' ? product + '.exe' : packager.executableName);
  const sidecar = join(root, mac ? 'Resources' : 'resources', 'app-server');
  const home = mkdtempSync(join(tmpdir(), 'opentv pi-'));
  try {
    const options = {
      cwd: home,
      env: {
        PATH: '', HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home,
        LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
        SystemRoot: process.env.SystemRoot, ELECTRON_RUN_AS_NODE: '1', OPENTV_TELEMETRY: '0',
      },
      // MCP starts its stdio transport on import. Give it EOF immediately.
      stdio: ['ignore', 'inherit', 'inherit'],
      timeout: 30000,
    };
    for (const entry of ['server/index.mjs', 'mcp/index.mjs', 'server/agents/pi-smoke.mjs']) {
      // Import by URL so server/index does not treat itself as the CLI and listen.
      const url = pathToFileURL(join(sidecar, entry)).href;
      execFileSync(executable, ['--input-type=module', '--eval', 'await import(process.argv[1])', url], options);
      console.log(`Packaged ${entry} OK`);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
};
