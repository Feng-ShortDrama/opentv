import { assetRelativePath, isExternalAssetUrl } from '../../shared/asset-urls.ts';
import type { AssetItem, AssetRef, CanvasDocument } from '../../shared/types.ts';

function storedAsset<T extends AssetRef>(asset: T): T {
  if (isExternalAssetUrl(asset.url)) return asset;
  const stored = { ...asset, relativePath: assetRelativePath(asset) };
  delete stored.url;
  return stored;
}

export function storedAssetIndex(index: Record<string, AssetItem>): Record<string, AssetItem> {
  return Object.fromEntries(Object.entries(index).map(([key, item]) => [
    key,
    storedAsset(item.relativePath ? item : { ...item, relativePath: key }),
  ]));
}

export function storedCanvas(canvas: CanvasDocument): CanvasDocument {
  const nodes = canvas.nodes.map((node) => {
    if (!node.data?.inputAssets && !node.data?.outputAssets && !node.data?.takeHistory) return node;
    const data = { ...node.data };
    if (data.inputAssets) data.inputAssets = data.inputAssets.map(storedAsset);
    if (data.outputAssets) data.outputAssets = data.outputAssets.map(storedAsset);
    if (data.takeHistory) {
      data.takeHistory = data.takeHistory.map((take) => take.outputAssets
        ? { ...take, outputAssets: take.outputAssets.map(storedAsset) }
        : take);
    }
    return { ...node, data };
  });
  return { ...canvas, nodes };
}
