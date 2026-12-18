import { classifyTrackingError, toTrackingWorkId } from './tracking-config.ts';

// Scope local names (which may be chosen by the user) before hashing. Never
// serialize an analysis, node, take or asset object to the event stream.
function key(...parts: string[]) {
  return toTrackingWorkId(JSON.stringify(parts));
}

export function creationKeys(analysis?: string, run?: string) {
  return {
    creation_id: analysis ? key('analysis', analysis) : undefined,
    script_id: analysis && run ? key('script', analysis, run) : undefined,
  };
}

export function nodeKeys(work: string, canvas: string, node: string) {
  const shot = /^adapt-shot-([1-9]\d{0,4})-(?:vid|img|tts)$/.exec(node);
  return { node_key: key('node', work, canvas, node), shot_no: shot ? Number(shot[1]) : undefined };
}

export function artifactKey(work?: string, asset?: string) {
  return work && asset ? key('asset', work, asset) : undefined;
}

export function failureFields(error: unknown) {
  const error_category = error instanceof Error && error.name === 'AbortError' ? 'cancelled' : classifyTrackingError(error);
  const blocked = ['auth', 'auth_expired', 'insufficient_balance', 'tier_limit_exceeded', 'validation'].includes(error_category);
  return { error_category, disposition: error_category === 'cancelled' ? 'cancelled' : blocked ? 'blocked' : 'failed' };
}

export function toolPurpose(name: string) {
  switch (name.replace(/^opentv_/, '')) {
    case 'get_job': case 'list_jobs': case 'read_tool_result': return 'status_read';
    case 'run_node': case 'run_workflow': return 'run';
    case 'adapt_analyze': case 'adapt_draft_script': case 'adapt_build_workflow': return 'adapt';
    case 'create_project': return 'create_project';
    case 'stitch_video': case 'stitch_video_clips': case 'export_project': return 'export';
    default: return 'other';
  }
}
