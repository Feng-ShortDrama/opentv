import { Hono, type Context } from 'hono';
import type { Pool } from 'pg';
import type { CloudEnv } from '../../auth/session.ts';

export function interactive(db: Pool, origin: string) {
  return new Hono<CloudEnv>().post('/:story/releases', async c => {
    const { rows } = await db.query(`INSERT INTO tv_interactive_releases(workspace_id, story_id, snapshot)
      SELECT workspace_id, story_id, draft FROM tv_interactive_stories
      WHERE workspace_id = $1 AND story_id = $2 RETURNING release_id`,
      [c.get('actor').workspaceId, c.req.param('story')]);
    return rows.length ? c.json({ url: origin + '/r/' + rows[0].release_id }, 201) : c.notFound();
  });
}

export async function preview(c: Context<CloudEnv>, db: Pool) {
  const id = /^\/r\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(c.req.path)?.[1];
  if (!id || c.req.method !== 'GET' || c.req.header('cookie') || c.req.header('authorization')) return c.notFound();
  const { rows } = await db.query(`SELECT snapshot FROM tv_interactive_releases
    WHERE release_id = $1::uuid AND revoked_at IS NULL`, [id]);
  c.header('Content-Security-Policy', "default-src 'none'; sandbox");
  c.header('X-Content-Type-Options', 'nosniff');
  return rows.length ? c.json(rows[0].snapshot) : c.notFound();
}
