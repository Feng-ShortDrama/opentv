import { getTranslations } from '@/i18n';
import { Button } from 'open-design-ui/button';
import { safeRechargeUrl } from '@shared/link-billing';
import type { AgentTurnError } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';

async function openRecharge(url: string) {
  const desktop = window.__OPENTV_DESKTOP__ as {
    openExternal?: (url: string) => Promise<{ ok: boolean }>;
  } | undefined;
  if (!desktop?.openExternal) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    if ((await desktop.openExternal(url)).ok) return;
  } catch {
    // The same localized notice handles a rejected IPC call and an explicit failure.
  }
  const state = useAppStore.getState();
  state.pushToast(getTranslations(state.locale).agentFeedback.openFailed, 'error');
}

export function AgentErrorNotice({ error }: { error: AgentTurnError }) {
  const locale = useAppStore((s) => s.locale);
  const openSettings = useAppStore((s) => s.openSettings);
  const copy = getTranslations(locale).agentFeedback;
  if (error.code === 'aborted') {
    return <div className="otv-muted">{copy.stopped}</div>;
  }
  if (error.code === 'not_signed_in') {
    return (
      <div role="alert">
        <div>{copy.auth}</div>
        <Button type="button" size="sm" onClick={() => openSettings('account')}>
          {copy.signIn}
        </Button>
      </div>
    );
  }
  if (error.code === 'rate_limited') {
    return <div role="alert">{copy.slow}</div>;
  }
  if (error.code === 'model_unavailable') {
    return <div role="alert">{copy.model}</div>;
  }
  const tier = error.code === 'tier_limit_exceeded';
  if (!tier && error.code !== 'insufficient_balance') {
    return <div role="alert">{error.message || copy.failed}</div>;
  }
  const { resetAt, rechargeUrl, recharge_url } = error.details ?? {};
  const url = safeRechargeUrl(rechargeUrl ?? recharge_url);
  const reset = resetAt == null ? null : new Date(typeof resetAt === 'number' && resetAt < 1e12 ? resetAt * 1000 : resetAt);
  const action = tier ? copy.upgrade : copy.topUp;
  return (
    <div role="alert">
      <div>{tier ? copy.tier : copy.balance}</div>
      {reset && Number.isFinite(reset.getTime()) && (
        <div>{copy.reset}{reset.toLocaleString(locale)}</div>
      )}
      {window.__OPENTV_DESKTOP__ ? (
        <Button type="button" size="sm" onClick={() => void openRecharge(url)}>{action}</Button>
      ) : (
        <a href={url} target="_blank" rel="noopener noreferrer">{action}</a>
      )}
    </div>
  );
}
