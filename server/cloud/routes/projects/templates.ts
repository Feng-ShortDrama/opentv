import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import {
  DEFAULT_PRISM_OPENTV_RESOURCE_ID as resource, OPENTV_PRISM_PUBLIC_ORIGIN,
  mapPrismPublicationToTemplates, parsePrismTemplatePublication, prismChannelBaseUrl,
} from '../../../../shared/prism-templates.ts';
import type { WorkflowTemplate } from '../../../../shared/types.ts';
import { body, name, router, transaction } from './common.ts';
import { canvasFields } from './canvases.ts';

export const projectFields = 'project_id AS id, title, title AS name, created_at AS "createdAt"';

export async function createProject(client: PoolClient, workspace: string, member: string, title: string) {
  const { rows } = await client.query(`INSERT INTO tv_projects(workspace_id, project_id, owner_member_id, title)
    VALUES ($1, $2, $3, $4) RETURNING ${projectFields}`, [workspace, randomUUID(), member, title]);
  return rows[0];
}

export async function createCanvas(client: PoolClient, workspace: string, project: string, template?: WorkflowTemplate) {
  const graph = template ? { nodes: template.nodes, edges: template.edges, templateId: template.id } : {};
  const { rows } = await client.query(`INSERT INTO tv_canvases(workspace_id, project_id, canvas_id, graph)
    VALUES ($1, $2, $3, $4) RETURNING ${canvasFields}`, [workspace, project, randomUUID(), graph]);
  const canvas = rows[0];
  // Only trusted publication URLs survive the shared mapper. Never fetch media in the API.
  const assets = [];
  for (const [kind, url] of Object.entries({
    cover: template?.coverImageUrl, preview: template?.previewVideoUrl, bundle: template?.bundleUrl,
  })) {
    if (!url) continue;
    const assetId = canvas.id + '-' + kind;
    await client.query(`INSERT INTO tv_project_assets(workspace_id, project_id, asset_id, remote_cdn_url)
      VALUES ($1, $2, $3, $4)`, [workspace, project, assetId, url]);
    assets.push({ assetId, kind });
  }
  return { canvas, assets };
}

async function publication(request: typeof fetch) {
  const response = await request(prismChannelBaseUrl(OPENTV_PRISM_PUBLIC_ORIGIN, resource) + 'main.json', {
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok || !response.body) throw new Error('Template catalog unavailable');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 16 * 1024 * 1024) throw new Error('Template catalog too large');
    chunks.push(chunk);
  }
  return parsePrismTemplatePublication(JSON.parse(Buffer.concat(chunks).toString()), 'prod', resource);
}

export function templates(db: Pool, request = fetch) {
  const app = router();
  let cached: ReturnType<typeof publication> | undefined;
  let refreshAt = 0;
  async function catalog(locale?: string) {
    if (!cached || Date.now() >= refreshAt) {
      refreshAt = Date.now() + 300000;
      cached = publication(request).catch(error => {
        cached = undefined;
        throw error;
      });
    }
    return mapPrismPublicationToTemplates(await cached, locale);
  }

  app.get('/templates', async c => c.json({ templates: await catalog(c.req.query('locale')) }));
  app.on('POST', ['/from-template', '/:project/canvases/from-template'], async c => {
    const input = await body(c, z.object({ templateId: name, name: name.optional(), locale: name.optional() }));
    const { workspaceId, memberId } = c.get('actor');
    const template = (await catalog(input.locale)).find(t => t.id === input.templateId);
    if (!template) return c.notFound();
    const id = c.req.param('project');
    return transaction(db, async client => {
      const project = id
        ? (await client.query(`SELECT ${projectFields} FROM tv_projects
            WHERE workspace_id = $1 AND project_id = $2 FOR KEY SHARE`, [workspaceId, id])).rows[0]
        : await createProject(client, workspaceId, memberId, input.name ?? template.name);
      if (!project) return c.notFound();
      return c.json({ project, ...await createCanvas(client, workspaceId, project.id, template) }, 201);
    });
  });
  return app;
}
