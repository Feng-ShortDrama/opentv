import type { TestContext } from 'node:test';
import type { InlineConfig } from 'vite';

export async function createTestViteModuleLoader(
  t: TestContext,
  options: Pick<InlineConfig, 'configFile' | 'define'> = {},
) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: 'web/vite.config.ts',
    ...options,
    // Vite 6 starts a standalone socket in middleware mode even with HMR off.
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  return vite;
}
