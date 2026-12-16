import { Button } from 'open-design-ui/button';
import { showPricing, useAppStore } from '../../store/useAppStore';
import type { LinkBilling } from '@shared/link-billing';
import { AttributedOutboundLink } from './AttributedOutboundLink';

export function BillingNotice({ billing, zh }: { billing: LinkBilling; zh: boolean }) {
  const standalone = useAppStore(s => s.standalone);
  const pricing = useAppStore(showPricing);
  const openModal = useAppStore(s => s.openModal);
  const action = zh ? '充值或升级套餐' : 'Top up or upgrade';
  const tier = billing.code === 'tier_limit_exceeded';
  const reset = billing.resetAt && new Date(billing.resetAt);
  const resetLabel = reset && Number.isFinite(reset.getTime())
    ? reset.toLocaleString(zh ? 'zh-CN' : 'en-US') : '';
  return (
    <span>
      {tier ? (zh ? '已达到 OpenDesign 套餐限额。' : 'OpenDesign plan limit reached. ')
        : (zh ? 'OpenDesign 余额或套餐额度不足。' : 'Insufficient OpenDesign credits or plan allowance. ')}
      {resetLabel && (zh ? `套餐额度将于 ${resetLabel} 重置。` : `Plan allowance resets at ${resetLabel}. `)}
      {standalone ? (
        <AttributedOutboundLink
          targetKind={tier ? 'billing_plan' : 'billing_recharge'}
          hookId={tier ? 'agent_upgrade' : 'agent_topup'}
          area="agent_error"
          element={tier ? 'agent_upgrade' : 'agent_topup'}
          billingUrl={billing.rechargeUrl}
          variant="plain"
        >
          {action}
        </AttributedOutboundLink>
      ) : pricing && (
        <Button type="button" variant="plain" size="sm" onClick={() => openModal('pricing')}>
          {action}
        </Button>
      )}
    </span>
  );
}
