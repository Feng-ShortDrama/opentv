import { randomUUID } from 'node:crypto';
import { normalizeTrackingHostId } from '../../shared/tracking-config.ts';
import { publicSkillTrackingId } from '../../shared/skill-catalog.ts';
import type { McpDeps } from './tools.ts';

export function mcpClientApp(name: unknown): string {
  if (typeof name !== 'string' || !name.trim()) return 'none';
  switch (name.trim().toLowerCase()) {
    case 'opentv-cli': return 'opentv-cli';
    case 'codex_cli_rs':
    case 'codex-cli':
    case 'codex_desktop':
    case 'codex-mcp-client': return 'codex';
    case 'claude code':
    case 'claude_code': return 'claude-code';
    case 'claude-ai': return 'claude';
    case 'cursor-vscode':
    case 'cursor-agent': return 'cursor';
    case 'dsh-mcp-client':
    case 'dsh-mcp-probe':
    case 'deepseek-harness': return 'dsh';
    case 'google-gemini-cli':
    case 'gemini-cli':
    case 'gemini': return 'gemini';
    case 'visual studio code': return 'vscode';
    default: return normalizeTrackingHostId(name);
  }
}

// HTTP clientInfo is a declared integration name, never an authorization signal.
export function toolCaller(deps: McpDeps) {
  return deps.turn ? 'agent' : deps.clientApp === 'opentv-cli' ? 'cli' : 'external_mcp';
}

function toolContext(deps: McpDeps) {
  return toolCaller(deps) === 'cli' ? { ...deps.trackingContext, surface: 'cli' as const } : deps.trackingContext;
}

export function reportSkillRead(matched: Parameters<typeof publicSkillTrackingId>[0], deps: McpDeps) {
  deps.tracker?.capture('skill_resource_read', {
    skill_id: publicSkillTrackingId(matched),
    transport: deps.transport ?? 'stdio',
    client_app: deps.clientApp ?? 'none',
    caller: toolCaller(deps),
  }, toolContext(deps));
}

export function instrumentTool(deps: McpDeps, name: string): McpDeps {
  // One invocation can launch many asynchronous nodes. Never mutate shared
  // connection/turn state or take a correlation key from the tool arguments.
  const id = randomUUID();
  return {
    ...deps,
    trackingContext: {
      ...toolContext(deps),
      actionId: deps.trackingContext?.actionId ?? id,
      tool: {
        id, name, transport: deps.transport ?? 'stdio', app: deps.clientApp ?? 'none',
        caller: toolCaller(deps),
      },
    },
  };
}
