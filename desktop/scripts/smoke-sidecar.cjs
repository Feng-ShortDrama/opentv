const { execFileSync } = require('node:child_process');
const { cpSync, existsSync, mkdtempSync, realpathSync, renameSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { basename, isAbsolute, join, relative, resolve, sep } = require('node:path');
const { pathToFileURL } = require('node:url');

// Serialized below to run inside the packaged Electron, including on Windows.
async function checkServer() {
  const { strictEqual } = await import('node:assert');
  const { execFileSync } = await import('node:child_process');
  const { join } = await import('node:path');
  const { startServer } = await import(process.argv[1]);
  const server = await startServer({
    host: '127.0.0.1', port: 0, writeRuntimeState: false, projectsDir: join(process.cwd(), 'projects'),
  });
  try {
    const response = await fetch(server.url + '/api/health', { signal: AbortSignal.timeout(5000) });
    const health = await response.json();
    if (!response.ok || health.ok !== true) throw new Error('Sidecar health check failed');
    const media = join(process.cwd(), 'app-server', 'media');
    const ext = process.platform === 'win32' ? '.exe' : '';
    strictEqual(health.ffmpegPath, join(media, 'ffmpeg' + ext));
    strictEqual(health.ffprobePath, join(media, 'ffprobe' + ext));

    // A valid H.264 stream can still have horizontal bands after vertical scaling.
    // Exercise stitchClips through the real API, then inspect all three planes.
    const post = async (route, body) => {
      const res = await fetch(server.url + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`Smoke POST ${route} failed (${res.status}): ${await res.text()}`);
      return res.json();
    };
    const { project } = await post('/api/projects', { name: 'Scale smoke', aspectRatio: '9:16' });
    const clip = join(project.rootDir, 'black.mkv');
    execFileSync(health.ffmpegPath, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=24:d=0.5', '-c:v', 'ffv1', clip,
    ]);
    const { asset } = await post(`/api/projects/${project.id}/canvases/${project.activeCanvasId}/stitch?wait=1`, {
      clipPaths: [clip],
    });
    const pixels = 1080 * 1920;
    const frame = execFileSync(health.ffmpegPath, [
      '-v', 'error', '-i', join(project.rootDir, asset.relativePath),
      '-frames:v', '1', '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1',
    ], { maxBuffer: pixels * 2 });
    if (frame.length !== pixels * 3 / 2) throw new Error(`Unexpected frame length: ${frame.length}`);
    for (let i = 0; i < frame.length; i++) {
      const expected = i < pixels ? 16 : 128;
      if (Math.abs(frame[i] - expected) > 4) {
        throw new Error(`Corrupt scaled black frame at byte ${i}: expected ${expected} ±4, got ${frame[i]}`);
      }
    }
    console.log('Packaged black-frame composition OK');
  } finally {
    await server.close();
  }
}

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
    const checks = [
      ['server/index.mjs', `await (${checkServer})();`],
      ['mcp/index.mjs', 'await import(process.argv[1])'],
    ];
    for (const [entry, script] of checks) {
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
        timeout: 60000,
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
  require('./smoke-pi.cjs')({ appOutDir, electronPlatformName, packager });
  const product = packager.appInfo.productFilename;
  if (electronPlatformName === 'darwin') {
    const app = join(appOutDir, product + '.app');
    // Apple scans nested archives. Drop only the two prebuilt iOS test tools,
    // keeping all OpenH264 build sources and notices for offline rebuilds.
    const archive = join(app, 'Contents/Resources/app-server/media/sources/openh264-source.tar.gz');
    const filtered = archive + '.filtered';
    const ios = 'openh264-*/autotest/performanceTest/ios';
    // macOS bsdtar reads @archive directly without extracting to disk.
    execFileSync('tar', ['-czf', filtered, '--exclude', ios + '/fruitstrap',
      '--exclude', ios + '/iFileTransfer', '@' + archive]);
    renameSync(filtered, archive);
    return smokeMac(app);
  }
  const binary = electronPlatformName === 'win32' ? product + '.exe' : packager.executableName;
  smoke(join(appOutDir, binary), join(appOutDir, 'resources'));
};

// Recheck the signed macOS bundle in the candidate workflow.
if (require.main === module) smokeMac(resolve(process.argv[2]));
