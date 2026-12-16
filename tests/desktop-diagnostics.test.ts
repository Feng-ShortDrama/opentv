import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import JSZip from 'jszip';
import { createDesktopArchive, gpuSnapshot, incidentId, sidecarArchive } from '../desktop/src/diagnostics.ts';
import { DesktopLogger, logFiles } from '../desktop/src/logger.ts';
import { faultSummary, validatedFault } from '../shared/desktop-fault.ts';

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-logs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('all streams retain the previous launch and bound noisy output without persisting user content', t => {
  const dir = fixture(t);
  const first = new DesktopLogger(dir);
  for (const stream of ['main', 'updater', 'renderer', 'sidecar'] as const) {
    first.log(stream, 'info', 'old');
  }
  const log = new DesktopLogger(dir, 'info', 170);
  log.log('main', 'debug', 'hidden');
  log.output('sidecar', 'warn', 'ENOSPC /Users/private/secret.mp4');
  log.output('sidecar', 'warn', 'prompt: private\nprivate user content and Cookie: private');
  log.updater.error('Bearer private sk-private eyJprivate.a.b https://private/?token=private');
  log.log('main', 'error', 'secret path C:\\Users\\private\\some path');
  log.log('renderer', 'error', 'window_error', { name: 'TypeError' });
  assert.match(readFileSync(join(dir, 'sidecar.log'), 'utf8'), /ENOSPC/);
  for (let i = 0; i < 50; i++) log.log('sidecar', 'info', 'spawn', { i });
  for (const name of logFiles) {
    const text = readFileSync(join(dir, name), 'utf8');
    assert.doesNotMatch(text, /private|hidden/);
    if (name.includes('previous')) assert.match(text, /old/);
    assert.ok(text.length <= 170);
  }
  const failed = new DesktopLogger(join(dir, 'main.log'));
  assert.doesNotThrow(() => failed.log('main', 'info', 'event'));
  assert.doesNotThrow(() => failed.state('crash-marker.json', {}));
});

test('export is local without a sidecar and raw memory requires consent', async t => {
  const logs = fixture(t);
  const crashDumps = join(logs, 'Crashpad');
  mkdirSync(join(crashDumps, 'reports'), { recursive: true });
  writeFileSync(join(crashDumps, 'reports', 'private.dmp'), 'MDMPsecret');
  writeFileSync(join(logs, 'main.log'), 'launch\nCookie: private\nBearer private\n/path/private\n');
  writeFileSync(join(logs, 'sentry-outbox.json'), 'private');
  const options = {
    logs, crashDumps, incidentId: incidentId(), channel: 'stable', version: '1.0.0',
    gpu: gpuSnapshot({ gpu_compositing: 'enabled' }, { gpuDevice: [{ vendorId: 42, path: 'private' }] }),
  };
  assert.match(options.incidentId, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  const zip = await JSZip.loadAsync(await createDesktopArchive({ ...options, includeMemory: false }));
  for (const file of Object.values(zip.files)) assert.doesNotMatch(await file.async('string'), /private|secret/);
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
  assert.equal(manifest.incidentId, options.incidentId);
  assert.deepEqual(manifest.errors, ['sidecar_unavailable']);
  assert.equal(manifest.includesMemory, false);
  assert.equal(JSON.parse(await zip.file('desktop-runtime.json')!.async('string')).gpu.devices[0].vendorId, 42);
  const remote = new JSZip().file('health.json', '{}').file('extra.json', 'private');
  const withMemory = await JSZip.loadAsync(await createDesktopArchive({
    ...options, includeMemory: true, sidecar: await remote.generateAsync({ type: 'nodebuffer' }),
  }));
  assert.equal(await withMemory.file('health.json')?.async('string'), '{}');
  assert.equal(withMemory.file('extra.json'), null);
  assert.equal(await withMemory.file('crashes/1.dmp')?.async('string'), 'MDMPsecret');
  assert.ok(!existsSync(join(logs, 'renderer.log')));
});

test('archive IPC correlates requests and cleans up on process death', async () => {
  const child = Object.assign(new EventEmitter(), { connected: true, send({ id }: { id: string }) {
    child.emit('message', { type: 'archive', id: 'wrong', data: 'bad' });
    child.emit('message', { type: 'archive', id, data: Buffer.from('zip').toString('base64') });
  } });
  assert.equal((await sidecarArchive(child as unknown as ChildProcess))?.toString(), 'zip');
  child.send = () => { child.emit('exit'); };
  assert.equal(await sidecarArchive(child as unknown as ChildProcess), undefined);
  assert.equal(child.listenerCount('exit'), 0);
  assert.equal(child.listenerCount('message'), 0);
});

test('only known packaged locations survive the fault boundary', () => {
  const error = new TypeError('private');
  error.stack = 'TypeError: private\n    at private (file:///private/main.mjs:13:5)\n    at /private/secret.js:8:1';
  const summary = validatedFault(faultSummary(error), { 'main.mjs': 'id' });
  assert.deepEqual(summary, { name: 'TypeError', locations: [{ file: 'main.mjs', line: 13, column: 5 }] });
  assert.deepEqual(validatedFault({ name: 'private', locations: [null, { file: 'constructor' }] }, {}), { name: 'Error', locations: [] });
});
