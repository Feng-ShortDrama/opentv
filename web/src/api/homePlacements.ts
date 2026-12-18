import { API_ENV, endpoints } from '../../../shared/api-environment.ts';
import { prismChannelBaseUrl } from '../../../shared/prism-templates.ts';
import type { Locale } from '../i18n/locale.ts';

const resourceId = 'f76fe5c9-8406-4024-95ed-2f512d4d11e7';
export type Placement = {
  id: string;
  start: number;
  end: number;
  label: string;
  cta: string;
  lines: string[];
};
export type HomePlacements = { banner?: Placement; modal?: Placement };

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function text(value: unknown) {
  return typeof value === 'string' && value.length <= 640 && !/[<>]/.test(value) ? value.trim() : '';
}

// Shared placements also target websites. The client accepts explicitly targeted,
// time-bounded offers only. Do not render arbitrary HTML, media or remote URLs.
function readItem(value: unknown, modal: boolean, now: number): Placement | undefined {
  const item = object(value);
  if (item.enabled !== true || !Array.isArray(item.apps) || !item.apps.includes('opentv')) return;
  const id = text(item.id);
  const start = Date.parse(text(item.startsAt));
  const end = Date.parse(text(item.endsAt));
  if (!/^[a-z0-9_-]{1,80}$/.test(id) || !(start <= now && now < end)) return;
  const label = text(modal ? item.dialogLabel : item.ariaLabel);
  const cta = text(object(item.cta).label);
  if (!label || !cta) return;
  // Standard bodyHtml provides the same localized paragraphs as the web card.
  // Only accept literal paragraph text. Never inject markup into the renderer.
  const body = typeof item.bodyHtml === 'string' ? item.bodyHtml : '';
  const lines = modal ? Array.from(body.matchAll(/<p(?:\s[^>]*)?>([^<>]+)<\/p>/gi), m => text(m[1])) : [];
  if (modal && (lines.length < 1 || lines.length > 4 || lines.some(line => !line))) return;
  return { id, start, end, label, cta, lines };
}

export function selectPlacements(content: unknown, now: number): HomePlacements {
  const first = (field: string) => {
    const { items } = object(object(content)[field]);
    if (!Array.isArray(items)) return;
    for (const value of items) {
      const result = readItem(value, field === 'modals', now);
      if (result) return result;
    }
  };
  return { banner: first('topNotices'), modal: first('modals') };
}

export async function readHomePlacements(language: Locale, signal: AbortSignal, request: (url: string, init: RequestInit) => Promise<Response>) {
  const locale = language.split('-')[0];
  const url = prismChannelBaseUrl(endpoints.prism, resourceId) + locale + '.json';
  const res = await request(url, {
    credentials: 'omit', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
  });
  if (!res.ok) return;
  const envelope = object(await res.json());
  const env = API_ENV === 'test' ? 'dev' : 'prod';
  if (envelope.resourceId !== resourceId || envelope.environment !== env ||
      envelope.channel !== 'default' || envelope.locale !== locale) return;
  return envelope.content;
}
