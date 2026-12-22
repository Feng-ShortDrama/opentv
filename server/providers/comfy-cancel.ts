// Cleanup must outlive the caller's aborted signal, but never hold up cancellation indefinitely.
export async function cancelComfyPrompt(
  baseUrl: string, promptId: string, headers: Record<string, string>, request: typeof fetch = fetch,
) {
  if (typeof promptId !== 'string' || !promptId.trim() || promptId === '.' || promptId === '..') return;
  const signal = AbortSignal.timeout(2_000);
  const post = async (url: string, body?: string) => {
    const response = await request(url, { method: 'POST', headers, body, signal, redirect: 'error' });
    await response.body?.cancel();
    return response.status;
  };
  try {
    const status = await post(`${baseUrl}/api/jobs/${encodeURIComponent(promptId)}/cancel`);
    if (status === 404 || status === 405) {
      // Older servers support removing queued IDs, but /interrupt can stop a different job.
      await post(`${baseUrl}/queue`, JSON.stringify({ delete: [promptId] }));
    }
  } catch {
    // fail-open: a server that cannot cancel must not replace the original cancellation error.
  }
}
