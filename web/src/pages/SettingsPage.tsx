import { useEffect } from 'react';
import { useParams } from 'react-router';
import { SettingsCenter } from '../components/settings/SettingsCenter';
import { useAppStore } from '../store/useAppStore';

export function SettingsPage() {
  const { section } = useParams<{ section?: string }>();
  const syncSettingsRoute = useAppStore((s) => s.syncSettingsRoute);

  useEffect(() => {
    syncSettingsRoute(section);
  }, [section, syncSettingsRoute]);

  return <SettingsCenter />;
}

export default SettingsPage;
