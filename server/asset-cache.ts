import type { Stats } from 'node:fs';

export function assetValidators(info: Stats, request: Headers) {
  const tag = `"${info.size}-${info.mtimeMs}-${info.ctimeMs}"`;
  const headers = {
    'Cache-Control': 'private, no-cache',
    'Last-Modified': info.mtime.toUTCString(),
    ETag: 'W/' + tag,
  };
  const tags = request.get('if-none-match');
  const modified = request.get('if-modified-since');
  const unchanged = tags !== null
    ? tags.split(',').some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === tag)
    : modified !== null && Math.floor(info.mtimeMs / 1000) * 1000 <= Date.parse(modified);
  // Only the exact Last-Modified date can resume a range. The ETag is weak
  // and a file changed in the current second could share its previous date.
  const ifRange = request.get('if-range');
  const rangeAllowed = ifRange === null ||
    (ifRange === headers['Last-Modified'] && Date.now() - info.mtimeMs >= 1000);
  return { headers, unchanged, rangeAllowed };
}
