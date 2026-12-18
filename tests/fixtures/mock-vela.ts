import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable, type Stream } from 'node:stream';
import type { TestContext } from 'node:test';
import { eventBus } from '../../server/events.ts';

export async function mockVela(t: TestContext, home: string, authUrl: string) {
  const vela = join(home, 'vela');
  await writeFile(vela, `#!/bin/sh
cd "$AMR_HOME" || exit 1
case "$1" in
  --version) echo mock ;;
  whoami) test -f confirmed && echo 'ID: private-identity' ;;
  login)
    echo started >> launches
    echo $$ > pid
    if test -f silent; then exec sleep 30; fi
    if test -f rejected; then
      echo 'Open this URL to continue:'
      echo 'https://open-design.ai/authorize?access_token=private-value'
      exec sleep 30
    fi
    echo 'Cookie: private-cookie' >&2
    if test -f unavailable; then echo 'token=private-value' >&2; exit 1; fi
    sleep 0.1
    echo 'Open this URL to continue:'
    echo '${authUrl}'
    for i in $(seq 1 200); do
      test -f confirmed && exit 0
      sleep 0.05
    done
    exit 1 ;;
esac
`, { mode: 0o700 });

  // Account verification also reads workspace and billing state.
  const api = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('[]');
  });
  t.after(() => api.close());
  await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
  const address = api.address();
  if (!address || typeof address === 'string') throw new Error('Missing mock account server port');
  const verified = Promise.withResolvers<void>();
  function observeLogin(stderr?: Stream) {
    if (stderr) {
      if (!(stderr instanceof Readable)) throw new Error('Expected piped MCP stderr');
      const lines = createInterface({ input: stderr });
      lines.on('line', line => {
        if (line === 'account:updated') verified.resolve();
      });
      t.after(() => lines.close());
    } else {
      t.after(eventBus.subscribe(event => {
        if (event.type === 'account:updated') verified.resolve();
      }));
    }
  }
  return { vela, apiUrl: 'http://127.0.0.1:' + address.port, verified: verified.promise, observeLogin };
}
