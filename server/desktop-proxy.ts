import http from 'node:http';
import { installDesktopExtraCa } from './desktop-extra-ca.ts';

const keys = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'] as const;

// Bundled Node wires both http(s) and fetch through this API. Restoring
// first also resets protocols that disappear from the next snapshot.
export function installDesktopNetwork(parent: NodeJS.Process) {
  installDesktopExtraCa();
  const { env } = parent;
  if (!parent.connected || env.OPENTV_DESKTOP_APP !== '1' || env.OPENTV_NO_SYSTEM_PROXY === '1') return;
  if (env.OPENTV_INSTALL_ENV_PROXY === '1') {
    delete env.OPENTV_INSTALL_ENV_PROXY;
    env.NODE_USE_ENV_PROXY = '1';
  }
  const { setGlobalProxyFromEnv } = http as typeof http & {
    setGlobalProxyFromEnv?: (env: NodeJS.ProcessEnv) => () => void;
  };
  const install = () => env.NODE_USE_ENV_PROXY === '1' ? setGlobalProxyFromEnv?.(env) : undefined;
  let restore = install();
  parent.on('message', message => {
    if (!message || typeof message !== 'object' || !('type' in message) || message.type !== 'opentv:proxy') return;
    const next = message as NodeJS.ProcessEnv;
    if (!next.NO_PROXY || keys.every(key => env[key] === next[key])) return;
    restore?.();
    for (const key of keys) {
      const value = next[key];
      for (const name of parent.platform === 'win32' ? [key] : [key, key.toLowerCase()]) {
        if (value === undefined) delete env[name];
        else env[name] = value;
      }
    }
    restore = install();
  });
  parent.send?.({ type: 'opentv:proxy-ready' }, () => {});
}
