import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { monitorDesktopStalls, parentGone } from '../server/desktop-watchdog.ts';
import { DiagnosticsRecorder } from '../server/diagnostics.ts';

test('only a missing positive parent PID indicates an orphan', () => {
  for (const raw of [undefined, '', '0', '-1', 'not-a-pid', '2.5']) {
    assert.equal(parentGone(raw, assert.fail), false);
  }
  assert.equal(parentGone(String(process.pid)), false);
  for (const code of ['ESRCH', 'EPERM', 'EINVAL']) {
    assert.equal(parentGone('123', (pid, signal) => {
      assert.equal(pid, 123);
      assert.equal(signal, 0);
      throw Object.assign(new Error(), { code });
    }), code === 'ESRCH');
  }
});

test('the watchdog shuts down without IPC, including before startup finishes', async t => {
  const moduleUrl = new URL('../server/desktop-watchdog.ts', import.meta.url).href;
  const child = spawn(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', `
    import { watchDesktopParent } from ${JSON.stringify(moduleUrl)};
    setInterval(() => {}, 1000);
    watchDesktopParent(async () => { console.log('closed'); });
  `], { env: { ...process.env, OPENTV_PARENT_PID: '2147483647' }, timeout: 5_000 });
  t.after(() => { child.kill(); });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0);
  assert.equal(output.trim(), 'closed');
});

test('desktop stalls record only the duration and bounded code, and stop on close', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const recorder = new DiagnosticsRecorder();
  const histogram = {
    max: 2e9, enable: () => true, disable: () => true,
    reset() { this.max = 0; },
  };
  const stop = monitorDesktopStalls(recorder, histogram);
  t.mock.timers.tick(30_000);
  assert.equal(histogram.max, 0);
  assert.deepEqual(recorder.list(), []);
  histogram.max = 2_501_000_000;
  t.mock.timers.tick(30_000);
  stop();
  histogram.max = 4e9;
  t.mock.timers.tick(30_000);
  assert.deepEqual(recorder.list(), [{
    ts: recorder.list()[0].ts, scope: 'server_error', code: 'event_loop_stall', durationMs: 2501, errorCategory: 'timeout',
  }]);
});
