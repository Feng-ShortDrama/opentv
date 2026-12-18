import { Worker } from 'bullmq';
import { Pool } from 'pg';
import { amr } from '../../auth/amr.ts';
import { metrics } from '../../metrics.ts';
import { redis, runtime } from '../../runtime.ts';
import { inspectDue, submitVideo, type Submission } from './orders.ts';

const { env, connectionString } = runtime(process);
const db = new Pool({ connectionString });
const api = amr(env);
const monitor = metrics(env);
const worker = new Worker<Submission>('tv-worker-gen', job => submitVideo(db, api, job.data), { connection: redis(env) });
worker.on('error', monitor.error);
worker.on('failed', monitor.error);
db.on('error', monitor.error);
let inspection: Promise<number | void> | undefined;
const timer = setInterval(() => {
  if (inspection) return;
  inspection = inspectDue(db, api).catch(monitor.error).finally(() => { inspection = undefined; });
}, 30000);
process.once('SIGTERM', async () => {
  clearInterval(timer);
  await Promise.all([worker.close(), inspection]);
  await Promise.all([db.end(), monitor.close()]);
});
