import { useEffect } from 'react';
import { normalizeSettingsSection, useAppStore } from '../../store/useAppStore';
import { SettingsCenter } from './SettingsCenter';

/**
 * Compatibility wrapper for callers that still import SettingsModal.
 * Settings now renders as a full-page OpenGame-style Settings Center.
 */
export function SettingsModal({ initialSection }: { initialSection?: string }) {
  const setSettingsSection = useAppStore((s) => s.setSettingsSection);

  useEffect(() => {
    if (initialSection) {
      setSettingsSection(normalizeSettingsSection(initialSection));
    }
  }, [initialSection, setSettingsSection]);

  return <SettingsCenter />;
}
