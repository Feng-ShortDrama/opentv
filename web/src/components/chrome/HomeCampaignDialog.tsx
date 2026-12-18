import './home-campaign.css';
import { use } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import RiCloseLine from 'open-design-ui/icons/close-line';
import { PortalContainer } from '../../productRoot';
import { useI18n } from '../../store/useI18n';
import { useElementViewed } from '../../tracking/useElementViewed';
import { trackUiClick } from '../../tracking/tracert';
import type { Placement } from '../../api/homePlacements';

interface Props {
  item: Placement;
  onClose: () => void;
  onPricing: () => void;
}

export function HomeCampaignDialog({ item, onClose, onPricing }: Props) {
  const portal = use(PortalContainer);
  const t = useI18n();
  useElementViewed(true, item.id, 'home_campaign', 'modal', { hook_id: 'home_campaign_pricing' });
  return (
    <Dialog.Root open onOpenChange={(open) => {
      if (open) return;
      trackUiClick('home_campaign', 'dismiss');
      onClose();
    }}>
      <Dialog.Portal container={portal}>
        <Dialog.Viewport className="otv-modal-backdrop">
          <Dialog.Popup className="otv-modal otv-modal-sm" data-testid="home-campaign">
            <div className="otv-modal-header">
              <Dialog.Title className="otv-modal-title">{item.label}</Dialog.Title>
              <Dialog.Close render={
                <IconButton variant="ghost" size="sm" aria-label={t.app.close} icon={<RiCloseLine size={16} />} />
              } />
            </div>
            <Dialog.Description className="otv-modal-body otv-campaign-copy" render={<div />}>
              {item.lines.map((line, index) => <p key={index}>{line}</p>)}
            </Dialog.Description>
            <div className="otv-modal-footer">
              <Button variant="primary" onClick={() => { onClose(); onPricing(); }}>{item.cta}</Button>
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
