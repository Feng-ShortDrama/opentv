export async function recoverJoinedRefresh(
  error: unknown,
  superseded: (error: unknown) => boolean,
  exited: boolean,
  settled: Promise<unknown>,
): Promise<boolean> {
  if (!superseded(error)) return false;
  if (exited) await settled;
  return true;
}
