import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createReporter } from '../desktop/src/sentry.ts';

async function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 22, 23) });
  const dir = await mkdtemp(join(tmpdir(), 'error-limit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const events: { level: string; extra?: { suppressed_since_last_event: number } }[] = [];
  const sessions: { status: string; errors: number }[] = [];
  let status = 200;
  const start = () => createReporter({
    dir, channel: 'stable', version: '1.0.0', ids: {}, dsn: new URL('/1', 'https://example.invalid').href.replace('//', '//test@'),
    allowed: () => true, hasDump: () => false,
    transport: async (_, init) => {
      const item = JSON.parse(String(init.body).split('\n')[2]);
      if (item.event_id) events.push(item);
      else sessions.push(item);
      return new Response(null, { status: item.level === 'error' ? status : 200 });
    },
  });
  let reporter = start();
  return {
    events, sessions, file: join(dir, 'stable', 'error-limit.json'),
    response(code: number) { status = code; },
    async restart() {
      reporter.end();
      reporter = start();
      reporter.sync();
      await reporter.flush();
    },
    async capture(line: number, fatal = false, localOnly = false) {
      const fault = { name: 'Error', locations: [{ file: 'main.js', line, column: 1 }] };
      reporter.capture('main', 'unhandled_rejection', fault, 'ABCD-EFGH', fatal, localOnly);
      await reporter.flush();
    },
  };
}

test('daily fingerprints survive a restart while release health counts all errors and crashes', async t => {
  const f = await fixture(t);
  await f.capture(1);
  assert.equal(f.events.length, 1);
  await f.capture(1);
  await f.capture(2, false, true);
  await f.restart();
  await f.capture(1);
  assert.equal(f.events.length, 1);
  await f.capture(2);
  assert.equal(f.events[1].extra?.suppressed_since_last_event, 2);
  for (let i = 3; i <= 14; i++) await f.capture(i);
  assert.equal(f.events.length, 12);
  await f.capture(1, true);
  await f.capture(1, true);
  assert.deepEqual(f.events.slice(12).map(e => e.level), ['fatal', 'fatal']);
  await f.restart();
  assert.deepEqual(f.sessions.map(s => [s.status, s.errors]), [
    ['ok', 0], ['exited', 3], ['ok', 0], ['crashed', 16], ['ok', 0],
  ]);
  await f.capture(1);
  assert.equal(f.events.length, 14);
  t.mock.timers.tick(3_600_000);
  await f.capture(1);
  assert.equal(f.events.length, 15);
  assert.equal(f.events.at(-1)?.extra?.suppressed_since_last_event, 3);
});

test('invalid limit records recover to a bounded day', async t => {
  const f = await fixture(t);
  await f.restart();
  for (const record of ['{', '{"day":"bad","attempts":-3,"suppressed":"private"}',
    JSON.stringify({ day: Math.floor(Date.now() / 86400000), seen: [null], suppressed: -1, attempts: 'bad' })]) {
    await writeFile(f.file, record);
    await f.restart();
    const before = f.events.length;
    for (let i = 0; i < 16; i++) {
      t.mock.timers.tick(61_000);
      await f.capture(i);
      await f.capture(i);
    }
    assert.equal(f.events.length - before, 12);
    assert.equal(f.events[before].extra, undefined);
  }
});

test('a rate-limited error does not replay ahead of a crash or session', async t => {
  const f = await fixture(t);
  f.response(429);
  await f.capture(1);
  await f.restart();
  await f.capture(1, true);
  assert.deepEqual(f.events.map(e => e.level), ['error', 'fatal']);
  assert.equal(f.sessions.length, 3);
});

test('transient error replay is bounded across launches without dropping session envelopes', async t => {
  const f = await fixture(t);
  f.response(503);
  await f.capture(1);
  for (let i = 0; i < 26; i++) {
    t.mock.timers.tick(61_000);
    if (i === 10) await f.restart();
    else await f.capture(1, true);
  }
  assert.equal(f.events.filter(e => e.level === 'error').length, 24);
  assert.equal(f.events.filter(e => e.level === 'fatal').length, 25);
  assert.equal(f.sessions.length, 3);
});
