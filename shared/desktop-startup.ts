// These reads touch only local data. In particular, a single canvas read can
// consult the media catalog, whereas opening the project reads stored JSON.
const local = new Set(['/health', '/projects', '/settings', '/providers', '/tracking/config', '/events', '/update-readiness']);

export function localStartupRead(route: string) {
  return local.has(route) || /^\/projects\/[^/]+$/.test(route);
}
