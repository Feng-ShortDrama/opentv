import { BRAND } from '../../../shared/brand.ts';

export const mcpZh = {
  mcpEndpoint: 'HTTP Streamable MCP 地址',
  syncRetry: '同步失败。请检查宿主配置后重新同步。',
  staleSession: 'HTTP 会话授权或地址已失效',
  httpSession: `重启 ${BRAND.displayName} 后，手动复制的 HTTP 配置会失效。请重新复制配置，或使用受管 Stdio 自动重连。`,
  httpAvailability: `使用 HTTP 时请保持 ${BRAND.displayName} 运行。`,
};

export const mcpEn = {
  mcpEndpoint: 'HTTP Streamable MCP Endpoint',
  syncRetry: 'Sync failed. Check the host configuration and try again.',
  staleSession: 'HTTP session authorization or address is stale.',
  httpSession: `Copied HTTP settings expire when ${BRAND.displayName} restarts. Copy them again or use Managed Stdio to reconnect automatically.`,
  httpAvailability: `Keep ${BRAND.displayName} open to use HTTP.`,
};
