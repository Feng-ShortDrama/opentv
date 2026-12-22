import { localFailure } from './local-diagnostics.ts';

// Tela and SGLang can return a synchronous result or a job to poll on the same route.
export function localVideoJobState(engine: 'Tela' | 'SGLang', raw: string | undefined, phase: 'submit' | 'poll') {
  const status = raw?.trim().toLowerCase();
  switch (status) {
    case 'failed':
    case 'error':
    case 'expired':
    case 'cancelled':
    case 'canceled': {
      // Job bodies may include prompts, signed URLs or inline video data.
      const reason = status === 'error' ? 'failed' : status === 'canceled' ? 'cancelled' : status;
      throw localFailure(new Error(`${engine} video job ${reason}. Check the local server logs.`), 'backend_response');
    }
    case 'queued':
    case 'pending':
    case 'running':
    case 'in_progress':
    case 'processing':
      return 'pending';
    case 'completed':
    case 'succeeded':
    case 'done':
      return 'completed';
    default:
      // Only the initial response may be synchronous. A poll needs explicit completion.
      return phase === 'submit' ? 'direct' : 'pending';
  }
}
