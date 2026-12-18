import { artifactKey, creationKeys, failureFields, nodeKeys } from '../../shared/creation-tracking.ts';
import type { CanvasDocument, CanvasNode, ProjectMetadata } from '../../shared/types.ts';
import type { TrackingCaller } from '../../shared/tracking-config.ts';
import type { OpenTvTracker, RequestTrackingContext } from '../tracking.ts';

type Tracking = { ctx?: RequestTrackingContext; caller?: TrackingCaller };
type Project = Pick<ProjectMetadata, 'id' | 'adaptationMeta'>;
type Canvas = Pick<CanvasDocument, 'nodes' | 'id'>;
type Inputs = {
  videoClipPaths: { nodeId?: string; path: string }[];
  audioTracks: { path: string }[];
  pathMeta: Map<string, { relativePath: string }>;
};

export function nodeContext(ctx: RequestTrackingContext | undefined, project: Project, canvas: string, node: CanvasNode): RequestTrackingContext {
  const meta = project.adaptationMeta;
  const previous = node.data.outputAssets?.[0];
  return {
    ...ctx,
    journey: {
      ...ctx?.journey, ...creationKeys(meta?.sourceAnalysisId, meta?.runId),
      ...nodeKeys(project.id, canvas, node.id), previous_artifact_id: artifactKey(project.id, previous?.id),
      intent: node.data.status === 'error' ? 'retry' : previous || node.data.takeHistory?.length ? 'regenerate' : 'initial',
    },
  };
}

// Use the actual render inputs, not just completed cards. A partial render
// may survive a later successful generation of the remaining shots.
export function recordFilm(tracker: OpenTvTracker | undefined, tracking: Tracking | undefined,
  project: Project, canvas: Canvas, inputs: Inputs | { nodeId: string; generationId: string }) {
  if (!tracker || !project.adaptationMeta || tracking?.ctx?.dnt) return;
  const nodes = new Map(canvas.nodes.map(n => [n.id, n]));
  const editor = nodes.get('adapt-editor');
  const film = editor?.data.outputAssets?.[0];
  const shots = nodes.get('adapt-script')?.data.scriptShots;
  if (!shots?.length || !editor || editor.type !== 'editor' || editor.data.status !== 'completed' ||
      editor.data.stale || !film?.id || film.kind !== 'video') return;
  if ('generationId' in inputs && editor.data.adaptFilmReview?.retake?.outcome !== 'accepted') return;
  const used = [];
  for (let i = 1; i <= shots.length; ++i) {
    const video = nodes.get('adapt-shot-' + i + '-vid');
    const audio = nodes.get('adapt-shot-' + i + '-tts');
    if (shots[i - 1]?.audioNodeId && !audio) return;
    for (const node of audio ? [video, audio] : [video]) {
      const asset = node?.data.outputAssets?.[0];
      if (!node || node.data.status !== 'completed' || node.data.stale || !asset?.id) return;
      if ('videoClipPaths' in inputs) {
        const clips = node === video ? inputs.videoClipPaths.filter(v => v.nodeId === node.id) : inputs.audioTracks;
        if (!clips.some(c => inputs.pathMeta.get(c.path)?.relativePath === asset.relativePath)) return;
      }
      used.push({
        ...nodeKeys(project.id, canvas.id, node.id), node_type: node.type, artifact_id: artifactKey(project.id, asset.id),
        generation_id: 'generationId' in inputs && inputs.nodeId === node.id ? inputs.generationId : undefined,
      });
    }
  }
  const ctx = tracking?.ctx;
  const base = {
    ...creationKeys(project.adaptationMeta.sourceAnalysisId, project.adaptationMeta.runId),
    work_id: project.id, caller: tracking?.caller ?? 'ui', source: 'adapt',
  };
  const filmId = artifactKey(project.id, film.id);
  tracker.capture('film_ready', {
    ...base, artifact_id: filmId, shot_count: shots.length, format: 'mp4', auto_retake: 'generationId' in inputs,
  }, ctx);
  for (const item of used) tracker.capture('artifact_used', { ...base, film_id: filmId, ...item }, ctx);
}

export function recordSelection(tracker: OpenTvTracker | undefined, ctx: RequestTrackingContext | undefined,
  projectId: string, before: CanvasDocument, node: CanvasNode) {
  const old = before.nodes.find(n => n.id === node.id)?.data.outputAssets?.[0];
  const asset = node.data.outputAssets?.[0];
  if (!asset?.id || asset.id === old?.id) return;
  tracker?.capture('result_selected', {
    ...nodeKeys(projectId, before.id, node.id), work_id: projectId, caller: 'ui', node_type: node.type,
    artifact_id: artifactKey(projectId, asset.id), previous_artifact_id: artifactKey(projectId, old?.id),
  }, ctx);
}

export async function withNodePreflight<T>(
  tracker: OpenTvTracker | undefined, trace: { started: boolean }, work: string, canvas: string | undefined,
  node: string, tracking: Tracking | undefined, run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (tracker && !trace.started) {
      const fields = failureFields(error);
      tracker.capture('creation_blocked', {
        ...fields, disposition: fields.disposition === 'cancelled' ? 'cancelled' : 'blocked',
        stage: 'run_node', caller: tracking?.caller ?? 'ui', work_id: work,
        ...(canvas ? nodeKeys(work, canvas, node) : {}),
      }, tracking?.ctx);
    }
    throw error;
  }
}
