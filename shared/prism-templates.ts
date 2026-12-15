import type {
  AspectRatio,
  CanvasEdge,
  CanvasNode,
  ProjectMetadata,
  WorkflowTemplate,
  WorkflowTemplateCategory,
  WorkflowTemplateLocalization,
} from './types.ts';

export const DEFAULT_PRISM_OPENTV_RESOURCE_ID = '59e8f943-a7b5-4279-a93e-63230b575004';
export const OPENTV_PRISM_PAGE_ID = 'templates.opentv';
export const OPENTV_R2_PUBLIC_ORIGIN = 'https://releases.open-design.ai';
export const OPENTV_R2_BUNDLE_PREFIX = 'open-tv/templates/objects/';
export const OPENTV_R2_MEDIA_PREFIX = 'open-tv/templates/media/';
export const MAX_TEMPLATE_BUNDLE_BYTES = 50 * 1024 * 1024;

export const TEMPLATE_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,100}$/i;
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;
export const UUID_PATTERN = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export type PrismEnvironment = 'prod' | 'dev';

export interface TemplateBundleLock {
  sha256: string;
  bytes: number;
  url?: string;
  coverSha256?: string;
  coverUrl?: string;
  previewVideoSha256?: string;
  previewVideoUrl?: string;
}

export interface TemplateDownloadIndex {
  schemaVersion: 1;
  templates: Record<string, TemplateBundleLock>;
}

export interface PrismTemplateRawCard {
  id: string;
  isVisible?: boolean;
  name: string;
  summary: string;
  badge?: string;
  category: WorkflowTemplateCategory;
  kind?: ProjectMetadata['kind'];
  aspectRatio: AspectRatio;
  author?: string;
  estCost?: string;
  nodeCount?: number;
  canvasCount?: number;
  tags?: string[];
  coverImageUrl?: string;
  previewVideoUrl?: string;
  posterGradient?: string;
  posterAccent?: string;
  posterTag?: string;
  source?: string;
  bundleUrl?: string;
  bundleSha256?: string;
  bundleBytes?: number;
  creationPrompt?: string;
  workflow?: {
    nodes?: CanvasNode[];
    edges?: CanvasEdge[];
  };
  seo?: {
    title?: string;
    description?: string;
    keywords?: string;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface PrismTemplatePage {
  pageId: string;
  templates: PrismTemplateRawCard[];
}

export interface PrismTemplateManifestDoc {
  manifestVersion?: string;
  resourceId: string;
  environment: string;
  channel: string;
  publicationId: string;
  generation?: number;
  versionId?: string;
  version?: string | null;
  schemaId?: string;
  defaultLocale?: string;
  mainUrl?: string;
}

export interface PrismTemplatePublicationDoc {
  mainVersion?: string;
  resourceId: string;
  environment: string;
  channel: string;
  publicationId: string;
  generation?: number;
  versionId?: string;
  version?: string | null;
  schemaId?: string;
  defaultLocale: string;
  content: Record<string, PrismTemplatePage>;
}

export function prismPublicOrigin(environment: PrismEnvironment): string {
  return environment === 'dev' ? 'https://r.powerformer.net' : 'https://r.open-design.ai';
}

export function prismChannelBaseUrl(environment: PrismEnvironment, resourceId: string): string {
  return `${prismPublicOrigin(environment)}/resources/${encodeURIComponent(resourceId)}/channels/default/`;
}

export function prismManifestUrl(environment: PrismEnvironment, resourceId: string): string {
  return `${prismChannelBaseUrl(environment, resourceId)}manifest.json`;
}

export function prismMainUrl(environment: PrismEnvironment, resourceId: string): string {
  return `${prismChannelBaseUrl(environment, resourceId)}main.json`;
}

export function r2TemplateBundleUrl(sha256: string, origin = OPENTV_R2_PUBLIC_ORIGIN): string {
  if (!SHA256_PATTERN.test(sha256)) {
    throw new Error(`Invalid template bundle SHA-256: ${sha256}`);
  }
  return `${origin.replace(/\/+$/, '')}/${OPENTV_R2_BUNDLE_PREFIX}${sha256}.zip`;
}

export function allowedTemplateMediaOrigins(
  environment: PrismEnvironment,
  extraOrigins: string[] = [],
): Set<string> {
  const origins = new Set<string>([
    OPENTV_R2_PUBLIC_ORIGIN,
    prismPublicOrigin('prod'),
  ]);
  if (environment === 'dev') {
    origins.add(prismPublicOrigin('dev'));
  }
  for (const raw of extraOrigins) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'))) {
        origins.add(parsed.origin);
      }
    } catch {
      // ignore invalid extra origin
    }
  }
  return origins;
}

export function isTrustedHttpsUrl(rawUrl: unknown, allowedOrigins: Set<string>): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  return allowedOrigins.has(parsed.origin);
}

const VALID_CATEGORIES = new Set<WorkflowTemplateCategory>([
  'short-drama',
  'comic-drama',
  'lipsync',
  'commercial',
  '3d-stage',
  'mv',
  'custom',
]);

const VALID_ASPECT_RATIOS = new Set<AspectRatio>(['9:16', '16:9', '1:1', '4:3', '3:4']);

