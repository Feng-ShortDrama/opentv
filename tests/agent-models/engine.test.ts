import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { enable, preview, restore } from '../../server/agent-models/engine/index.ts';
import { atomicWrite, hash, readBytes, restrictWindows } from '../../server/agent-models/engine/io.ts';
import { parseConfig, patch } from '../../server/agent-models/engine/patch.ts';
import { locked, snapshotName, Transaction } from '../../server/agent-models/engine/transaction.ts';
import type { FileEdit } from '../../server/agent-models/types.ts';

async function sandbox(t: TestContext) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'opentv-engine-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

test('patch preserves comments, unrelated tables, quoted keys, inline values, YAML anchors and CRLF', () => {
  const edits = [{ path: ['model'], value: 'new' }];
  const json = patch('jsonc', '{\r\n  // keep\r\n  "model": "old",\r\n  "other": 1,\r\n}', edits);
  assert.ok(json.includes('// keep\r\n'));
  assert.match(json, /"other": 1/);
  const removed = patch('jsonc', '{ "x": 1, // keep y\n "y": 2, }', [{ path: ['x'], value: undefined }]);
  assert.match(removed, /keep y/);
  assert.deepEqual(parseConfig('jsonc', patch('jsonc', removed, [{ path: ['y'], value: undefined }])), {});
  const toml = 'model  = "old"  # pinned\n[other]\ntext = """\nmodel = "old"\n"""\n';
  assert.equal(patch('toml', toml, edits), toml.replace('"old"', '"new"'));
  assert.equal(patch('toml', 'a = { "b.c" = 1, d = 2 }', [{ path: ['a', 'b.c'], value: 3 }]),
    'a = { "b.c" = 3, d = 2 }');
  const yaml = patch('yaml', '# keep\nmodel: old\ninfo: &base\n  x: 1\ncopy: *base\n', edits);
  assert.match(yaml, /# keep/);
  assert.match(yaml, /&base/);
  assert.match(yaml, /copy: \*base/);
  assert.throws(() => patch('json', '{"x":}', edits));
  assert.throws(() => patch('toml', 'x = [', edits));
  assert.throws(() => patch('yaml', 'x: [', edits));
});

async function apply(home: string, edits: FileEdit[], ok = true) {
  const plan = async () => edits;
  const { signature } = await preview(home, 'codex', plan, 'fixture');
  await enable(home, 'codex', 'model', plan, 'fixture', signature, async () => ok);
}

for (const external of [false, true]) {
  test('provider table and deleted settings restore ' + (external ? 'around external edits' : 'byte for byte'), async t => {
    const home = await sandbox(t);
    const file = path.join(home, 'config.toml');
    const settings = path.join(home, 'settings.json');
    const other = path.join(home, 'new.json');
    const start = '# keep\r\nmodel = "first"\r\n[mcp_servers.x]\r\nenabled = true\r\n';
    const original = '{ "env": { "ANTHROPIC_MODEL": "old" }, "test": true }\n';
    await writeFile(file, start);
    await writeFile(settings, original);
    const provider = ['model_providers', 'opendesign'];
    const plan: FileEdit[] = [
      { file, format: 'toml', edits: [
        { path: ['model'], value: 'second' },
        { path: [...provider, 'name'], value: 'GO' },
        { path: [...provider, 'base_url'], value: 'local' },
      ] },
      { file: settings, format: 'json', edits: [
        { path: ['env', 'ANTHROPIC_MODEL'], value: undefined },
        { path: ['new', 'value'], value: true },
      ] },
      { file: other, format: 'json', edits: [{ path: ['added'], value: 1 }] },
    ];
    await apply(home, plan);
    const tx = new Transaction(home);
    const backup = tx.backup(snapshotName({ file, before: Buffer.from(start), after: '' }));
    assert.equal(await readFile(backup, 'utf8'), start);
    if (process.platform !== 'win32') {
      for (const name of [file, backup, tx.state]) assert.equal((await stat(name)).mode & 0o777, 0o600);
    }
    plan[0].edits[0].value = 'third';
    await apply(home, plan);
    if (external) {
      await writeFile(file, (await readFile(file, 'utf8')).replace('enabled = true', 'enabled = false'));
      await writeFile(settings, (await readFile(settings, 'utf8')) + '\n');
    }
    assert.deepEqual(await restore(home, 'codex'), []);
    assert.equal(await readBytes(other), null);
    if (external) {
      const restored = await readFile(file, 'utf8');
      assert.doesNotMatch(restored, /model_providers/);
      assert.deepEqual(parseConfig('toml', restored), parseConfig('toml', start.replace('true', 'false')));
      assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')), JSON.parse(original));
    } else {
      assert.equal(await readFile(file, 'utf8'), start);
      assert.equal(await readFile(settings, 'utf8'), original);
    }
  });
}

test('hash change at publication retries from current bytes', async t => {
  const home = await sandbox(t);
  const file = path.join(home, 'config');
  await writeFile(file, 'old');
  let attempts = 0;
  await locked(home, async (tx, agents) => {
    const before = await readFile(file);
    if (++attempts === 1) await writeFile(file, 'external');
    await tx.commit(agents, {}, [{ file, before, after: before.toString() + ' updated' }]);
  });
  assert.equal(attempts, 2);
  assert.equal(await readFile(file, 'utf8'), 'external updated');
});

test('uncommitted writes roll back on startup, including newly created files', async t => {
  const home = await sandbox(t);
  const tx = new Transaction(home);
  const file = path.join(home, 'config');
  const before = Buffer.from('before');
  const snapshot = snapshotName({ file, before, after: 'after' });
  await atomicWrite(tx.backup(snapshot), before);
  await tx.save({ agents: {}, pending: [
    { file, before: hash(before), after: hash('after'), snapshot },
    { file: file + '-new', before: null, after: hash('after'), snapshot: '' },
  ] });
  await writeFile(file, 'after');
  await writeFile(file + '-new', 'after');
  await locked(home, async () => undefined);
  assert.equal(await readFile(file, 'utf8'), 'before');
  assert.equal(await readBytes(file + '-new'), null);
  assert.equal(JSON.parse(await readFile(tx.state, 'utf8')).pending, undefined);
});

test('failed verification rolls back all writes', async t => {
  const home = await sandbox(t);
  const file = path.join(home, 'one');
  await writeFile(file, '{}');
  await assert.rejects(apply(home, [file, file + '-new'].map(file => ({
    file, format: 'json', edits: [{ path: ['model'], value: 'go' }],
  })), false), { code: 'write_failed' });
  assert.equal(await readFile(file, 'utf8'), '{}');
  assert.equal(await readBytes(file + '-new'), null);
});

test('MCP host setup waits for the agent transaction in another process', async t => {
  const home = await sandbox(t);
  const file = path.join(home, '.codex', 'config.toml');
  const moduleUrl = new URL('../../server/mcp/hosts.ts', import.meta.url).href;
  const script = `
    import { setupMcpHost } from ${JSON.stringify(moduleUrl)};
    process.stdout.write('ready');
    await setupMcpHost({ host: 'codex', transport: 'http', installSkills: false });
  `;
  const exited = await locked(home, async () => {
    const child = spawn(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
      env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    const done = once(child, 'exit');
    await Promise.race([once(child.stdout, 'data'), done]);
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(child.exitCode, null);
    assert.equal(await readBytes(file), null);
    await atomicWrite(file, 'model = "keep"\n');
    return { done };
  });
  assert.equal((await exited.done)[0], 0);
  const text = await readFile(file, 'utf8');
  assert.match(text, /model = "keep"/);
  assert.match(text, /\[mcp_servers.opentv\]/);
});

test('Windows permissions use the current SID and pass paths as literal arguments', async () => {
  const file = 'C:\\User Data\\config & settings.json';
  const calls: string[][] = [];
  await restrictWindows(file, async (cmd, args) => {
    calls.push([path.win32.basename(cmd), ...args]);
    return { stdout: '"sample","S-1-5-21-123"' };
  });
  assert.deepEqual(calls, [
    ['whoami.exe', '/user', '/fo', 'csv', '/nh'],
    ['icacls.exe', file, '/inheritance:r', '/grant:r', '*S-1-5-21-123:F'],
  ]);
});
