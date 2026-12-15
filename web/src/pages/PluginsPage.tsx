import { useEffect } from 'react';
import { PluginsView } from '../components/home/PluginsView';
import { useAppStore } from '../store/useAppStore';

export function PluginsPage() {
  const refreshAgents = useAppStore((s) => s.refreshAgents);
  const refreshMcpConfig = useAppStore((s) => s.refreshMcpConfig);

  useEffect(() => {
    void refreshAgents();
    void refreshMcpConfig();
  }, [refreshAgents, refreshMcpConfig]);

  return <PluginsView />;
}

export default PluginsPage;
