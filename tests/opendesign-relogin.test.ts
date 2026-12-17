import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { generateOpenDesignText, isLoginPending } from '../server/providers/opendesign.ts';
import { createServer } from './fixtures/server.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

test('sign in again after a generation 401 starts login without paired catalog failures', {
  skip: process.platform === 'win32',
}, async t => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'opentv-relogin-'));
  const runtime = manageOpenDesignFixture(t, home);
  const bin = path.join(home, 'vela');
  runtime.setEnvironment({ HOME: home, AMR_HOME: home, OPENTV_VELA_BIN: bin, OPENTV_TELEMETRY: '0' });
  await writeFile(bin, `#!/bin/sh
[ "$1" = login ] || exit 1
echo 'Open this URL to continue: https://open-design.ai/mock'
while [ ! -f "$AMR_HOME/success" ]; do sleep 0.1; done
`, { mode: 0o700 });

  const apiUrl = 'https://example.invalid';
  const prod = { apiUrl, linkUrl: apiUrl, controlKey: randomUUID(), runtimeKey: randomUUID(), user: { id: 'user' } };
  const save = () => writeFile(path.join(home, 'config.json'), JSON.stringify({ profiles: { prod } }));
  await save();
  const replacement = randomUUID();
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url.endsWith('/chat/completions')) {
      if (request.headers.get('authorization') !== `Bearer ${replacement}`) return new Response(null, { status: 401 });
      return Response.json({ choices: [{ message: { content: 'ok' } }] });
    }
    return new Response(null, { status: 404 });
  });
  const studio = await createServer({
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'studio.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, writeRuntimeState: false,
  });
  runtime.trackStudio(studio);
  const generate = () => generateOpenDesignText({
    model: 'deepseek-v4.1-flash', messages: [{ role: 'user', content: 'hello' }],
  });
  const account = async (hookId?: string) => {
    const response = hookId
      ? await studio.app.request('/api/account/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hookId }),
        })
      : await studio.app.request('/api/account/status?refresh=true');
    assert.equal(response.status, 200);
    return (await response.json()).account;
  };

  await assert.rejects(generate(), { status: 401 });
  assert.equal((await account('settings_account_signin')).signedIn, true);
  const pending = await account('session_expired_401');
  assert.equal(pending.signedIn, false);
  assert.equal(pending.loginPending, true);
  assert.ok(pending.authUrl);
  assert.equal((await account('session_expired_401')).loginId, pending.loginId);
  const polled = await account();
  assert.equal(polled.signedIn, false);
  assert.equal(polled.loginId, pending.loginId);

  prod.runtimeKey = replacement;
  await save();
  await writeFile(path.join(home, 'success'), '');
  await t.waitFor(() => assert.equal(isLoginPending(), false));
  assert.equal((await account()).signedIn, true);
  await generate();
});
