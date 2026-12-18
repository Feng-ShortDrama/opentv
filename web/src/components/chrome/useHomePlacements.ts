import { useEffect, useState, useMemo } from 'react';
import { API_ENV } from '@shared/api-environment';
import { visibleInterval } from '../../utils/visibleInterval';
import { localPreferences } from '../../store/preferences';
import { fetchHomePlacements } from '../../api/transport';
import { selectPlacements, type Placement } from '../../api/homePlacements';
import type { Locale } from '../../i18n/locale';

const preferences = localPreferences();

function key(item: Placement) {
  return ['opentv', API_ENV, 'placements', item.id, item.start].join(':');
}

function suppressed(item: Placement) {
  try { return Number(preferences.get(key(item))) > Date.now(); }
  catch (error) {
    console.warn('Campaign preference unavailable', error);
    return false;
  }
}

function remember(item: Placement, until: number) {
  try { preferences.set(key(item), String(Math.min(until, item.end))); }
  catch (error) { console.warn('Could not persist campaign dismissal', error); }
}

export function useHomePlacements(enabled: boolean, locale: Locale, canOpen: boolean) {
  const [snapshot, setSnapshot] = useState<{ locale: Locale; data: unknown }>();
  const [dismissed, setDismissed] = useState('');
  const [dismissedModal, setDismissedModal] = useState('');
  const [open, setOpen] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    let request: AbortController | undefined;
    const stop = visibleInterval(() => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void fetchHomePlacements(locale, controller.signal).catch(error => {
        if (!controller.signal.aborted) console.warn('Campaign unavailable', error);
        return undefined;
      }).then(data => {
        if (controller.signal.aborted) return;
        setSnapshot({ locale, data });
        setNow(Date.now());
      });
    }, 5 * 60_000);
    return () => { request?.abort(); stop(); };
  }, [enabled, locale]);
  const { banner, modal } = useMemo(() =>
    selectPlacements(enabled && snapshot?.locale === locale ? snapshot.data : null, now),
  [enabled, locale, snapshot, now]);
  const modalKey = modal && key(modal);
  useEffect(() => {
    if (!modal || !canOpen) {
      setOpen('');
      return;
    }
    if (open === key(modal) || dismissedModal === key(modal) || suppressed(modal)) return;
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    remember(modal, midnight.getTime());
    setOpen(key(modal));
  }, [modal, canOpen, open, dismissedModal]);
  useEffect(() => {
    const end = Math.min(banner?.end ?? Infinity, modal?.end ?? Infinity);
    if (!Number.isFinite(end)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2_147_483_647, Math.max(0, end - Date.now())));
    return () => window.clearTimeout(timer);
  }, [banner?.end, modal?.end, now]);
  return {
    banner: banner && dismissed !== key(banner) && !suppressed(banner) ? banner : undefined,
    modal: canOpen && open === modalKey ? modal : undefined,
    close: () => { setDismissedModal(open); setOpen(''); },
    dismiss: () => {
      if (!banner) return;
      remember(banner, Date.now() + 86_400_000);
      setDismissed(key(banner));
    },
  };
}
