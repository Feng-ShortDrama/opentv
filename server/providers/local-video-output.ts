import { localFailure } from './local-diagnostics.ts';

// Validate each result before the caller can save a batch or delete the remote job.
export function requireVideoBytes(buffer: Buffer) {
  if (!buffer.length) {
    const error = Object.assign(new Error('Local H3 returned an empty video file.'), { code: 'LOCAL_OUTPUT_INVALID' });
    throw localFailure(error, 'output');
  }
  return buffer;
}

export function readInlineVideo({ b64_json, url }: { b64_json?: string; url?: string }, itemCount: number) {
  // A lone placeholder can fall through to the response URL or job content.
  // In a batch, each empty slot needs its own URL to preserve output order.
  if (typeof b64_json !== 'string' || (!b64_json && (url || itemCount === 1))) return;
  return { buffer: requireVideoBytes(Buffer.from(b64_json, 'base64')), mimeType: 'video/mp4' };
}

export async function readLocalVideoDownload(response: Response, sourceUrl: string) {
  return {
    buffer: requireVideoBytes(Buffer.from(await response.arrayBuffer())),
    mimeType: response.headers.get('content-type')?.split(';')[0]?.trim() || 'video/mp4',
    sourceUrl,
  };
}
