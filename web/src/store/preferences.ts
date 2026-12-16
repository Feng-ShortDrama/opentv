import manifest from '../../../packages/opentv/open-design.json' with { type: 'json' };

export const storagePrefix = `od.${manifest.name}.v${manifest.od.storage.schemaVersion}.`;

export interface Preferences {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export function localPreferences(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): Preferences {
  const physical = (key: string) => storagePrefix + key;
  // Keep user and workspace identifiers out of physical storage keys. Read the
  // current record on each write so another tab's drafts are preserved.
  const draftRecord = physical('homeDrafts');
  function readDrafts() {
    const drafts = new Map<string, string>();
    const saved = (storage ?? localStorage).getItem(draftRecord);
    if (saved) {
      try {
        for (const entry of JSON.parse(saved)) {
          if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
            drafts.set(entry[0], entry[1]);
          }
        }
      } catch {
        // A damaged draft must not prevent the home page from opening.
      }
    }
    return drafts;
  }
  return {
    get(key) {
      if (key.startsWith('homeDraft.')) return readDrafts().get(key) ?? null;
      const value = (storage ?? localStorage).getItem(physical(key));
      if (value !== null) return value;
      const legacy = `${manifest.name}.${key}`;
      const old = (storage ?? localStorage).getItem(legacy);
      if (old !== null) {
        try {
          (storage ?? localStorage).setItem(physical(key), old);
          (storage ?? localStorage).removeItem(legacy);
        } catch {
          // Keep using the old value if storage is full or read-only.
        }
      }
      return old;
    },
    set(key, value) {
      const target = storage ?? localStorage;
      if (!key.startsWith('homeDraft.')) return target.setItem(physical(key), value);
      const drafts = readDrafts();
      if (value) drafts.set(key, value);
      else drafts.delete(key);
      if (drafts.size) target.setItem(draftRecord, JSON.stringify([...drafts]));
      else target.removeItem(draftRecord);
    },
  };
}
