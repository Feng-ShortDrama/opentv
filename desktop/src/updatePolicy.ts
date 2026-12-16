import { compareVersions, releaseTag } from '../../shared/desktop-version.ts';

export type UpdateChannel = 'stable' | 'test' | 'none';
const origins = new Set(['https://releases.open-design.ai', 'https://releases-cn.open-design.ai']);

export function feedUrl(channel: UpdateChannel) {
  return 'https://releases.open-design.ai/opentv/desktop/' + channel + '/';
}

// Apply the same rules to every redirect. Keep the channel boundary intact
// even when an approved CDN places it under a different path prefix.
export function trustedUpdateUrl(value: string, channel: UpdateChannel) {
  try {
    const url = new URL(value);
    const parts = url.pathname.split('/');
    return channel !== 'none' && url.protocol === 'https:' && origins.has(url.origin) && !url.username && !url.password &&
      !url.hash && !/%|\\/.test(url.pathname) && parts.includes(channel) &&
      !parts.includes(channel === 'stable' ? 'test' : 'stable');
  } catch {
    return false;
  }
}

export function validPayload(url: unknown, version: string, platform: NodeJS.Platform, arch = process.arch) {
  if (typeof url !== 'string' || !url.startsWith(version + '/')) return false;
  const name = url.slice(version.length + 1);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,239}$/.test(name) || name.includes('..')) return false;
  if (name.startsWith('OpenTV-') && version !== '0.1.0') return false;
  if (platform === 'win32') return name.endsWith('-win-' + arch + '-setup.exe');
  // The same manifest serves both architectures. MacUpdater selects the
  // native ZIP, including when running the x64 build under Rosetta.
  return platform === 'darwin' && /-mac-(arm64|x64)\.(zip|dmg)$/.test(name);
}

export function requiresUpdate(current: string, offered: string, floor: unknown) {
  return typeof floor === 'string' && floor.length <= 64 &&
    /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*)?$/.test(floor) &&
    releaseTag.test(current) && releaseTag.test(offered) &&
    compareVersions(floor, offered) <= 0 && compareVersions(current, floor) < 0;
}

// An unreachable sidecar cannot confirm it is safe to restart.
export async function idleForUpdate(origin: string) {
  try {
    const response = await fetch(origin + '/api/update-readiness', {
      signal: AbortSignal.timeout(3000), redirect: 'error', cache: 'no-store',
    });
    return response.ok && (await response.json() as { idle?: boolean }).idle === true;
  } catch {
    return false;
  }
}
