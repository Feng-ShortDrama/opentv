import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { ProjectStore } from '../projects/store.ts';
import type { ProviderService } from '../providers/store.ts';
import type { WorkflowExecutor } from '../workflows/executor.ts';
import {
  callOpenTvMcpTool,
  listMcpToolSchemas,
  OPENTV_MCP_RESOURCE_MAP,
  OPENTV_MCP_RESOURCES,
  type McpDeps,
  type McpSessionState,
} from './tools.ts';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const SESSION_TTL_MS = 30 * 60_000;
const MAX_SESSIONS = 128;
const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;

export interface McpClientSnippet {
  id: string;
  name: string;
  format: 'json' | 'toml';
  pathHint: string;
  configText: string;
}

export interface McpClientConfigsResult {
  endpoint: string;
  stdioCommand: string;
  clients: McpClientSnippet[];
}

export function getClientConfigs(
  baseUrl: string,
  repoDir: string,
): McpClientConfigsResult {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const endpoint = `${normalizedBase}/mcp`;
  const mcpEntry = path.join(repoDir, 'mcp', 'index.ts');
  const stdioCommand = `node --experimental-strip-types ${mcpEntry}`;

  const clients: McpClientSnippet[] = [
    {
      id: 'claude-code',
      name: 'Claude Code',
      format: 'json',
      pathHint: '.mcp.json / ~/.claude.json',
      configText: JSON.stringify(
        {
          mcpServers: {
            opentv: {
              type: 'http',
              url: endpoint,
            },
          },
        },
        null,
        2,
      ),
    },
    {
      id: 'codex',
      name: 'Codex CLI',
      format: 'toml',
      pathHint: '~/.codex/config.toml',
      configText: `[mcp_servers.opentv]\nurl = "${endpoint}"\n\n# Or local stdio transport:\n# [mcp_servers.opentv]\n# command = "node"\n# args = ["--experimental-strip-types", "${mcpEntry}"]`,
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      format: 'json',
      pathHint: '~/.gemini/antigravity/mcp_config.json',
      configText: JSON.stringify(
        {
          mcpServers: {
            opentv: {
              serverUrl: endpoint,
            },
          },
        },
        null,
        2,
      ),
    },
    {
      id: 'cursor',
      name: 'Cursor',
      format: 'json',
      pathHint: '.cursor/mcp.json',
      configText: JSON.stringify(
        {
          mcpServers: {
            opentv: {
              url: endpoint,
            },
          },
        },
        null,
        2,
      ),
    },
    {
      id: 'dsh',
      name: 'DeepSeek Harness (DSH)',
      format: 'json',
      pathHint: '~/.dsh/profiles/web/cordis.patch.yml (or integrations/dsh/)',
      configText: `# 1) Install the native OpenTV DSH Cordis plugin (Sidebar + Canvas + MCP + Action Cards):
# npm run pack --prefix ${path.join(repoDir, 'integrations', 'dsh')}
# dsh plugin --profile web add ${path.join(repoDir, 'integrations', 'dsh', 'dist', 'opentv-dsh-0.1.0.tgz')}
#
# 2) Add to cordis.patch.yml:
- insert:
    - id: opentv-workspace
      name: opentv-dsh
      config:
        root: ${JSON.stringify(repoDir)}`,
    },
    {
      id: 'opencode',
      name: 'OpenCode',
      format: 'json',
      pathHint: 'opencode.json',
      configText: JSON.stringify(
        {
          mcp: {
            opentv: {
              type: 'remote',
              url: endpoint,
              enabled: true,
            },
          },
        },
        null,
        2,
      ),
    },
  ];

  return {
    endpoint,
    stdioCommand,
    clients,
  };
}

interface HttpSessionRecord {
  id: string;
  lastActiveAt: number;
  state: McpSessionState;
}

const sessions = new Map<string, HttpSessionRecord>();
const fallbackState: McpSessionState = {};

function pruneSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.lastActiveAt > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
}

function createSession(): HttpSessionRecord {
  pruneSessions();
  if (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) sessions.delete(oldestKey);
  }
  const session: HttpSessionRecord = {
    id: randomUUID(),
    lastActiveAt: Date.now(),
    state: {},
  };
  sessions.set(session.id, session);
  return session;
}

function corsHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Accept',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id',
    'Cache-Control': 'no-store',
    ...extra,
  };
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    }),
  });
}

