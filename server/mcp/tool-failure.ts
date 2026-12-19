import { CanvasRevisionConflictError } from '../projects/store.ts';
import { NodeValidationError } from '../workflows/executor.ts';
import type { McpToolResultPayload } from './tools.ts';

export function toolFailure(error: unknown, message: string, retry: Record<string, unknown>): McpToolResultPayload {
  if (error instanceof NodeValidationError) {
    const payload = {
      ...retry,
      error: message,
      code: 'node_validation_error',
      ...(error.code ? { reason: error.code } : {}),
    };
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
      structuredContent: payload,
    };
  }
  if (error instanceof CanvasRevisionConflictError) {
    const payload = {
      ...retry,
      error: message,
      code: error.code,
      expectedRevision: error.expectedRevision,
      currentRevision: error.currentRevision,
      hint: 'Re-read the canvas with opentv_get_canvas to obtain the latest canvasRevision before retrying.',
    };
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload,
    };
  }
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
    structuredContent: { ...retry, error: message },
  };
}
