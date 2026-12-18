import { Hono } from 'hono';
import type { Pool } from 'pg';
import type { CloudEnv } from '../../auth/session.ts';

export function adapt(db: Pool) {
  return new Hono<CloudEnv>().get('/:id', async c => {
    const { rows } = await db.query(
      'SELECT run_id, source_id, status FROM tv_adapt_runs WHERE workspace_id = $1 AND run_id = $2',
      [c.get('actor').workspaceId, c.req.param('id')]);
    return rows.length ? c.json(rows[0]) : c.notFound();
  });
}
