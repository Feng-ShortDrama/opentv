import { useEffect, useRef } from 'react';
import { trackElementViewed } from './tracert';

/**
 * Fires `element_viewed` strictly once per logical exposure key.
 * Uses a ref so React StrictMode double-effect mounts never double-report,
 * while closing and reopening a modal (unmount/remount or enabled toggle) tracks cleanly.
 */
export function useElementViewed(
  enabled: boolean,
  dedupKey: string | null | undefined,
  area: string,
  element: string,
  properties?: Record<string, unknown>,
): void {
  const lastTrackedKeyRef = useRef<string | null>(null);
  const propsRef = useRef(properties);
  propsRef.current = properties;

  useEffect(() => {
    if (!enabled || !dedupKey) {
      if (!enabled) lastTrackedKeyRef.current = null;
      return;
    }
    if (lastTrackedKeyRef.current === dedupKey) return;
    lastTrackedKeyRef.current = dedupKey;
    trackElementViewed(area, element, propsRef.current);
  }, [enabled, dedupKey, area, element]);
}
