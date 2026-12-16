import { createHash } from 'node:crypto';
import { endpoints } from '../shared/api-environment.ts';

// Hash only the build's theme bootstrap, before inserting runtime data or rewriting URLs.
export function rendererPolicy(template: string, collector?: string | null): string {
  const boot = /<script data-otv-theme-boot>([\s\S]*?)<\/script>/.exec(template)?.[1];
  const hash = boot && createHash('sha256').update(boot.replace(/\r\n?/g, '\n')).digest('base64');
  const assets = [endpoints.prism, endpoints.releases, 'https://images.unsplash.com'].filter(Boolean).join(' ');
  const connections = new Set([assets, 'https://api.github.com']);
  if (collector && URL.canParse(collector)) {
    const url = new URL(collector);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
      connections.add(url.origin);
    }
  }
  return [
    "default-src 'self'",
    "script-src 'self'" + (hash ? " 'sha256-" + hash + "'" : ''),
    "style-src 'self' 'unsafe-inline'", // React layout and theme styles
    "font-src 'self' data:",
    "img-src 'self' blob: data: " + assets,
    "media-src 'self' blob: data: " + assets,
    "connect-src 'self' blob: data: " + [...connections].join(' '),
    "worker-src 'self' blob:",
    "object-src 'none'", "frame-src 'none'", "frame-ancestors 'none'",
    "base-uri 'none'", "form-action 'self'",
  ].join('; ');
}
