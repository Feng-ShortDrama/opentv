import { artifactKey, creationKeys, failureFields, nodeKeys } from '@shared/creation-tracking';
import type { AdaptWorkflowResult } from '@shared/remake-types';
import type { CanvasNode } from '@shared/types';
import { currentActionId } from './control';
import { trackEvent, trackUiClick } from './tracert';

type Block = 'busy' | 'no_pending' | 'canvas_unavailable' | 'portrait_policy' | 'tier_limit_exceeded' |
  'shot_review' | 'account_check' | 'provider_setup' | 'validation' | 'cancelled';
type Stage = 'analyze' | 'draft' | 'build' | 'preview' | 'full' | 'retry' | 'stitch' | 'run_node' | 'workflow';
type Fields = Record<string, unknown>;

export function blocked(stage: Stage, reason: Block, fields: Fields, actionId = currentActionId()) {
  trackEvent('creation_blocked', { ...fields, stage, action_id: actionId, error_category: reason,
    disposition: reason === 'cancelled' ? 'cancelled' : 'blocked' });
}

// Client-observed submission errors are separate from server execution results.
// A disconnected response cannot establish that a job failed.
export function submissionIssue(stage: Stage, error: unknown, fields: Fields, actionId?: string) {
  trackEvent('submission_issue', { ...fields, stage, action_id: actionId, ...failureFields(error) });
}

export function playback(fields: Fields) {
  return {
    onPlaying: ({ currentTarget: video }: { currentTarget: HTMLVideoElement }) => {
      if (video.dataset.playReported) return;
      video.dataset.playReported = '1';
      trackEvent('artifact_played', fields);
    },
    onEnded: ({ currentTarget }: { currentTarget: HTMLVideoElement }) => { delete currentTarget.dataset.playReported; },
    onEmptied: ({ currentTarget }: { currentTarget: HTMLVideoElement }) => { delete currentTarget.dataset.playReported; },
  };
}

export function productionAnalytics(analysis: string | undefined, workflow: AdaptWorkflowResult, editor: CanvasNode | undefined, ready: boolean) {
  const work = workflow.projectId;
  const fields = { ...creationKeys(analysis, workflow.runId), work_id: work };
  const result = (node?: CanvasNode) => ({
    ...fields, ...(node ? nodeKeys(work, workflow.canvasId, node.id) : {}),
    artifact_id: artifactKey(work, node?.data.outputAssets?.[0]?.id),
  });
  const film = { ...result(editor), format: 'mp4', output_kind: editor?.data.stale ? 'stale' : ready ? 'full' : 'preview' };
  return {
    fields, result, film,
    download: () => trackUiClick('remake', 'download_film', { ...film, option_value: film.output_kind }),
    block: (stage: Stage, reason: Block, id?: string) => blocked(stage, reason, fields, id),
    issue: (stage: Stage, error: unknown, id?: string) => submissionIssue(stage, error, fields, id),
  };
}

export function exportAsset(work: string, asset: string) {
  const fields = { work_id: work, artifact_id: artifactKey(work, asset), format: 'mp4', output_kind: 'asset' };
  trackUiClick('export_modal', 'download_asset', fields);
}
