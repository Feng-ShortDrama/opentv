import { Worker } from 'bullmq';
import { Pool } from 'pg';
import { metrics } from '../../metrics.ts';
import { redis, runtime } from '../../runtime.ts';
import { storage, temporaryKey } from '../../storage/index.ts';

const { env, connectionString } = runtime(process);
const db = new Pool({ connectionString });
const store = storage(env);
const monitor = metrics(env);
const worker = new Worker<{ workspaceId: string; uploadId: string }>('tv-worker-media', async job => {
  const { workspaceId, uploadId } = job.data;
  const { rows } = await db.query(`SELECT expected_sha256 FROM tv_upload_sessions
    WHERE workspace_id = $1 AND upload_id = $2 AND expires_at > now()`, [workspaceId, uploadId]);
  if (!rows.length) throw new Error('Missing or expired upload');
  const hash = await store.hash(temporaryKey(workspaceId, uploadId));
  if (rows[0].expected_sha256 && rows[0].expected_sha256 !== hash) throw new Error('Upload digest mismatch');
  return hash;
}, {
  connection: redis(env),
  concurrency: Number(env.OPENTV_MEDIA_CONCURRENCY || 4),
  lockDuration: Number(env.OPENTV_MEDIA_LOCK_DURATION_MS || 180000),
});
worker.on('error', monitor.error);
worker.on('failed', monitor.error);
db.on('error', monitor.error);
process.once('SIGTERM', async () => {
  await worker.close();
  store.client.destroy();
  await Promise.all([db.end(), monitor.close()]);
});
