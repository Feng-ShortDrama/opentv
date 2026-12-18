import type { Pool } from 'pg';
import { digest, type Amr, type Attribution } from '../../auth/amr.ts';

interface Order extends Attribution {
  idempotency_key: string;
  request_body_sha256: string;
  task_id: string | null;
  status: string;
}

async function updateOrder(db: Pool, order: Order, state: string, taskId: string | null) {
  await db.query(`WITH changed AS (
    UPDATE tv_video_orders SET task_id = $2, status = $3
    WHERE idempotency_key = $1 AND status = $4 RETURNING workspace_id, job_id
  )
  UPDATE tv_jobs j SET status = CASE WHEN $3 = 'queued' THEN 'running' ELSE $3 END
    FROM changed c WHERE j.workspace_id = c.workspace_id AND j.job_id = c.job_id
      AND (j.status IN ('queued','submitting','running') OR
        (j.status = 'cancelling' AND $3 IN ('succeeded','failed','cancelled')))`,
    [order.idempotency_key, taskId, state, order.status]);
}

async function persist(db: Pool, order: Order, response: Response) {
  if (!response.ok) {
    await response.body?.cancel();
    // An absent receipt is not proof that the provider didn't charge. Never resubmit.
    return;
  }
  const { task_id, status } = await response.json();
  if (typeof task_id !== 'string' || !task_id || (order.task_id && order.task_id !== task_id)) return;
  const state = status === 'expired' ? 'failed' : status;
  if (!['queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(state)) return;
  if (order.status === 'cancelling' && ['queued', 'running'].includes(state)) return;
  await updateOrder(db, order, state, task_id);
}

export interface Submission {
  workspaceId: string;
  jobId: string;
  orderSeq: string;
  body: string;
}

export async function submitVideo(db: Pool, amr: Amr, input: Submission) {
  const { workspaceId, jobId, orderSeq, body } = input;
  const key = digest(JSON.stringify([workspaceId, jobId, orderSeq]));
  const result = await db.query<Order>(`
    WITH inserted AS (
      INSERT INTO tv_video_orders(workspace_id, job_id, order_seq, idempotency_key, request_body_sha256)
      SELECT workspace_id, job_id, $3, $4, $5 FROM tv_jobs
      WHERE workspace_id = $1 AND job_id = $2 AND status IN ('queued','submitting')
      ON CONFLICT DO NOTHING RETURNING *
    )
    SELECT i.*, i.workspace_id AS "workspaceId", j.amr_workspace_member_id AS "memberId", j.amr_workspace_role AS role
    FROM inserted i JOIN tv_jobs j USING (workspace_id, job_id)`,
    [workspaceId, jobId, orderSeq, key, digest(body)]);
  const order = result.rows[0];
  if (!order) return;
  const response = await amr.submit(order, key, body);
  if ([400, 401, 402, 403, 422].includes(response.status)) {
    await response.body?.cancel();
    await updateOrder(db, order, 'failed', null);
    return;
  }
  await persist(db, order, response);
}

export async function inspectDue(db: Pool, amr: Amr) {
  // Advance the lease atomically, then release row locks before the network round trip.
  const { rows } = await db.query<Order>(`
    WITH due AS (
      SELECT idempotency_key FROM tv_video_orders
      WHERE status IN ('submitting','queued','running','cancelling') AND inspect_at <= now()
      ORDER BY inspect_at LIMIT 8 FOR UPDATE SKIP LOCKED
    )
    UPDATE tv_video_orders o SET inspect_at = now() + interval '30 seconds'
    FROM due, tv_jobs j WHERE o.idempotency_key = due.idempotency_key
      AND j.workspace_id = o.workspace_id AND j.job_id = o.job_id
    RETURNING o.*, o.workspace_id AS "workspaceId", j.amr_workspace_member_id AS "memberId",
      j.amr_workspace_role AS role`);
  const results = await Promise.allSettled(rows.map(async order => {
    const response = order.task_id
      ? await amr.inspect(order, order.task_id)
      : await amr.receipt(order, order.idempotency_key, order.request_body_sha256);
    await persist(db, order, response);
  }));
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return rows.length;
}
