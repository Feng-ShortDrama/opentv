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
  return { headers, unchanged };
}