async function handleJsonRpcMessage(
  message: any,
  deps: McpDeps,
): Promise<Record<string, unknown> | null> {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: message?.id ?? null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }

  // JSON-RPC notifications (e.g. notifications/initialized) have no id and return no payload.
  if (message.id === undefined || message.id === null) {
    return null;
  }

  const ok = (result: unknown) => ({
    jsonrpc: '2.0',
    id: message.id,
    result,
  });

  const err = (code: number, msg: string) => ({
    jsonrpc: '2.0',
    id: message.id,
    error: { code, message: msg },
  });

  switch (message.method) {
    case 'initialize': {
      const requested = message.params?.protocolVersion;
      const protocolVersion =
        typeof requested === 'string' &&
        (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
          ? requested
          : SUPPORTED_PROTOCOL_VERSIONS[0];
      return ok({
        protocolVersion,
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: {
          name: 'opentv',
          version: '0.1.0',
        },
        instructions:
          'OpenTV MCP server for local-first AI short dramas, motion comics, and infinite-canvas video workflows. Read opentv://skills/director first when orchestrating multi-shot pipelines.',
      });
    }

    case 'ping':
      return ok({});

    case 'tools/list':
      return ok({
        tools: listMcpToolSchemas(),
      });

    case 'tools/call': {
      const name = message.params?.name;
      if (typeof name !== 'string' || !name) {
        return err(-32602, 'Invalid params: tool name is required');
      }
      const args = message.params?.arguments ?? {};
      const result = await callOpenTvMcpTool(name, args, deps);
      return ok(result);
    }

    case 'resources/list':
      return ok({
        resources: OPENTV_MCP_RESOURCES.map((res) => ({
          uri: res.uri,
          name: res.name,
          title: res.title,
          description: res.description,
          mimeType: res.mimeType,
        })),
      });

    case 'resources/read': {
      const uri = message.params?.uri;
      if (typeof uri !== 'string' || !uri) {
        return err(-32602, 'Invalid params: resource uri is required');
      }
      const resource = OPENTV_MCP_RESOURCE_MAP.get(uri);
      if (!resource) {
        return err(-32602, `Resource not found: ${uri}`);
      }
      try {
        const text = await resource.read(deps);
        return ok({
          contents: [
            {
              uri: resource.uri,
              mimeType: resource.mimeType,
              text,
            },
          ],
        });
      } catch (error) {
        return err(
          -32603,
          error instanceof Error ? error.message : String(error),
        );
      }
    }

    default:
      return err(-32601, `Method not found: ${message.method}`);
  }
}

export async function handleMcpHttp(
  req: Request,
  serverDeps: {
    store: ProjectStore;
    executor: WorkflowExecutor;
    providers: ProviderService;
    agentRuntime?: unknown;
  },
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders({ Allow: 'GET, POST, DELETE, OPTIONS' }),
    });
  }

  const sessionHeader = req.headers.get('mcp-session-id')?.trim() || '';

  if (req.method === 'DELETE') {
    if (!sessionHeader || !sessions.has(sessionHeader)) {
      return new Response(null, { status: 404, headers: corsHeaders() });
    }
    sessions.delete(sessionHeader);
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  if (req.method === 'GET') {
    let session: HttpSessionRecord | undefined;
    if (sessionHeader) {
      session = sessions.get(sessionHeader);
      if (!session) {
        return jsonResponse(404, { error: 'MCP session not found' });
      }
      session.lastActiveAt = Date.now();
    }

    const encoder = new TextEncoder();
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `event: ready\ndata: ${JSON.stringify({
              sessionId: session?.id ?? null,
              transport: 'streamable-http',
            })}\n\n`,
          ),
        );
        pingTimer = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            if (pingTimer) clearInterval(pingTimer);
          }
        }, 20_000);
      },
      cancel() {
        if (pingTimer) clearInterval(pingTimer);
      },
    });

    return new Response(stream, {
      status: 200,
      headers: corsHeaders({
        'Content-Type': 'text/event-stream; charset=utf-8',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        ...(session ? { 'Mcp-Session-Id': session.id } : {}),
      }),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse(405, {
      error: 'Method not allowed; use GET, POST, or DELETE',
    });
  }

  let rawBody = '';
  try {
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.byteLength > MAX_BODY_BYTES) {
      return jsonResponse(413, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32000, message: 'MCP request body exceeds 2 MiB limit' },
      });
    }
    rawBody = buf.toString('utf8').trim();
  } catch {
    return jsonResponse(400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Failed to read request body' },
    });
  }

  let payload: unknown;
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return jsonResponse(400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
  }

  const isBatch = Array.isArray(payload);
  const messages: unknown[] = isBatch ? (payload as unknown[]) : [payload];
  if (isBatch && messages.length === 0) {
    return jsonResponse(400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    });
  }

  let session: HttpSessionRecord | undefined;
  if (sessionHeader) {
    session = sessions.get(sessionHeader);
    if (session) {
      session.lastActiveAt = Date.now();
    }
  }
  if (
    !session &&
    messages.some(
      (m: unknown) => m && typeof m === 'object' && (m as any).method === 'initialize',
    )
  ) {
    session = createSession();
  }

  const mcpDeps: McpDeps = {
    projectStore: serverDeps.store,
    executor: serverDeps.executor,
    providers: serverDeps.providers,
    state: session ? session.state : fallbackState,
  };

  const responses: Array<Record<string, unknown>> = [];
  for (const msg of messages) {
    const reply = await handleJsonRpcMessage(msg, mcpDeps);
    if (reply !== null) {
      responses.push(reply);
    }
  }

  const extraHeaders: Record<string, string> = session
    ? { 'Mcp-Session-Id': session.id }
    : {};

  if (responses.length === 0) {
    return new Response(null, {
      status: 202,
      headers: corsHeaders(extraHeaders),
    });
  }

  const resultPayload = isBatch ? responses : responses[0];
  const accept = req.headers.get('accept') || '';
  const prefersSse =
    accept.includes('text/event-stream') && !accept.includes('application/json');
  if (prefersSse) {
    return new Response(
      `event: message\ndata: ${JSON.stringify(resultPayload)}\n\n`,
      {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'text/event-stream; charset=utf-8',
          ...extraHeaders,
        }),
      },
    );
  }

  return jsonResponse(200, resultPayload, extraHeaders);
}
