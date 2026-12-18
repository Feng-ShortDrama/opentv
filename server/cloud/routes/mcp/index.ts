import { Hono } from 'hono';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { CloudEnv } from '../../auth/session.ts';

export function mcp() {
  return new Hono<CloudEnv>().post('/', async c => {
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const server = new McpServer({ name: 'opentv', version: '1' });
    server.registerTool('project_scope', { description: 'Show the current project and write scope' }, () => ({
      content: [{ type: 'text', text: JSON.stringify({ projectId: c.get('projectId'), canWrite: c.get('actor').writable }) }],
    }));
    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      await server.close();
    }
  });
}
