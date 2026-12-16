import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  createDefaultMcpDeps,
  createOpenTvMcpServer,
} from '../server/mcp/tools.ts';
import { cancelPendingLogin, getCachedAccountUserId } from '../server/providers/opendesign.ts';
import { loadLocalEnvOnce } from '../server/providers/store.ts';
import { OpenTvTracker } from '../server/tracking.ts';
import { startTurnBridge, studioTurnEndpoint } from './turn-bridge.ts';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '..');

async function main(): Promise<void> {
  const endpoint = studioTurnEndpoint(process.env.OPENTV_MCP_URL);
  if (endpoint) return startTurnBridge(endpoint);

  loadLocalEnvOnce(REPO_ROOT);
  const baseDeps = createDefaultMcpDeps({ transport: 'stdio' });
  const tracker = new OpenTvTracker({
    configFilePath: baseDeps.providers.configPath,
    configDir: path.dirname(baseDeps.providers.configPath),
    sdkName: 'tracert-mcp-stdio',
    getUserId: getCachedAccountUserId,
  });
  const deps = { ...baseDeps, tracker };
  const server = createOpenTvMcpServer(deps);
  const transport = new StdioServerTransport();

  const shutdown = async () => {
    cancelPendingLogin();
    try {
      await server.close();
    } catch {
      // Ignore close errors on exit
    }
    await tracker.shutdown(3000);
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  await server.connect(transport);
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  process.stderr.write(`[opentv-mcp] fatal error: ${message}\n`);
  process.exit(1);
});
