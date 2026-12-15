import { lazy, Suspense } from 'react';
import { isApiMounted } from '../../api/transport';
import { safeRechargeUrl, type LinkBilling } from '@shared/link-billing';

const ShellCheckout = lazy(() => import('./ShellCheckout'));

export function BillingNotice({ billing, zh }: { billing: LinkBilling; zh: boolean }) {
  const tier = billing.code === 'tier_limit_exceeded';
  const reset = billing.resetAt && new Date(billing.resetAt);
  const resetLabel = reset && Number.isFinite(reset.getTime())
    ? reset.toLocaleString(zh ? 'zh-CN' : 'en-US') : '';
  return (
    <span>
      {tier ? (zh ? '已达到 OpenDesign 套餐限额。' : 'OpenDesign plan limit reached. ')
        : (zh ? 'OpenDesign 余额或套餐额度不足。' : 'Insufficient OpenDesign credits or plan allowance. ')}
      {resetLabel && (zh ? `套餐额度将于 ${resetLabel} 重置。` : `Plan allowance resets at ${resetLabel}. `)}
      {isApiMounted() ? (
        <Suspense fallback={null}><ShellCheckout zh={zh} /></Suspense>
      ) : (
        <a href={safeRechargeUrl(billing.rechargeUrl)} target="_blank" rel="noopener noreferrer">
          {zh ? '充值或升级套餐' : 'Top up or upgrade'}
        </a>
      )}
    </span>
  );
}
