import { lazy } from 'react';
import { useNavigate } from 'react-router';
import { useAppStore } from '../../store/useAppStore';
import { LazyBoundary } from '../common/RouteBoundary';

const SettingsModal = lazy(() =>
  import('../settings/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const PricingModal = lazy(() =>
  import('./PricingModal').then((m) => ({ default: m.PricingModal })),
);
const ExportModal = lazy(() =>
  import('./ExportModal').then((m) => ({ default: m.ExportModal })),
);
const ShortcutsModal = lazy(() =>
  import('./ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })),
);
const HelpModal = lazy(() =>
  import('./HelpModal').then((m) => ({ default: m.HelpModal })),
);
const LinkFolderModal = lazy(() =>
  import('./LinkFolderModal').then((m) => ({ default: m.LinkFolderModal })),
);
const ScultaStudioModal = lazy(() =>
  import('./ScultaStudioModal').then((m) => ({ default: m.ScultaStudioModal })),
);
const ProviderSetupModal = lazy(() =>
  import('./ProviderSetupModal').then((m) => ({ default: m.ProviderSetupModal })),
);

export function LazyModalHost() {
  const navigate = useNavigate();
  const modal = useAppStore((s) => s.modal);
  const closeModal = useAppStore((s) => s.closeModal);
  if (!modal) return null;

  return (
    <LazyBoundary
      variant="modal"
      resetKey={modal.kind}
      onClose={closeModal}
      onGoHome={() => {
        closeModal();
        void navigate('/');
      }}
    >
      {modal.kind === 'settings' && <SettingsModal initialSection={modal.section} />}
      {modal.kind === 'pricing' && <PricingModal />}
      {modal.kind === 'export' && <ExportModal initialTab={modal.tab} />}
      {modal.kind === 'shortcuts' && <ShortcutsModal />}
      {modal.kind === 'help' && <HelpModal />}
      {modal.kind === 'link-folder' && <LinkFolderModal />}
      {modal.kind === 'sculta-3d' && (
        <ScultaStudioModal initialAssetPath={modal.initialAssetPath} />
      )}
      {modal.kind === 'provider-setup' && (
        <ProviderSetupModal pendingAction={modal.pendingAction} />
      )}
    </LazyBoundary>
  );
}
