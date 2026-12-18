import { Hono } from 'hono';
import type { Pool } from 'pg';
import type { CloudEnv } from '../../auth/session.ts';
import { readCanvas } from '../../db/index.ts';

export function projects(db: Pool) {
  return new Hono<CloudEnv>().get('/:project/canvases/:canvas', async c => {
    const canvas = await readCanvas(db, c.get('actor').workspaceId, c.req.param('project'), c.req.param('canvas'));
    return canvas ? c.json(canvas) : c.notFound();
  });
}
