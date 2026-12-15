import { Button } from 'open-design-ui/button';
import { showPricing, useAppStore } from '../../store/useAppStore';

export default function ShellCheckout({ zh }: { zh: boolean }) {
  const available = useAppStore(showPricing);
  const openModal = useAppStore(s => s.openModal);
  return (
    <Button
      type="button"
      size="sm"
      variant="plain"
      disabled={!available}
      title={available ? undefined : zh ? '宿主未提供计费服务' : 'Host billing unavailable'}
      onClick={() => openModal('pricing')}
    >
      {zh ? '充值或升级套餐' : 'Top up or upgrade'}
    </Button>
  );
}
