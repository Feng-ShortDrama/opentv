import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { promisify } from 'node:util';
import { OpenTvTracker } from '../server/tracking.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const execFileAsync = promisify(execFile);

it('keeps automation out of production even with explicit tracker overrides', async t => {
  const configDir = await mkdtemp(path.join(tmpdir(), 'opentv-automation-'));
  t.after(() => rm(configDir, { recursive: true, force: true }));
  for (const env of [{ CI: 'true' }, { NODE_TEST_CONTEXT: 'child-v8' }, { OPENTV_DEV_MODE: '1' },
    { OPENTV_DESKTOP_PACKAGED: '0' }, { TEST_WORKER_INDEX: '0' }]) {
    const tracker = new OpenTvTracker({
      env: { ...env, OPENTV_TRACERT_ENV: 'production' }, execArgv: [], configDir,
      spmA: 9, forceAllowInTests: true, endpoint: 'http://127.0.0.1:9',
    });
    assert.equal(tracker.isActive(), false, Object.keys(env)[0]);
    assert.equal(tracker.getBrowserRuntimeConfig().tracert, null);
    tracker.trackAccountSignInFinished({ outcome: 'failure', error: 'runtime', durationMs: 1 });
    await tracker.shutdown();
  }
  assert.equal(existsSync(path.join(configDir, 'tracking-identity.json')), false);
});

it('locks the Test API environment even with production tracking overrides', async () => {
  await execFileAsync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { OpenTvTracker } from './server/tracking.ts';
    const tracker = new OpenTvTracker({ spmA: 9, environment: 'prod', forceAllowInTests: true });
    assert.equal(tracker.isActive(), false);
    assert.deepEqual(tracker.getBrowserRuntimeConfig(), {
      enabled: false, locked: true, reason: 'environment', tracert: null,
    });
  `], { cwd: REPO_ROOT, env: { OPENTV_API_ENV: 'test', OPENTV_TELEMETRY: '1' } });
});

it('derives build provenance from the bundled update channel, never the client surface or version', async () => {
  await execFileAsync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { OpenTvTracker } from './server/tracking.ts';
    import { parseBrowserTrackingRuntimeConfig } from './shared/tracking-config.ts';
    for (const [channel, packaged, expected] of [
      [undefined, undefined, 'source'], ['stable', '0', 'source'], ['stable', '1', 'stable'],
      ['test', '1', 'candidate'], ['none', undefined, 'candidate'], ['stable', undefined, 'stable'],
    ]) {
      globalThis.__OPENTV_UPDATE_CHANNEL__ = channel;
      const tracker = new OpenTvTracker({
        env: { OPENTV_DESKTOP_PACKAGED: packaged }, environment: 'test', appVersion: '0.1.0',
        endpoint: 'http://127.0.0.1:9',
      });
      const config = tracker.getBrowserRuntimeConfig();
      assert.equal(config.tracert.buildChannel, expected);
      assert.equal(parseBrowserTrackingRuntimeConfig(config).tracert.buildChannel, expected);
      await tracker.shutdown();
    }
    const legacy = { enabled: true, tracert: { spmA: 9, environment: 'test', endpoint: '/events' } };
    for (const buildChannel of [undefined, 'PRIVATE_VALUE']) {
      const cfg = parseBrowserTrackingRuntimeConfig({ ...legacy, tracert: { ...legacy.tracert, buildChannel } });
      assert.equal(cfg.enabled, true);
      assert.equal(cfg.tracert.buildChannel, undefined);
    }
  `], { cwd: REPO_ROOT, env: {} });
});
