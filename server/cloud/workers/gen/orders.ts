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
    UPDATE tv_video_orders SET task_id = COALESCE($2, task_id), status = $3
    WHERE idempotency_key = $1 AND status = $4 RETURNING workspace_id, job_id
  )
  UPDATE tv_jobs j SET status = CASE WHEN $3 = 'queued' THEN 'running' ELSE $3 END
    FROM changed c WHERE j.workspace_id = c.workspace_id AND j.job_id = c.job_id
      AND (j.status IN ('queued','submitting','running') OR
        (j.status = 'cancelling' AND $3 IN ('succeeded','failed','cancelled')))`,
    [order.idempotency_key, taskId, state, order.status]);
}

async function persistTaskIdWhileCancelling(db: Pool, order: Order, taskId: string) {
  await db.query(
    `UPDATE tv_video_orders SET task_id = $2
     WHERE idempotency_key = $1 AND status = 'cancelling' AND task_id IS NULL`,
    [order.idempotency_key, taskId],
  );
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
  if (order.status === 'cancelling' && ['queued', 'running'].includes(state)) {
    // Always preserve recovered task_id so downstream cancellation can reach AMR.
    if (!order.task_id) await persistTaskIdWhileCancelling(db, order, task_id);
    return;
  }
  await updateOrder(db, order, state, task_id);
}

function parseRetryAfterSeconds(header: string | null): number {
  if (!header) return 30;
  const parsed = Number(header);
  if (Number.isFinite(parsed) && parsed > 0) return Math.min(300, Math.max(5, Math.ceil(parsed)));
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) {
    const delta = Math.ceil((dateMs - Date.now()) / 1000);
    if (delta > 0) return Math.min(300, Math.max(5, delta));
  }
  return 30;
}

export interface Submission {
  workspaceId: string;
  jobId: string;
  orderSeq: string;
  body: string;
  batchId?: string;
  quoteId?: string;
  executionId?: string;
  authUserId?: string;
  retryReason?: 'user_confirmed_regenerate';
}

export interface SubmitOutcome {
  submitted: boolean;
  deduplicated?: boolean;
  rejected?: 'quote_invalid' | 'membership_revoked' | 'upstream_rejected';
  retryAfterSec?: number;
}

export async function submitVideo(db: Pool, amr: Amr, input: Submission): Promise<SubmitOutcome> {
  const { workspaceId, jobId, orderSeq, body, batchId, quoteId, executionId, authUserId, retryReason } = input;
  const bodySha = digest(body);

  // Pre-dispatch quote & live membership gate when bound to an executionId / quoteId.
  if (executionId || quoteId) {
    const quoteRes = await db.query<{
      auth_user_id: string | null;
      input_fingerprint: string | null;
      member_id: string;
    }>(
      `SELECT auth_user_id, input_fingerprint, member_id FROM tv_quote_confirmations
       WHERE workspace_id = $1
         AND ($2::text IS NULL OR execution_id = $2)
         AND ($3::text IS NULL OR quote_id = $3)
         AND revoked_at IS NULL AND expires_at > now()`,
      [workspaceId, executionId ?? null, quoteId ?? null],
    );
    const quote = quoteRes.rows[0];
    if (!quote || (quote.input_fingerprint && quote.input_fingerprint !== bodySha)) {
      await db.query(
        `UPDATE tv_jobs SET status = 'failed' WHERE workspace_id = $1 AND job_id = $2 AND status IN ('queued','submitting')`,
        [workspaceId, jobId],
      );
      return { submitted: false, rejected: 'quote_invalid' };
    }
    const verifyUser = authUserId ?? quote.auth_user_id;
    if (verifyUser) {
      const liveActor = await amr.membership(verifyUser, workspaceId);
      if (!liveActor || !liveActor.writable || liveActor.memberId !== quote.member_id) {
        await db.query(
          `UPDATE tv_jobs SET status = 'failed' WHERE workspace_id = $1 AND job_id = $2 AND status IN ('queued','submitting')`,
          [workspaceId, jobId],
        );
        return { submitted: false, rejected: 'membership_revoked' };
      }
    }
  } else if (authUserId) {
    const liveActor = await amr.membership(authUserId, workspaceId);
    if (!liveActor || !liveActor.writable) {
      await db.query(
        `UPDATE tv_jobs SET status = 'failed' WHERE workspace_id = $1 AND job_id = $2 AND status IN ('queued','submitting')`,
        [workspaceId, jobId],
      );
      return { submitted: false, rejected: 'membership_revoked' };
    }
  }

  const key = digest(JSON.stringify([workspaceId, jobId, orderSeq]));
  const result = await db.query<Order>(`
    WITH inserted AS (
      INSERT INTO tv_video_orders(
        workspace_id, job_id, project_id, canvas_id, node_id, order_seq,
        idempotency_key, request_body_sha256, batch_id, quote_id, execution_id, retry_reason
      )
      SELECT j.workspace_id, j.job_id, r.project_id, r.canvas_id, j.node_id, $3,
             $4, $5, $6, $7, $8, $9
      FROM tv_jobs j
      JOIN tv_dag_runs r ON r.workspace_id = j.workspace_id AND r.run_id = j.run_id
      WHERE j.workspace_id = $1 AND j.job_id = $2 AND j.status IN ('queued','submitting')
      ON CONFLICT DO NOTHING RETURNING *
    )
    SELECT i.*, i.workspace_id AS "workspaceId", j.amr_workspace_member_id AS "memberId", j.amr_workspace_role AS role
    FROM inserted i JOIN tv_jobs j USING (workspace_id, job_id)`,
    [workspaceId, jobId, orderSeq, key, bodySha, batchId ?? null, quoteId ?? null, executionId ?? null, retryReason ?? null]);
  const order = result.rows[0];
  if (!order) return { submitted: false, deduplicated: true };

  const response = await amr.submit(order, key, body);
  if (response.status === 429) {
    const retryAfterSec = parseRetryAfterSeconds(response.headers.get('retry-after'));
    await response.body?.cancel();
    // Explicit 429 means AMR did not accept or charge the request: release the submitting order
    // while keeping tv_jobs queued so the worker can delay and retry cleanly.
    await db.query(
      `UPDATE tv_video_orders SET status = 'failed'
       WHERE idempotency_key = $1 AND status = 'submitting'`,
      [order.idempotency_key],
    );
    return { submitted: false, retryAfterSec };
  }
  if ([400, 401, 402, 403, 422].includes(response.status)) {
    await response.body?.cancel();
    await updateOrder(db, order, 'failed', null);
    return { submitted: false, rejected: 'upstream_rejected' };
  }
  await persist(db, order, response);
  return { submitted: true };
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
