import { useEffect } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Button } from 'open-design-ui/button';
import { safeRechargeUrl } from '@shared/link-billing';
import type { AgentTurnError } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';

export function AgentConfirmDialog() {
  const request = useAppStore((s) => s.confirmations[0]);
  const answer = useAppStore((s) => s.answerConfirmation);
  const zh = useAppStore((s) => s.locale === 'zh-CN');
  useEffect(() => {
    if (!request) return;
    const timer = window.setTimeout(() => answer(request, undefined), Math.max(0, request.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [request, answer]);

  if (!request) return null;
  return (
    <Dialog.Root key={request.requestId} open onOpenChange={(open) => {
      if (!open) answer(request, false);
    }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="otv-modal-backdrop" />
        <Dialog.Popup className="otv-modal otv-modal-sm" style={{
          position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', zIndex: 101,
        }}>
          <div className="otv-modal-header">
            <Dialog.Title className="otv-modal-title">{request.title}</Dialog.Title>
          </div>
          <Dialog.Description className="otv-modal-body" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {request.detail}
          </Dialog.Description>
          <div className="otv-modal-footer">
            <Button type="button" variant="secondary" onClick={() => answer(request, false)}>
              {zh ? '取消' : 'Cancel'}
            </Button>
            <Button type="button" variant="primary" onClick={() => answer(request, true)}>
              {zh ? '确认' : 'Confirm'}
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

async function openRecharge(url: string) {
  const desktop = window.__OPENTV_DESKTOP__ as {
    openExternal?: (url: string) => Promise<{ ok: boolean }>;
  } | undefined;
  if (!desktop?.openExternal) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const result = await desktop.openExternal(url).catch(() => null);
  if (!result?.ok) {
    const state = useAppStore.getState();
    state.pushToast(state.locale === 'zh-CN' ? '无法打开充值页面' : 'Could not open the top-up page', 'error');
  }
}

export function AgentErrorNotice({ error }: { error: AgentTurnError }) {
  const locale = useAppStore((s) => s.locale);
  const openSettings = useAppStore((s) => s.openSettings);
  const zh = locale === 'zh-CN';
  if (error.code === 'aborted') {
    return <div className="otv-muted">{zh ? '已停止生成。' : 'Generation stopped.'}</div>;
  }
  if (error.code === 'not_signed_in') {
    return (
      <div role="alert">
        <div>{zh ? '请先登录，再使用账户模型。' : 'Sign in to use your account models.'}</div>
        <Button type="button" size="sm" onClick={() => openSettings('account')}>
          {zh ? '登录 OpenDesign' : 'Sign in to OpenDesign'}
        </Button>
      </div>
    );
  }
  if (error.code === 'rate_limited') {
    return <div role="alert">{zh ? '请求过于频繁，请稍后重试。' : 'Too many requests. Please try again later.'}</div>;
  }
  if (error.code === 'model_unavailable') {
    return <div role="alert">{zh ? '当前模型不可用，请选择其他模型。' : 'This model is unavailable. Please choose another model.'}</div>;
  }
  const tier = error.code === 'tier_limit_exceeded';
  if (!tier && error.code !== 'insufficient_balance') {
    return <div role="alert">{error.message || (zh ? '生成失败，请重试。' : 'Generation failed. Please try again.')}</div>;
  }
  const { resetAt, rechargeUrl, recharge_url } = error.details ?? {};
  const url = safeRechargeUrl(rechargeUrl ?? recharge_url);
  const reset = resetAt == null ? null : new Date(typeof resetAt === 'number' && resetAt < 1e12 ? resetAt * 1000 : resetAt);
  const action = tier ? (zh ? '升级套餐' : 'Upgrade plan') : (zh ? '去充值' : 'Top up');
  return (
    <div role="alert">
      <div>{tier ? (zh ? '已达到套餐限额。' : 'Plan limit reached.')
        : (zh ? '套餐额度或余额不足。' : 'Insufficient plan allowance or account balance.')}</div>
      {reset && Number.isFinite(reset.getTime()) && (
        <div>{zh ? '额度恢复时间：' : 'Allowance resets at '}{reset.toLocaleString(locale)}</div>
      )}
      {window.__OPENTV_DESKTOP__ ? (
        <Button type="button" size="sm" onClick={() => void openRecharge(url)}>{action}</Button>
      ) : (
        <a href={url} target="_blank" rel="noopener noreferrer">{action}</a>
      )}
    </div>
  );
}
