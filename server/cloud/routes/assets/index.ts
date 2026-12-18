import { Hono } from 'hono';
import type { Pool } from 'pg';
import type { CloudEnv } from '../../auth/session.ts';
import { blobKey, type Storage } from '../../storage/index.ts';

export function assets(db: Pool, storage: Storage) {
  // Hono dispatches HEAD through GET. Branch before signing or redirecting.
  return new Hono<CloudEnv>().get('/:project/:asset', async c => {
    const { workspaceId } = c.get('actor');
    const { rows } = await db.query(`SELECT blob_sha256 FROM tv_project_assets
      WHERE workspace_id = $1 AND project_id = $2 AND asset_id = $3`,
      [workspaceId, c.req.param('project'), c.req.param('asset')]);
    if (!rows[0]?.blob_sha256) return c.body(null, 404);
    const key = blobKey(workspaceId, rows[0].blob_sha256);
    if (c.req.method === 'HEAD') return c.body(null, await storage.exists(key) ? 200 : 404);
    return c.redirect(await storage.signGet(key));
  });
}
