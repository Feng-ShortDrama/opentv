import { randomUUID } from 'node:crypto';
import { normalizeTrackingHostId } from '../../shared/tracking-config.ts';
import { publicSkillTrackingId } from '../../shared/skill-catalog.ts';
import type { McpDeps } from './tools.ts';

export function mcpClientApp(name: unknown): string {
  if (typeof name !== 'string' || !name.trim()) return 'none';
  switch (name.trim().toLowerCase()) {
    case 'codex-cli':
    case 'codex_desktop':
    case 'codex-mcp-client': return 'codex';
    case 'claude code':
    case 'claude_code': return 'claude-code';
    case 'claude-ai': return 'claude';
    case 'visual studio code': return 'vscode';
    default: return normalizeTrackingHostId(name);
  }
}

export function reportSkillRead(matched: Parameters<typeof publicSkillTrackingId>[0], deps: McpDeps) {
  deps.tracker?.capture('skill_resource_read', {
    skill_id: publicSkillTrackingId(matched),
    transport: deps.transport ?? 'stdio',
    client_app: deps.clientApp ?? 'none',
    caller: deps.turn ? 'agent' : 'external_mcp',
  }, deps.trackingContext);
}

export function instrumentTool(deps: McpDeps, name: string): McpDeps {
  // One invocation can launch many asynchronous nodes. Never mutate shared
  // connection/turn state or take a correlation key from the tool arguments.
  const id = randomUUID();
  return {
    ...deps,
    trackingContext: {
      ...deps.trackingContext,
      actionId: deps.trackingContext?.actionId ?? id,
      tool: {
        id, name, transport: deps.transport ?? 'stdio', app: deps.clientApp ?? 'none',
        caller: deps.turn ? 'agent' : 'external_mcp',
      },
    },
  };
}
