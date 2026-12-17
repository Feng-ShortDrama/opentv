import { Hono, type Context } from 'hono';
import { standaloneApiPrefix } from '../shared/api-prefix.ts';
import type { ProviderService } from './providers/store.ts';

export function mountLazyVoice(app: Hono, providers: ProviderService) {
  const prefix = standaloneApiPrefix + '/voice-companion';
  async function load() {
    const [{ voiceCompanionRoutes }, { stopLocalModelProcesses }] = await Promise.all([
      import('./voice-companion.ts'), import('./local-models.ts'),
    ]);
    const routes = new Hono().route(prefix, voiceCompanionRoutes(providers));
    routes.onError(error => { throw error; });
    return { routes, stopLocalModelProcesses };
  }
  let pending: ReturnType<typeof load> | undefined;
  const dispatch = async (c: Context) => {
    pending ??= load().catch(error => {
      pending = undefined;
      throw error;
    });
    return (await pending).routes.fetch(c.req.raw, c.env);
  };
  app.all(prefix + '/*', dispatch);
  // guardApiRequests checks the last registered pattern before dispatch.
  app.post(prefix + '/transcribe', dispatch);
  return async () => {
    if (pending) await (await pending).stopLocalModelProcesses();
  };
}
