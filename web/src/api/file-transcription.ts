import type { TranscriptionConfirmation, TranscriptionTarget } from '@shared/file-transcription';

export function fileTranscriptionApi(request: <T>(path: string, init?: RequestInit) => Promise<T>) {
  return {
    transcriptionTarget(providerId: string, signal: AbortSignal) {
      return request<TranscriptionTarget>('/file-transcription/models?providerId=' + encodeURIComponent(providerId),
        { signal, cache: 'no-store', redirect: 'error' });
    },

    transcribeFile(file: File, confirmation: TranscriptionConfirmation, signal: AbortSignal) {
      const body = new FormData();
      body.set('confirmation', JSON.stringify(confirmation));
      body.set('file', file);
      return request<{ text: string }>('/file-transcription', { method: 'POST', body, signal, redirect: 'error' });
    },
  };
}
