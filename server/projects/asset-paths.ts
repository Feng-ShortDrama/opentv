import { createHash } from 'node:crypto';
import { mediaHealthKey } from '../../shared/media-refs.ts';
import { endpoints } from '../../shared/api-environment.ts';
import { isTrustedHttpsUrl } from '../../shared/prism-templates.ts';
import { isExternalAssetUrl, isSafeRelativeAssetPath, localAssetLocation } from '../../shared/asset-urls.ts';
import type { AssetItem, AssetRef, CanvasDocument, CanvasNode } from '../../shared/types.ts';

const templateOrigins = new Set(['https://libtv-res.liblib.art', endpoints.prism]);
if (endpoints.releases) templateOrigins.add(endpoints.releases);

export interface TemplateMediaSource {
  kind: 'video' | 'audio';
  url: string;
  cachePath: string;
}

export function templateMediaSource(ref: AssetRef): TemplateMediaSource | undefined {
  const { kind, url, relativePath } = ref;
  if ((kind !== 'video' && kind !== 'audio') || ref.sourceProjectId ||
      !isSafeRelativeAssetPath(relativePath) || !relativePath.startsWith('remote/') ||
      !isTrustedHttpsUrl(url, templateOrigins) || !/^https:\/\//i.test(url)) return;
  // Template paths are display identifiers only. Different URLs can reuse the same placeholder.
  const key = createHash('sha256').update(url).digest('hex');
  const ext = kind === 'video' ? 'mp4' : 'audio';
  return { kind, url, cachePath: `assets/.template-media/${key}.${ext}` };
}

export function templateCachePaths(canvas: CanvasDocument) {
  // A probe must not download files. Check a cached copy when present, and defer only
  // trusted, not-yet-local template outputs to the editor's stitch job.
  const remotePaths = new Map<string, string | null>();
  for (const node of canvas.nodes) {
    for (const asset of node.data?.outputAssets ?? []) {
      const source = templateMediaSource(asset);
      if (!source) continue;
      const key = mediaHealthKey(source.kind, asset.relativePath);
      // A path-only health key cannot identify which copy a node consumes. In
      // ambiguous cases leave validation to the stitch job with its exact URL.
      const known = remotePaths.get(key);
      remotePaths.set(key, known === undefined || known === source.cachePath ? source.cachePath : null);
    }
  }
  return remotePaths;
}

export function storedAsset<T extends AssetRef>(asset: T, projectId?: string): T {
  const { relativePath, sourceProjectId } = localAssetLocation(asset);
  const stored = { ...asset, relativePath };
  if (!isExternalAssetUrl(asset.url)) delete stored.url;
  if (sourceProjectId && sourceProjectId !== projectId) stored.sourceProjectId = sourceProjectId;
  else delete stored.sourceProjectId;
  return stored;
}

export function storedAssetIndex(index: Record<string, AssetItem>): Record<string, AssetItem> {
  // Each index entry describes a file on this project's disk, even if its cached URL is stale.
  return Object.fromEntries(Object.entries(index).map(([key, item]) => {
    const entry = storedAsset({ ...item, relativePath: item.relativePath || key }, item.projectId);
    delete entry.sourceProjectId;
    return [key, entry];
  }));
}

export function storedNodes(nodes: CanvasNode[], projectId?: string): CanvasNode[] {
  const normalize = (ref: AssetRef) => storedAsset(ref, projectId);
  return nodes.map((node) => {
    const data = { ...node.data };
    if (data.inputAssets) data.inputAssets = data.inputAssets.map(normalize);
    if (data.outputAssets) data.outputAssets = data.outputAssets.map(normalize);
    if (data.takeHistory) {
      data.takeHistory = data.takeHistory.map((take) => take.outputAssets
        ? { ...take, outputAssets: take.outputAssets.map(normalize) }
        : take);
    }
    if (data.stage3d?.cameras) {
      const cameras = data.stage3d.cameras.map((pin) => {
        if (!pin.lastCaptureUrl || isExternalAssetUrl(pin.lastCaptureUrl)) return pin;
        const { lastCaptureUrl, ...rest } = pin;
        const { relativePath } = localAssetLocation({ relativePath: pin.lastCapturePath ?? '', url: lastCaptureUrl });
        return { ...rest, lastCapturePath: relativePath };
      });
      data.stage3d = { ...data.stage3d, cameras };
    }
    if (Array.isArray(data.editorTimeline?.clips)) {
      const clips = data.editorTimeline.clips.map((clip) => {
        const hasLocalThumb = Boolean(clip.thumbnailUrl && !isExternalAssetUrl(clip.thumbnailUrl));
        const { relativePath, sourceProjectId } = localAssetLocation({
          relativePath: clip.assetPath ?? '',
          url: hasLocalThumb ? clip.thumbnailUrl : undefined,
          sourceProjectId: clip.sourceProjectId,
        });
        const next = { ...clip };
        if (hasLocalThumb) delete next.thumbnailUrl;
        if (!next.assetPath && relativePath) next.assetPath = relativePath;
        if (sourceProjectId && sourceProjectId !== projectId) next.sourceProjectId = sourceProjectId;
        else delete next.sourceProjectId;
        return next;
      });
      data.editorTimeline = { ...data.editorTimeline, clips };
    }
    return { ...node, data };
  });
}

export function storedCanvas(canvas: CanvasDocument): CanvasDocument {
  return { ...canvas, nodes: storedNodes(canvas.nodes, canvas.projectId) };
}
