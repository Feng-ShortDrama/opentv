import { fetchPublicGoCatalog } from './providers/opendesign.ts';

// Public catalog only. Never use these display prices for settlement.
export function parseGoPricing(html: string) {
  const models = html.split('<article class="model-row"').slice(1).map(block => {
    const row = block.split('</article>')[0];
    const attr = (key: string) => row.match(new RegExp('data-' + key + '="([^"]+)"'))?.[1] ?? '';
    const slug = attr('card-href').split('/')[2];
    const name = attr('name');
    const type = attr('type');
    const provider = attr('provider-name');
    const icon = new URL(row.match(/model-favicon" src="([^"]+)/)?.[1] ?? '', 'https://go.open-design.ai');
    const text = row.split('class="model-row-meta">')[1]?.replace(/<s [^>]*>.*?<\/s>/g, '').replace(/<[^>]*>/g, '');
    const io = text?.match(/(\$[\d.]+)\/M in·(\$[\d.]+)\/M out/);
    const price = row.match(/class="price-plain">([^<]+)/)?.[1];
    if (!slug || !name || !provider || (type === 'llm' ? !io : !price)) throw Error('Incomplete pricing row: ' + name);
    return { slug, name, type, provider, icon: ['https://go.open-design.ai','https://r.open-design.ai'].includes(icon.origin) ? icon.href : '',
      price: price ?? '', input: io?.[1] ?? '', output: io?.[2] ?? '' };
  });
  if (new Set(models.map(m => m.slug)).size !== models.length ||
      !['video','image','audio','3d','llm'].every(type => models.some(m => m.type === type))) {
    throw Error('Invalid Go catalog');
  }
  return models;
}

let cache: { expires: number; rows: ReturnType<typeof parseGoPricing> } | undefined;
let pending: Promise<ReturnType<typeof parseGoPricing>> | undefined;
export async function goPricing() {
  if (cache && cache.expires > Date.now()) return cache.rows;
  pending ??= fetchPublicGoCatalog()
    .then(html => {
      const rows = parseGoPricing(html);
      cache = { rows, expires: Date.now() + 3600000 };
      return rows;
    }).catch(() => {
      // Bound retries even when the first request fails and only the bundled catalog is available.
      cache = { rows: cache?.rows ?? [], expires: Date.now() + 60_000 };
      return cache.rows;
    }).finally(() => { pending = undefined; });
  return pending;
}
