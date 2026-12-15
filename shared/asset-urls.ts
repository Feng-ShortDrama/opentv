import type { AssetRef } from './types.ts';

type AssetLocation = Pick<AssetRef, 'relativePath' | 'url'>;

export function isExternalAssetUrl(url?: string): boolean {
  return !!url && /^(?:https?:\/\/|data:|blob:)/i.test(url);
}

// Older projects cached the file endpoint. Prefer the real path when both exist.
export function assetRelativePath(asset: AssetLocation): string {
  const value = asset.relativePath || asset.url || '';
  if (/^\/api\/projects\/[^/]+\/assets\/file\?/.test(value)) {
    return new URLSearchParams(value.slice(value.indexOf('?') + 1)).get('path') ?? '';
  }
  return asset.relativePath || '';
}

export function buildAssetUrl(
  projectId: string | null | undefined,
  asset: AssetLocation | string,
  apiBase = '/api',
): string {
  const ref = typeof asset === 'string' ? { relativePath: asset } : asset;
  if (ref.url && isExternalAssetUrl(ref.url)) return ref.url;
  const relativePath = assetRelativePath(ref);
  if (isExternalAssetUrl(relativePath)) return relativePath;
  if (!projectId || !relativePath) return '';
  const cleanRel = relativePath.replace(/^\/+/, '');
  return `${apiBase}/projects/${encodeURIComponent(projectId)}/assets/file?path=${encodeURIComponent(cleanRel)}`;
}
