import { connectedImageAssets, getOrderedIncomingEntries } from './node-validation.ts';
import type { AssetRef, CanvasDocument, CanvasNode, EditorTimelineState, ScriptShot } from './types.ts';

function visualPath(path: string) {
  return typeof path === 'string' && Boolean(path.trim()) &&
    !/\.(?:mp3|wav|aac|m4a|ogg|oga|flac|opus|wma|aiff)(?:[?#].*)?$/i.test(path.trim());
}

function visualAssets(refs: AssetRef[] | undefined, kind: 'image' | 'video') {
  return (refs ?? []).filter(a => a.kind === kind && visualPath(a.relativePath));
}

export function compareCanvasPosition(a: CanvasNode, b: CanvasNode) {
  const dy = a.position.y - b.position.y;
  return Math.abs(dy) > 20 ? dy : a.position.x - b.position.x;
}

export function matchStitchAssets(
  nodes: CanvasNode[], paths: string[], track: 'visual' | 'audio', omittedAudio?: ReadonlySet<string>,
) {
  const outputs = new Map<string, Map<string, { node: CanvasNode; asset: AssetRef }>>();
  const inputs: typeof outputs = new Map();
  const omitted: typeof outputs = new Map();
  for (const node of nodes) {
    const kind = node.type === 'editor' ? 'video' : node.type;
    if (track === 'audio' ? kind !== 'audio' : kind !== 'video' && kind !== 'image') continue;
    for (const [assets, candidates] of [[node.data.outputAssets, outputs], [node.data.inputAssets, inputs]] as const) {
      const byPath = omittedAudio?.has(node.id) ? omitted : candidates;
      for (const asset of assets ?? []) {
        if (asset.kind !== kind || !asset.relativePath) continue;
        const matches = byPath.get(asset.relativePath) ?? new Map();
        if (!matches.has(node.id)) matches.set(node.id, { node, asset });
        byPath.set(asset.relativePath, matches);
      }
    }
  }
  // An explicitly requested file can still be used when only an omitted branch owns it.
  return paths.map(path => {
    const matches = outputs.get(path) ?? inputs.get(path) ?? omitted.get(path);
    const match = matches?.values().next().value;
    if (match && matches && matches.size > 1) matches.delete(match.node.id);
    return { path, node: match?.node, asset: match?.asset };
  });
}

export function resolveStitchShots(nodes: CanvasNode[], paths: string[], edges: CanvasDocument['edges'] = []) {
  const groups = nodes.map(node => node.data.scriptShots ?? []).filter(group => group.length);
  const audioNodeIdToClipIndex = new Map<string, number>();
  const omittedAudio = new Set<string>();
  if (!groups.length) return { shots: [], audioNodeIdToClipIndex, omittedAudio };

  const clips = matchStitchAssets(nodes, paths, 'visual').map(match => match.node?.id);
  const present = new Set(clips);
  const existing = new Map(nodes.map(node => [node.id, node.type]));
  const bound = new Map<string, ScriptShot>();
  for (const group of groups) {
    for (const shot of group) {
      if (shot.videoNodeId && present.has(shot.videoNodeId)) bound.set(shot.videoNodeId, shot);
      else if (shot.imageNodeId) bound.set(shot.imageNodeId, shot);
      if (shot.audioNodeId) omittedAudio.add(shot.audioNodeId);
    }
  }

  const direct = clips.map(id => id ? bound.get(id) : undefined);
  const used = new Set(direct);
  const selected = groups.filter(group => group.some(shot => used.has(shot)));
  const candidates = selected.length ? selected : groups;
  const shots: Partial<ScriptShot>[] = direct.map(shot => shot ?? {});
  const replacements = candidates.flat().filter(shot => {
    const visual = shot.videoNodeId || shot.imageNodeId;
    return !used.has(shot) && !shot.visualBindingDetached && visual && !existing.has(visual);
  });

  // A surviving panel can identify the replacement even when nodes were appended out of order.
  // Require a unique match in both directions and never copy the old visual's caption.
  const panelsByVideo = new Map<string, Set<string>>();
  for (const { source, target } of edges) {
    if (existing.get(source) !== 'image' || existing.get(target) !== 'video') continue;
    const panels = panelsByVideo.get(target) ?? new Set<string>();
    panels.add(source);
    panelsByVideo.set(target, panels);
  }
  const links = new Map<number, ScriptShot[]>();
  const linked = new Set<ScriptShot>();
  const ambiguous = new Set<ScriptShot>();
  const free: number[] = [];
  clips.forEach((id, index) => {
    if (direct[index]) return;
    const panels = id ? panelsByVideo.get(id) : undefined;
    if (!panels) {
      free.push(index);
      return;
    }
    // A link to a different panel rules out positional fallback for this video.
    const matches = replacements.filter(shot => shot.imageNodeId && panels.has(shot.imageNodeId));
    links.set(index, matches);
    for (const shot of matches) {
      if (linked.has(shot)) ambiguous.add(shot);
      linked.add(shot);
    }
  });
  for (const [index, matches] of links) {
    const [shot] = matches;
    if (matches.length === 1 && !ambiguous.has(shot)) shots[index] = { audioNodeId: shot.audioNodeId };
  }

  if (candidates.length === 1) {
    const [group] = candidates;
    const unmatched = free.filter(index => {
      const slot = group[index];
      if (!slot || slot.visualBindingDetached || slot.videoNodeId || slot.imageNodeId) return true;
      shots[index] = slot;
      return false;
    });
    const remaining = replacements.filter(shot => !linked.has(shot));
    if (unmatched.length === 1 && remaining.length === 1) {
      shots[unmatched[0]] = { audioNodeId: remaining[0].audioNodeId };
    }
  }

  // Unindexed voices play sequentially, so only admit audio from selected shots.
  shots.forEach((shot, index) => {
    if (shot.audioNodeId && !audioNodeIdToClipIndex.has(shot.audioNodeId)) {
      audioNodeIdToClipIndex.set(shot.audioNodeId, index);
      omittedAudio.delete(shot.audioNodeId);
    }
  });
  return { shots, audioNodeIdToClipIndex, omittedAudio };
}

export function canvasSources(nodes: CanvasNode[], storyboard = false, edges: CanvasDocument['edges'] = []) {
  const ordered = storyboard ? nodes : [...nodes].sort(compareCanvasPosition);
  const missingNodes: CanvasNode[] = [];
  const videos: AssetRef[] = [];
  const images: AssetRef[] = [];
  const emptyImages: CanvasNode[] = [];
  const audioNodes: CanvasNode[] = [];
  for (const node of ordered) {
    const refs = node.data.outputAssets;
    if (node.type === 'video') {
      const clips = visualAssets(refs, 'video');
      if (!clips.length) missingNodes.push(node);
      videos.push(...(storyboard ? clips.slice(0, 1) : clips));
    } else if (!storyboard && node.type === 'image') {
      const [image] = visualAssets(refs, 'image');
      if (image) images.push(image);
      else emptyImages.push(node);
    } else if (node.type === 'audio') {
      audioNodes.push(node);
    }
  }
  const sources = videos.length ? videos : images;
  if (!sources.length) missingNodes.push(...emptyImages);
  const { omittedAudio } = resolveStitchShots(nodes, sources.map(a => a.relativePath), edges);
  const audioAssets = audioNodes.filter(n => !omittedAudio.has(n.id))
    .flatMap(n => n.data.outputAssets ?? []).filter(a => a.kind === 'audio' && a.relativePath?.trim());
  return { sources, missingNodes, audioAssets, blocked: !sources.length };
}

export function connectedSources(canvas: CanvasDocument | undefined, nodeId: string) {
  const editor = canvas?.nodes.find(n => n.id === nodeId && n.type === 'editor');
  const upstream = new Set(getOrderedIncomingEntries(canvas, nodeId).map(entry => entry.source));
  const sources: AssetRef[] = [];
  const audioAssets: AssetRef[] = [];
  const missingNodes: CanvasNode[] = [];
  const emptyImages: CanvasNode[] = [];
  for (const node of upstream) {
    const refs = node.data.outputAssets?.length ? node.data.outputAssets : node.data.inputAssets;
    if (node.type === 'video' || node.type === 'editor') {
      const videos = visualAssets(refs, 'video');
      if (!videos.length || node.data.status === 'error') missingNodes.push(node);
      else sources.push(...videos);
    } else if (node.type === 'image' || node.type === 'stage3d') {
      const images = visualAssets(connectedImageAssets(node, 'editor'), 'image');
      if (!images.length) emptyImages.push(node);
      sources.push(...images);
    } else if (node.type === 'audio') {
      audioAssets.push(...(refs ?? []).filter(a => a.kind === 'audio' && a.relativePath?.trim()));
    }
  }
  for (const ref of editor?.data.inputAssets ?? []) {
    if (ref.kind === 'audio') audioAssets.push(ref);
    else if ((ref.kind === 'video' || ref.kind === 'image') && visualPath(ref.relativePath)) sources.push(ref);
  }
  if (!sources.length) missingNodes.push(...emptyImages);
  return { sources, audioAssets, missingNodes, blocked: !editor || !sources.length || !!missingNodes.length };
}

export function timelineSources(timeline: EditorTimelineState) {
  const track = Array.isArray(timeline.clips) ? timeline.clips.filter(c => c?.track === 'video') : [];
  // Legacy timelines may identify visuals only by track and path.
  const clips = track.filter(c => (c.kind === undefined || c.kind === 'video' || c.kind === 'image') &&
    visualPath(c.assetPath) && (c.durationSec === undefined || (Number.isFinite(c.durationSec) && c.durationSec > 0)));
  return { clips, blocked: !clips.length || clips.length !== track.length };
}

interface StitchRequest {
  timeline?: EditorTimelineState;
  nodeId?: string;
  clipPaths?: string[];
}

export function stitchSources(canvas: CanvasDocument, request: StitchRequest) {
  if (request.timeline) return { scope: 'timeline', ...timelineSources(request.timeline) } as const;
  const paths = request.clipPaths;
  if (paths !== undefined && (!Array.isArray(paths) || !paths.length || !paths.every(visualPath))) {
    return { scope: 'explicit', paths: [], blocked: true } as const;
  }
  if (request.nodeId) return { scope: 'connected', ...connectedSources(canvas, request.nodeId) } as const;
  if (paths) return { scope: 'explicit', paths, blocked: false } as const;
  const plan = canvasSources(canvas.nodes, false, canvas.edges);
  return { scope: 'canvas', paths: plan.sources.map(a => a.relativePath), blocked: plan.blocked } as const;
}
