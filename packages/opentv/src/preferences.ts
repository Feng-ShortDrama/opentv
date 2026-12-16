import type { ShellSdk } from '@opendesignai/shell-sdk';
import type { Preferences } from '@/store/preferences';
import manifest from '../open-design.json';

// The shell owns physical keys and applies the manifest's legacy migration rules.
export async function shellPreferences(storage: ShellSdk['storage']): Promise<Preferences> {
  const values = new Map<string, string | null>();
  await Promise.all(manifest.od.storage.legacyKeys.map(async ({ key }) => {
    const result = await storage.get({ key });
    if (result.ok) values.set(key, result.data.value);
  }));
  const draft = await storage.get({ key: 'homeDraft', area: 'session' });
  if (draft.ok) values.set('homeDraft', draft.data.value);
  return {
    get: (key) => values.get(key) ?? null,
    set(key, value) {
      values.set(key, value);
      if (key === 'homeDraft') {
        if (value) void storage.set({ key, value, area: 'session' });
        else void storage.remove({ key, area: 'session' });
      } else void storage.set({ key, value });
    },
  };
}
