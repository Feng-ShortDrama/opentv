import type { AspectRatio, CanvasNode } from '../../../../shared/types.ts';

// Match the existing /stitch output sizes. Changing the ratio changes framing too.
// The Director's 2.39:1 camera gate is a node format only.
export const exportSizes: Partial<Record<AspectRatio, string>> = {
  '16:9': '1280 × 720',
  '9:16': '1080 × 1920',
  '1:1': '1080 × 1080',
  '4:3': '1440 × 1080',
  '3:4': '1080 × 1440',
  '3:2': '1620 × 1080',
  '2:3': '1080 × 1620',
  '21:9': '1680 × 720',
} satisfies Record<Exclude<AspectRatio, 'auto' | '2.39:1'>, string>;

export function exportPlan(nodes: CanvasNode[]) {
  // Use the same spatial order and image fallback as the canvas stitch action.
  const ordered = [...nodes].sort((a, b) =>
    Math.abs(a.position.y - b.position.y) > 20 ? a.position.y - b.position.y : a.position.x - b.position.x,
  );
  const videos = ordered.filter(n => n.type === 'video');
  const clips = videos.flatMap(n => n.data.outputAssets ?? []);
  const stills = !clips.length;
  const sources = stills
    ? ordered.filter(n => n.type === 'image').flatMap(n => n.data.outputAssets?.slice(0, 1) ?? [])
    : clips;
  const duration = stills ? sources.length * 3 : sources.reduce((sum, a) => sum + (a.durationSec ?? 0), 0);
  return {
    sources, stills,
    duration: !stills && sources.some(a => !a.durationSec) ? undefined : duration,
    missing: videos.filter(n => !n.data.outputAssets?.length).length,
    editors: ordered.filter(n => n.type === 'editor'),
    audioCount: ordered.filter(n => n.type === 'audio').reduce((sum, n) => sum + (n.data.outputAssets?.length ?? 0), 0),
  };
}

export function fileStem(name: string) {
  return name.trim().replace(/\.mp4$/i, '').replace(/[\\/:*?"<>|]/g, '-').replace(/[. ]+$/, '');
}
