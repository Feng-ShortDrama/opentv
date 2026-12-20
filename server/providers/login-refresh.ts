export async function refreshJoinedLogin<T>(options: {
  refresh: () => Promise<T>;
  isSuperseded: (error: unknown) => boolean;
  isExited: () => boolean;
  settled: Promise<unknown>;
  isCurrent: () => boolean;
  merge: (status: T) => T;
}): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const status = await options.refresh();
      if (options.isExited()) await options.settled;
      return options.isCurrent() ? options.merge(status) : status;
    } catch (error) {
      lastError = error;
      if (!options.isSuperseded(error)) throw error;
      if (options.isExited()) await options.settled;
    }
  }
  throw lastError;
}

let credentialsReadHook: (() => Promise<void>) | undefined;
export function setCredentialsReadHook(hook?: () => Promise<void>): void { credentialsReadHook = hook; }
export async function afterCredentialsRead(): Promise<void> { await credentialsReadHook?.(); }
