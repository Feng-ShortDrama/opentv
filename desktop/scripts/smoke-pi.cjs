const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

// Run the actual packaged sidecar runtime before producing installers.
module.exports = ({ appOutDir, electronPlatformName, packager }) => {
  const product = packager.appInfo.productFilename;
  const mac = electronPlatformName === 'darwin';
  const root = mac ? join(appOutDir, product + '.app', 'Contents') : appOutDir;
  const executable = mac ? join(root, 'MacOS', product)
    : join(root, electronPlatformName === 'win32' ? product + '.exe' : packager.executableName);
  const probe = join(root, mac ? 'Resources' : 'resources', 'app-server', 'server', 'agents', 'pi-smoke.mjs');
  const home = mkdtempSync(join(tmpdir(), 'opentv pi-'));
  try {
    execFileSync(executable, [probe], {
      cwd: home,
      env: {
        PATH: '', HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home,
        LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
        SystemRoot: process.env.SystemRoot, ELECTRON_RUN_AS_NODE: '1', OPENTV_TELEMETRY: '0',
      },
      stdio: 'inherit',
      timeout: 30000,
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
};
