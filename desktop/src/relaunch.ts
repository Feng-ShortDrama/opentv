type PendingUpdates<R> = {
  prepareInstall(mode: 'quit' | 'restart'): Promise<R>;
  readonly staged?: { updater: { autoInstallOnAppQuit: boolean } };
};

// A plain relaunch keeps a downloaded update for a later quit. Handing it to
// Squirrel or NSIS on this quit would race app.relaunch() for the app bundle.
export function prepareInstallUnlessRelaunching<R>(relaunching: () => boolean, updates: () => PendingUpdates<R> | undefined) {
  return async (mode: 'quit' | 'restart'): Promise<R | { status: 'withdrawn' }> => {
    const current = updates();
    if (current && !relaunching()) return current.prepareInstall(mode);
    // NSIS checks this flag from its own quit hook.
    if (current?.staged) current.staged.updater.autoInstallOnAppQuit = false;
    return { status: 'withdrawn' };
  };
}
