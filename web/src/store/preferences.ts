import manifest from '../../../packages/opentv/open-design.json' with { type: 'json' };

export const storagePrefix = `od.${manifest.name}.v${manifest.od.storage.schemaVersion}.`;

export interface Preferences {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export function localPreferences(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): Preferences {
  const physical = (key: string) => storagePrefix + key;
  return {
    get(key) {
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
    set: (key, value) => (storage ?? localStorage).setItem(physical(key), value),
  };
}
