import type { StoreApi } from 'zustand';
import type { RunConfirmation } from '@shared/run-review';
import type { CanvasDocument } from '@shared/types';
import type { WorkflowScope } from '@shared/workflow-scope';
import type { AppState } from './useAppStore';
import type { api } from '../api/client';

// Load the checks together on the first run, before validating the active canvas.
export { applyNodeOverrides, validateCanvasNodeInputs, validateCanvasWorkflowInputs } from '@shared/node-validation';
export { reviewRow } from '@shared/run-review';
export { needsProviderSetupForNode, needsProviderSetupForWorkflow, setupProvider } from '../utils/providerReadiness';

export async function reviewBeforeRun(
  reviewRun: typeof api.reviewRun,
  store: StoreApi<AppState>,
  signal: AbortSignal,
  stillOnCanvas: (doc: CanvasDocument) => boolean,
  doc: CanvasDocument,
  scope: WorkflowScope,
  revision: string,
) {
  const initial = store.getState();
  const zh = initial.locale === 'zh-CN';
  const current = () => stillOnCanvas(doc) &&
    store.getState().accountStatus?.accountScope === initial.accountStatus?.accountScope &&
    store.getState().models === initial.models;
  try {
    const review = await reviewRun(doc.projectId, doc.id, scope, revision);
    if (!current() || !review.rows.some(row => row.state === 'blocked')) {
      initial.pushToast(zh ? '画布或模型已变化，请重新检查。' : 'Canvas or models changed. Check again.', 'warning');
      return;
    }
    store.getState().runReview?.finish();
    const confirmation = await new Promise<RunConfirmation | undefined>(resolve => {
      const cancel = () => finish();
      const finish = (value?: RunConfirmation) => {
        signal.removeEventListener('abort', cancel);
        if (store.getState().runReview?.finish === finish) store.setState({ runReview: undefined });
        resolve(value);
      };
      signal.addEventListener('abort', cancel, { once: true });
      store.setState({ runReview: { review, finish } });
    });
    if (!confirmation) return;
    if (current()) return confirmation;
    initial.pushToast(zh ? '画布或模型已变化，请重新检查。' : 'Canvas or models changed. Check again.', 'warning');
  } catch (err) {
    initial.pushToast(err instanceof Error ? err.message : zh ? '请重新检查画布。' : 'Check the canvas again.', 'error');
  }
}
