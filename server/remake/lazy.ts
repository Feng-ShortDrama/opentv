import { Hono } from 'hono';
import type { RegisterRemakeRoutesOptions } from './routes.ts';

// One service pair per server, shared by Studio and MCP even on concurrent first requests.
export function lazyRemake(options: RegisterRemakeRoutesOptions) {
  async function create() {
    const [{ registerRemakeRoutes }, { RemakeService }, { AdaptService }] = await Promise.all([
      import('./routes.ts'), import('./service.ts'), import('./adapt.ts'),
    ]);
    const { store, providers, tracker } = options;
    const remakeService = new RemakeService(store, providers, tracker);
    const adaptService = new AdaptService(store, providers, remakeService, { tracker });
    const app = new Hono();
    registerRemakeRoutes(app, { ...options, remakeService, adaptService });
    return { app, adaptService };
  }
  let services: ReturnType<typeof create> | undefined;
  return () => services ??= create().catch(error => {
    services = undefined;
    throw error;
  });
}
