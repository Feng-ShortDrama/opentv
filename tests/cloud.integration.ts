// Run explicitly against a fresh deploy/docker-compose.test.yml stack. Never use ambient credentials.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import test from 'node:test';
import { CreateBucketCommand } from '@aws-sdk/client-s3';
import { serve } from '@hono/node-server';
import { Client, Pool } from 'pg';
import { Queue } from 'bullmq';
import { amr, digest } from '../server/cloud/auth/amr.ts';
import { sessionCookie } from '../server/cloud/auth/session.ts';
import { readCanvas, reserveRetake } from '../server/cloud/db/index.ts';
import { cloudApp } from '../server/cloud/routes/index.ts';
import { blobKey, storage } from '../server/cloud/storage/index.ts';
import { inspectDue, submitVideo } from '../server/cloud/workers/gen/orders.ts';
import { migrate } from '../server/db/migrate.ts';
import { cloudPrefix, workspaceHeader } from '../shared/cloud-contracts.ts';

const connectionString = 'postgres://postgres:local-test-only@127.0.0.1:55432/opentv';
const env = {
  S3_BUCKET: 'test-cloud', S3_REGION: 'us-east-1', S3_PRESIGN_GET_TTL_SEC: '60',
  OIDC_CLIENT_ID: 'fixture', OIDC_CLIENT_SECRET: 'fixture', OIDC_ISSUER: 'https://auth.invalid',
  OIDC_CALLBACK_URL: 'https://app.invalid/auth/callback', SESSION_SECRET: 'a'.repeat(32),
  APP_PUBLIC_ORIGIN: 'https://app.invalid', INTERACTIVE_PREVIEW_PUBLIC_ORIGIN: 'https://preview.invalid',
  AMR_API_INTERNAL_URL: 'http://vela-api', AMR_INTERNAL_TOKEN: 'synthetic',
};
const actor = { workspaceId: 'ws', memberId: 'member', role: 'editor', appUserId: 'user', writable: true };