export function parsePrismTemplatePublication(
  raw: unknown,
  expectedEnvironment: PrismEnvironment,
  expectedResourceId: string,
): PrismTemplatePublicationDoc {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Prism template publication must be an object');
  }
  const pub = raw as Partial<PrismTemplatePublicationDoc>;
  if (
    pub.resourceId !== expectedResourceId ||
    pub.environment !== expectedEnvironment ||
    pub.channel !== 'default' ||
    typeof pub.publicationId !== 'string' ||
    !pub.publicationId.trim() ||
    !pub.content ||
    typeof pub.content !== 'object'
  ) {
    throw new Error('Invalid Prism template publication metadata');
  }
  for (const [locale, page] of Object.entries(pub.content)) {
    if (!page || page.pageId !== OPENTV_PRISM_PAGE_ID || !Array.isArray(page.templates)) {
      throw new Error(`Invalid Prism template page for locale ${locale}`);
    }
  }
  const defaultLocale =
    typeof pub.defaultLocale === 'string' && pub.content[pub.defaultLocale]
      ? pub.defaultLocale
      : Object.keys(pub.content)[0];
  if (!defaultLocale || !pub.content[defaultLocale]) {
    throw new Error('Prism template publication has no locales');
  }
  return {
    ...pub,
    defaultLocale,
    content: pub.content,
  } as PrismTemplatePublicationDoc;
}

export function mapPrismPublicationToTemplates(
  pub: PrismTemplatePublicationDoc,
  preferredLocale = 'zh-CN',
  extraOrigins: string[] = [],
): WorkflowTemplate[] {
  const env: PrismEnvironment = pub.environment === 'dev' ? 'dev' : 'prod';
  const trustedOrigins = allowedTemplateMediaOrigins(env, extraOrigins);

  const locales = Object.keys(pub.content);
  const primaryLocale =
    locales.find((l) => l.toLowerCase() === preferredLocale.toLowerCase()) ??
    locales.find((l) => l.toLowerCase() === pub.defaultLocale.toLowerCase()) ??
    locales[0];
  if (!primaryLocale) return [];

  const byId = new Map<string, Map<string, PrismTemplateRawCard>>();
  const orderedIds: string[] = [];

  for (const card of pub.content[primaryLocale].templates) {
    if (!card || typeof card.id !== 'string' || !TEMPLATE_SLUG_PATTERN.test(card.id)) continue;
    if (!orderedIds.includes(card.id)) orderedIds.push(card.id);
  }
  for (const [locale, page] of Object.entries(pub.content)) {
    for (const card of page.templates) {
      if (!card || typeof card.id !== 'string' || !TEMPLATE_SLUG_PATTERN.test(card.id)) continue;
      const rows = byId.get(card.id) ?? new Map<string, PrismTemplateRawCard>();
      rows.set(locale, card);
      byId.set(card.id, rows);
    }
  }

  const results: WorkflowTemplate[] = [];
  for (const id of orderedIds) {
    const rows = byId.get(id);
    const primary = rows?.get(primaryLocale) ?? rows?.get(pub.defaultLocale);
    if (!primary || primary.isVisible === false) continue;
    if (typeof primary.name !== 'string' || !primary.name.trim()) continue;

    const category: WorkflowTemplateCategory = VALID_CATEGORIES.has(primary.category)
      ? primary.category
      : 'short-drama';
    const aspectRatio: AspectRatio = VALID_ASPECT_RATIOS.has(primary.aspectRatio)
      ? primary.aspectRatio
      : '9:16';

    const i18n: Record<string, WorkflowTemplateLocalization> = {};
    if (rows) {
      for (const [loc, row] of rows) {
        if (row.isVisible === false) continue;
        i18n[loc] = {
          name: row.name,
          description: row.summary,
          ...(row.badge ? { badge: row.badge } : {}),
          ...(row.posterTag ? { posterTag: row.posterTag } : {}),
        };
      }
    }

    const nodes = Array.isArray(primary.workflow?.nodes) ? primary.workflow.nodes : [];
    const edges = Array.isArray(primary.workflow?.edges) ? primary.workflow.edges : [];

    const bundleSha256 =
      typeof primary.bundleSha256 === 'string' && SHA256_PATTERN.test(primary.bundleSha256)
        ? primary.bundleSha256
        : undefined;
    const bundleBytes =
      typeof primary.bundleBytes === 'number' &&
      Number.isSafeInteger(primary.bundleBytes) &&
      primary.bundleBytes > 0 &&
      primary.bundleBytes <= MAX_TEMPLATE_BUNDLE_BYTES
        ? primary.bundleBytes
        : undefined;
    const bundleUrl =
      isTrustedHttpsUrl(primary.bundleUrl, trustedOrigins)
        ? primary.bundleUrl
        : bundleSha256
          ? r2TemplateBundleUrl(bundleSha256)
          : undefined;

    const coverImageUrl = isTrustedHttpsUrl(primary.coverImageUrl, trustedOrigins)
      ? primary.coverImageUrl
      : undefined;
    const previewVideoUrl = isTrustedHttpsUrl(primary.previewVideoUrl, trustedOrigins)
      ? primary.previewVideoUrl
      : undefined;

    results.push({
      id,
      name: primary.name.trim(),
      description: (primary.summary ?? '').trim(),
      category,
      kind: primary.kind,
      aspectRatio,
      tags: Array.isArray(primary.tags)
        ? [...new Set(primary.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0))]
        : [],
      builtin: true,
      source: 'prism',
      author: primary.author || 'OpenTV',
      badge: primary.badge,
      estCost: primary.estCost,
      nodeCount: primary.nodeCount ?? nodes.length,
      canvasCount: primary.canvasCount ?? 1,
      coverImageUrl,
      previewVideoUrl,
      posterGradient: primary.posterGradient,
      posterAccent: primary.posterAccent,
      posterTag: primary.posterTag,
      creationPrompt: primary.creationPrompt,
      bundleUrl,
      bundleSha256,
      bundleBytes,
      publicationId: pub.publicationId,
      i18n,
      nodes,
      edges,
      createdAt: primary.createdAt || new Date().toISOString(),
      updatedAt: primary.updatedAt,
    });
  }

  return results;
}
