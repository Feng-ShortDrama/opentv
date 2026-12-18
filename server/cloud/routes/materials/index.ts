import { Hono } from 'hono';
import type { Pool } from 'pg';
import type { CloudEnv } from '../../auth/session.ts';

export function materials(db: Pool) {
  return new Hono<CloudEnv>().get('/:id', async c => {
    const { rows } = await db.query(
      'SELECT material_id, name, blob_sha256 FROM tv_materials WHERE workspace_id = $1 AND material_id = $2',
      [c.get('actor').workspaceId, c.req.param('id')]);
    return rows.length ? c.json(rows[0]) : c.notFound();
  });
}