test('PG16, Redis, MinIO and cloud HTTP gates', async t => {
  const client = new Client({ connectionString });
  await client.connect();
  t.after(() => client.end());
  const { rows: [version] } = await client.query('SELECT current_database() AS db, version() AS version');
  assert.equal(version.db, 'opentv');
  assert.match(version.version, /^PostgreSQL 16\./);
  const first = await migrate(client);
  const second = await migrate(client);
  assert.equal(first.length, 7);
  assert.equal(second.length, 0);
  const { rows: tables } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  assert.equal(tables.length, 17);
  t.diagnostic([version.db, version.version.split(' on ')[0], 'migrations 7/0', tables.length + ' tables'].join(', '));
  const db = new Pool({ connectionString });
  t.after(() => db.end());
  const queue = new Queue('tv-worker-gen', { connection: { url: 'redis://127.0.0.1:56379' } });
  t.after(() => queue.close());
  assert.equal(await queue.getWaitingCount(), 0);

  await db.query(`
    INSERT INTO tv_projects VALUES ('ws','p','member','test');
    INSERT INTO tv_canvases(workspace_id, project_id, canvas_id, revision) VALUES ('ws','p','c',9007199254740993);
    UPDATE tv_canvases SET node_positions = '{"x":1}';
    INSERT INTO tv_quote_confirmations(workspace_id, quote_id, project_id, member_id, baseline_cost, expires_at)
      VALUES ('ws','q','p','member',104,now() + interval '1 hour');
    INSERT INTO tv_dag_runs(workspace_id, project_id, canvas_id, run_id, revision) VALUES ('ws','p','c','r',1);
    INSERT INTO tv_jobs VALUES ('ws','j','r','n','member','editor','submitting');
    INSERT INTO tv_upload_sessions VALUES ('ws','up',NULL,'member',50000000,NULL,'test',now() + interval '1 hour');
  `);
  assert.equal((await readCanvas(db, 'ws','p','c')).revision, '9007199254740993');
  await db.query(`UPDATE tv_canvases SET graph = '{"nodes":[]}'`);
  assert.equal((await readCanvas(db, 'ws','p','c')).revision, '9007199254740994');
  const reservations = await Promise.all(Array.from({ length: 8 }, () => reserveRetake(db, actor, 'p','q', 10n)));
  assert.equal(reservations.filter(Boolean).length, 2);
  await assert.rejects(db.query("INSERT INTO tv_project_assets VALUES ('ws','p','empty',NULL,NULL)"), { code: '23514' });
  await assert.rejects(db.query("INSERT INTO tv_adapt_runs VALUES ('other','r','src','p')"), { code: '23503' });

  let submissions = 0;
  const body = '{"model":"fixture"}';
  const upstream = amr(env, async (url, init) => {
    const request = new Request(url, init);
    if (request.url.includes('/identity/')) return Response.json({
      authUserId: 'auth', appUserId: 'user', status: 'active', active: true,
      workspace: { workspaceId: 'ws', workspaceMemberId: 'member', role: 'editor',
        lifecycleState: 'active', effectiveWriteAccess: 'writable' },
    });
    if (request.method === 'POST') {
      submissions++;
      return new Response(null, { status: 503 });
    }
    assert.equal(new URL(request.url).searchParams.get('fingerprint'), digest(body));
    return Response.json({ task_id: 'task', status: 'queued' });
  });
  await Promise.all(['1','2'].map(orderSeq => submitVideo(db, upstream, { workspaceId: 'ws', jobId: 'j', orderSeq, body })));
  assert.equal(submissions, 1);
  await db.query('UPDATE tv_video_orders SET inspect_at = now()');
  assert.deepEqual((await Promise.all([inspectDue(db, upstream), inspectDue(db, upstream)])).sort(), [0, 1]);
  assert.equal((await db.query('SELECT task_id FROM tv_video_orders')).rows[0].task_id, 'task');
  await db.query("INSERT INTO tv_jobs VALUES ('ws','denied','r','n','member','editor','queued')");
  const denied = amr(env, async () => new Response(null, { status: 403 }));
  await submitVideo(db, denied, { workspaceId: 'ws', jobId: 'denied', orderSeq: '1', body });
  assert.equal((await db.query("SELECT status FROM tv_jobs WHERE job_id = 'denied'")).rows[0].status, 'failed');
  t.diagnostic('8 concurrent reservations, 2 accepted. 2 submissions, 1 order. 2 inspectors, 1 receipt.');

  const store = storage(env, { endpoint: 'http://127.0.0.1:59000', forcePathStyle: true,
    credentials: { accessKeyId: 'localtest', secretAccessKey: 'local-test-only' } });
  t.after(() => store.client.destroy());
  await store.client.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
  const bytes = randomBytes(6 * 1024 * 1024);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const key = blobKey('ws', sha);
  const id = await store.begin(key);
  const parts = [];
  for (const [index, chunk] of [bytes.subarray(0, 5242880), bytes.subarray(5242880)].entries()) {
    const PartNumber = index + 1;
    const put = await fetch(await store.signPart(key, id, PartNumber), { method: 'PUT', body: chunk });
    assert.equal(put.status, 200);
    const ETag = put.headers.get('etag');
    assert.ok(ETag);
    parts.push({ PartNumber, ETag });
  }
  await store.complete(key, id, parts);
  assert.equal(await store.hash(key), sha);
  await db.query('INSERT INTO tv_workspace_blobs VALUES ($1,$2,$3,$4)', ['ws',sha,key,bytes.length]);
  await db.query("INSERT INTO tv_project_assets VALUES ('ws','p','a',$1,NULL)", [sha]);
  assert.equal((await db.query('SELECT ref_count FROM tv_workspace_blobs')).rows[0].ref_count, '1');
  await db.query("INSERT INTO tv_auth_sessions VALUES ($1,'auth','user','ws',now() + interval '1 hour')", [digest('test')]);
  const app = cloudApp(db, upstream, store, env);
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  t.after(() => { server.close(); });
  const address = await new Promise<number>(resolve => server.on('listening', () => {
    const info = server.address();
    if (info && typeof info !== 'string') resolve(info.port);
  }));
  const base = 'http://127.0.0.1:' + address + cloudPrefix;
  const cookie = sessionCookie + '=test';
  const headers = { cookie, [workspaceHeader]: 'ws' };
  const url = base + '/assets/p/a';
  assert.equal((await fetch(url, { headers: { cookie } })).status, 403);
  assert.equal((await fetch(url, { headers: { ...headers, [workspaceHeader]: 'other' } })).status, 403);
  for (const [path, status] of [[url, 200], [url + 'missing', 404]] as const) {
    const head = await fetch(path, { method: 'HEAD', headers, redirect: 'manual' });
    assert.equal(head.status, status);
    assert.equal(head.headers.get('location'), null);
  }
  await db.query(`INSERT INTO tv_mcp_credentials(credential_id, token_sha256, auth_user_id, app_user_id,
    workspace_id, workspace_member_id, project_id, can_write)
    VALUES ('cred',$1,'auth','user','ws','member','p',false)`, [digest('pat')]);
  const invoke = () => fetch(base + '/mcp', {
    method: 'POST',
    headers: { [workspaceHeader]: 'ws', 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', Authorization: 'Bearer pat' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'project_scope' } }),
  });
  const rpc = await invoke();
  assert.equal(rpc.status, 200);
  assert.deepEqual(JSON.parse((await rpc.json()).result.content[0].text), { projectId: 'p', canWrite: false });
  await db.query('UPDATE tv_mcp_credentials SET can_write = true');
  assert.equal((await invoke()).status, 403);

  await db.query("INSERT INTO tv_interactive_stories VALUES ('ws','p','story')");
  const release = await fetch(base + '/interactive/story/releases', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(release.status, 201);
  const link = new URL((await release.json()).url);
  assert.equal(link.origin, env.INTERACTIVE_PREVIEW_PUBLIC_ORIGIN);
  assert.equal((await app.request(link.href, { headers: { host: link.host, cookie } })).status, 404);
  const publicView = await app.request(link.href, { headers: { host: link.host } });
  assert.equal(publicView.status, 200);
  assert.equal(publicView.headers.has('set-cookie'), false);
  t.diagnostic('Streamable MCP 200, revoked 403. Preview without cookie 200, with cookie 404.');

  const redirect = await fetch(url, { headers, redirect: 'manual' });
  assert.equal(redirect.status, 302);
  const signed = new URL(redirect.headers.get('location')!);
  const ttl = Number(signed.searchParams.get('X-Amz-Expires'));
  assert.ok(ttl >= 900);
  const download = await fetch(signed);
  assert.equal(download.status, 200);
  assert.ok(bytes.equals(Buffer.from(await download.arrayBuffer())));
  t.diagnostic('workspace missing/wrong 403/403, HEAD 200/404, PUT 2 parts, GET ' + bytes.length + ' bytes, TTL ' + ttl + 's, SHA256 ' + sha);
});
