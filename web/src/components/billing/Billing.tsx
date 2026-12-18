/// <reference types="vite/client" />
import { visibleInterval } from '@/utils/visibleInterval';
import { isTrustedStripeCheckoutUrl, rechargeIntentUrl } from '@shared/link-billing';
import {
  buildFallbackPricingConfig,
  DEFAULT_FIRST_TOPUP_BONUS_PERCENT,
  DEFAULT_PRESETS_USD,
  DEFAULT_MIN_CUSTOM_USD,
  type OpenTvPricingCmsConfig,
  type RepeatBonusTier,
} from '@shared/prism-pricing';
import { apiFetch } from '../../api/transport';
import { external, getHost } from '../../host';
import { isHostChromeMode } from '../../utils/hostChrome';
import { createBalancePolling } from './balancePolling';
import { pricingText } from '../../i18n/pricing';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { createTrackingEntryId, trackEvent, trackUiClick } from '../../tracking/tracert';
import { pricingAmount, pricingContext } from '../../tracking/pricing';
import { hasRepeatOffer, type RechargeEligibility } from './eligibility';
import { repeatPercent } from './bonus';

export const amounts = [...DEFAULT_PRESETS_USD];
export const preview = import.meta.env.DEV && import.meta.env.MODE === 'pricing';
declare const __OPENTV_MOUNTED__: boolean;
const mounted = typeof __OPENTV_MOUNTED__ !== 'undefined' && __OPENTV_MOUNTED__;
export function canOpenPricingPage(standalone: boolean, hostChrome = false) {
  return !mounted && standalone && !hostChrome && !isHostChromeMode();
}
export const usd = (value: number) => '$' + value.toLocaleString('en-US', { maximumFractionDigits: 2 });
type Wallet = RechargeEligibility & {
  workspaceId: string;
  workspaceName: string;
  balanceCents: number;
  firstRechargeMaxUsd?: number;
  bonusCents?: Record<number, number>;
};
const scenario = preview ? new URLSearchParams(window.location.search).get('account') : null;
const guestPreview = scenario === 'guest';
const sample: Wallet = {
  workspaceId: 'preview', workspaceName: 'Personal workspace', balanceCents: 2000,
  firstTopUp: scenario !== 'repeat' && scenario !== 'inactive', bonusCents: {},
  repeatCampaign: scenario === 'repeat' ? { startsAt: '2000-01-01T00:00:00Z', endsBefore: '2100-01-01T00:00:00Z' } : undefined,
};

export interface OfferOptions {
  firstBonusPercent?: number;
  repeatTiers?: readonly RepeatBonusTier[];
}

export function useOffers(wallet?: Wallet, options?: OfferOptions) {
  const [now, setNow] = useState(Date.now);
  const campaign = wallet?.repeatCampaign;
  const firstBonusPercent = options?.firstBonusPercent ?? DEFAULT_FIRST_TOPUP_BONUS_PERCENT;
  const activeRepeatTiers = options?.repeatTiers;
  useEffect(() => {
    if (!campaign) return;
    return visibleInterval(() => setNow(Date.now()), 1000);
  }, [campaign]);
  const repeat = hasRepeatOffer(wallet, now);
  function bonusFor(amount: number) {
    if (!wallet) return undefined;
    if (wallet.firstTopUp && wallet.firstRechargeMaxUsd != null && amount > wallet.firstRechargeMaxUsd) return undefined;
    if (campaign && !repeat && !wallet.firstTopUp) return 0;
    const quoted = wallet.bonusCents?.[amount];
    if (quoted != null) return quoted;
    if (repeat) return Math.round(amount * repeatPercent(amount, activeRepeatTiers));
    if (wallet.firstTopUp && (preview || wallet.firstRechargeMaxUsd != null)) {
      return Math.round(amount * firstBonusPercent);
    }
    return wallet.firstTopUp ? undefined : 0;
  }
  return { repeat, bonusFor };
}

export function usePricingCms(locale: string, refreshToken = 0): { config: OpenTvPricingCmsConfig; ready: boolean } {
  const [loaded, setLoaded] = useState<{ locale: string; config: OpenTvPricingCmsConfig }>();
  const [settledLocale, setSettledLocale] = useState<string>();
  const lastRefreshRef = useRef(refreshToken);
  useEffect(() => {
    const controller = new AbortController();
    const forceRefresh = refreshToken > lastRefreshRef.current;
    lastRefreshRef.current = refreshToken;
    const query = forceRefresh
      ? `/pricing/config?locale=${encodeURIComponent(locale)}&refresh=true`
      : `/pricing/config?locale=${encodeURIComponent(locale)}`;
    apiFetch(query, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: OpenTvPricingCmsConfig | null) => {
        if (!controller.signal.aborted && data && Array.isArray(data.presetsUsd) && data.presetsUsd.length > 0) {
          setLoaded({ locale, config: data });
        }
      })
      .catch(() => {
        // fail-open: keep bundled fallback defaults when local server or Prism CMS is offline.
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettledLocale(locale);
      });
    return () => controller.abort();
  }, [locale, refreshToken]);
  return {
    config: loaded?.locale === locale ? loaded.config : buildFallbackPricingConfig('prod', locale),
    ready: preview || settledLocale === locale,
  };
}

type AccountIssue = 'expired' | 'forbidden' | 'workspaceChanged' | 'accountChanged';
function accountIssue(status: number, errorCode?: string): AccountIssue | undefined {
  switch (status) {
    case 401: return 'expired';
    case 403: return 'forbidden';
    case 409: return errorCode === 'account_changed' ? 'accountChanged' : 'workspaceChanged';
  }
}

async function readErrorPayload(res: Response): Promise<Record<string, unknown> | null> {
  const payload: unknown = await res.json().catch(() => {
    // fail-open: non-JSON error bodies fall back to status-based classification.
    return null;
  });
  return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
}

async function readErrorCode(res: Response): Promise<string | undefined> {
  const payload = await readErrorPayload(res);
  return typeof payload?.error === 'string' ? payload.error : undefined;
}

type WalletIssue = AccountIssue | 'stale' | 'rateLimited' | 'network';
export type CheckoutIssue =
  | 'popupBlocked'
  | 'unavailable'
  | 'failed'
  | 'rateLimited'
  | 'network'
  | 'loginFailed'
  | 'selectionInvalid'
  | 'workspaceRetry'
  | 'offerChanged';

const PENDING_RECHARGE_TTL_MS = 10 * 60_000;

export interface PendingRecharge {
  amount: number;
  kind: 'preset' | 'custom';
  expiresAt: number;
}

interface ActiveDirectOrder {
  scope: string;
  workspaceId: string;
  amount: number;
  clientOperationId: string;
  operationId?: string;
  pendingCancelOperationId?: string;
  baselineBalanceCents: number;
  paidObserved?: boolean;
  statusUncertain?: boolean;
}

function createClientOperationId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return createTrackingEntryId();
}

function loginInProgress(state: ReturnType<typeof useAppStore.getState>) {
  return state.loginPolling || state.loginNotice === 'starting';
}

function useWallet() {
  const loggingIn = useAppStore(loginInProgress);
  const loginIncomplete = useAppStore(s => s.loginIncomplete);
  const account = useAppStore(s => s.accountStatus);
  const standalone = useAppStore(s => s.standalone);
  const toast = useAppStore(s => s.pushToast);
  const locale = useAppStore(s => s.locale);
  const t = pricingText(locale);
  const enabled = useAppStore(s => s.runtimeConfig.featureFlags.pricingPageEnabled) && canOpenPricingPage(standalone);
  const signedIn = preview ? !guestPreview : !!account?.signedIn;
  const workspaceConfirmationRequired = !preview && Boolean(account?.workspaceConfirmationRequired);
  const scope = signedIn ? account?.accountScope : undefined;
  const workspaceId = account?.workspaceId;
  const [result, setResult] = useState<{ scope: string; wallet?: Wallet; issue?: WalletIssue }>();
  const [bonusOverrides, setBonusOverrides] = useState<{ scope: string; workspaceId: string; byAmount: Record<number, number> }>();
  const [pricingConfigVersion, setPricingConfigVersion] = useState(0);
  const [pending, setPending] = useState<number | 'custom' | 'login'>();
  const [pendingRecharge, setPendingRecharge] = useState<PendingRecharge>();
  const [refreshing, setRefreshing] = useState(false);
  const lock = useRef(false);
  const polling = useRef<ReturnType<typeof createBalancePolling> | null>(null);
  const activeOrderRef = useRef<ActiveDirectOrder | null>(null);
  const lastKnownBalanceRef = useRef<{ scope: string; workspaceId: string; balanceCents: number; promoKey: string } | null>(null);
  const lastAccountSyncAtRef = useRef(0);
  const syncAccountBalance = (force = false) => {
    const now = Date.now();
    if (!force && now - lastAccountSyncAtRef.current < 500) return;
    lastAccountSyncAtRef.current = now;
    void useAppStore.getState().refreshAccount(true, { skipModels: true });
  };
  const syncAccountBalanceRef = useRef(syncAccountBalance);
  syncAccountBalanceRef.current = syncAccountBalance;
  const tRef = useRef(t);
  tRef.current = t;
  const wasSignedIn = useRef(signedIn);
  const wasLoggingIn = useRef(loggingIn);
  const cached = !workspaceConfirmationRequired && scope && result?.scope === scope && result.wallet?.workspaceId === workspaceId
    ? result.wallet
    : undefined;
  const activeOverrides = scope && workspaceId && bonusOverrides?.scope === scope && bonusOverrides.workspaceId === workspaceId
    ? bonusOverrides.byAmount
    : undefined;
  const wallet = useMemo(() => (
    preview
      ? (guestPreview ? undefined : sample)
      : cached && activeOverrides
        ? { ...cached, bonusCents: { ...cached.bonusCents, ...activeOverrides } }
        : cached
  ), [cached, activeOverrides]);
  const issue = preview || !signedIn ? undefined
    : workspaceConfirmationRequired || !scope || !workspaceId ? 'workspaceChanged'
    : result?.scope === scope ? result.issue : undefined;
  const stale = !!issue;

  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      setPendingRecharge(undefined);
    }
    wasSignedIn.current = signedIn;
  }, [signedIn]);

  useEffect(() => {
    if (loginIncomplete || (wasLoggingIn.current && !loggingIn && !signedIn)) {
      setPendingRecharge(undefined);
    }
    wasLoggingIn.current = loggingIn;
  }, [loginIncomplete, loggingIn, signedIn]);

  useEffect(() => {
    if (!pendingRecharge) return;
    const remaining = pendingRecharge.expiresAt - Date.now();
    if (remaining <= 0) {
      setPendingRecharge(undefined);
      return;
    }
    const timer = window.setTimeout(() => setPendingRecharge(undefined), remaining);
    return () => window.clearTimeout(timer);
  }, [pendingRecharge]);

  useEffect(() => {
    if (wallet && wallet.canRecharge === false) {
      setPendingRecharge(undefined);
    }
  }, [wallet]);

  useEffect(() => {
    setResult(undefined);
    setBonusOverrides(undefined);
    setRefreshing(false);
    activeOrderRef.current = null;
    lastKnownBalanceRef.current = null;
    if (!enabled || preview || !scope || !workspaceId || workspaceConfirmationRequired) return;
    const controller = createBalancePolling({
      window,
      document,
      hasPendingOrder: () => Boolean(activeOrderRef.current?.operationId),
      onCheckoutTimeout() {
        const tracked = activeOrderRef.current;
        if (!tracked?.operationId) return;
        // Only show delayed-credit notice when payment was actually observed or status checks failed.
        if (tracked.paidObserved || tracked.statusUncertain) {
          toast(tRef.current.rechargeDelayed, 'info');
        }
      },
      async refresh(signal) {
        setRefreshing(true);
        const readBalanceJson = async (): Promise<Wallet | 'issue' | 'error'> => {
          const res = await apiFetch('/billing/balance', {
            signal, headers: { 'X-OpenTV-Account-Scope': scope }, cache: 'no-store',
          });
          if (signal.aborted) return 'error';
          const errorCode = res.status === 409 ? await readErrorCode(res) : undefined;
          if (signal.aborted) return 'error';
          const problem = accountIssue(res.status, errorCode);
          if (problem) {
            activeOrderRef.current = null;
            controller.clearCheckout();
            setResult({ scope, issue: problem });
            return 'issue';
          }
          if (!res.ok) {
            setResult(prev => ({ scope, wallet: prev?.scope === scope ? prev.wallet : undefined,
              issue: res.status === 429 ? 'rateLimited' : 'stale' }));
            return 'error';
          }
          const data: Wallet = await res.json();
          if (signal.aborted) return 'error';
          if (data.workspaceId !== workspaceId || !Number.isSafeInteger(data.balanceCents)) {
            setResult({ scope, issue: data.workspaceId !== workspaceId ? 'workspaceChanged' : 'stale' });
            return 'issue';
          }
          setResult({ scope, wallet: data });
          const promoKey = `${Boolean(data.firstTopUp)}:${data.firstRechargeMaxUsd ?? ''}:${data.repeatCampaign?.startsAt ?? ''}:${data.repeatCampaign?.endsBefore ?? ''}`;
          const prevKnown = lastKnownBalanceRef.current;
          const sameKnown = Boolean(prevKnown && prevKnown.scope === scope && prevKnown.workspaceId === workspaceId);
          const balanceChanged = Boolean(sameKnown && prevKnown!.balanceCents !== data.balanceCents);
          const promoChanged = Boolean(sameKnown && prevKnown!.promoKey !== promoKey);
          const storedCloudUsd = useAppStore.getState().accountStatus?.billing?.balanceUsd;
          const cloudLagsBehindApiWallet =
            !prevKnown && typeof storedCloudUsd === 'number' && data.balanceCents / 100 > storedCloudUsd + 0.0001;
          lastKnownBalanceRef.current = { scope, workspaceId, balanceCents: data.balanceCents, promoKey };
          if (balanceChanged || promoChanged) {
            setBonusOverrides(undefined);
          }
          if (balanceChanged || cloudLagsBehindApiWallet) {
            syncAccountBalanceRef.current(balanceChanged);
          }
          return data;
        };

        try {
          const walletData = await readBalanceJson();
          if (typeof walletData !== 'object') {
            if (walletData === 'error' && !signal.aborted && activeOrderRef.current?.operationId) {
              activeOrderRef.current.statusUncertain = true;
            }
            return;
          }
          const tracked = activeOrderRef.current;
          if (tracked?.operationId && tracked.scope === scope && tracked.workspaceId === workspaceId) {
            const opId = tracked.operationId;
            try {
              const statusRes = await apiFetch(`/billing/recharge/${encodeURIComponent(opId)}`, {
                signal, headers: { 'X-OpenTV-Account-Scope': scope }, cache: 'no-store',
              });
              if (signal.aborted || activeOrderRef.current?.operationId !== opId) {
                return walletData.balanceCents;
              }
              if (statusRes.status === 404) {
                activeOrderRef.current = null;
                controller.clearCheckout();
              } else {
                const statusErrorCode = statusRes.status === 409 ? await readErrorCode(statusRes) : undefined;
                if (signal.aborted || activeOrderRef.current?.operationId !== opId) {
                  return walletData.balanceCents;
                }
                const problem = accountIssue(statusRes.status, statusErrorCode);
                if (problem) {
                  activeOrderRef.current = null;
                  controller.clearCheckout();
                  setResult({ scope, issue: problem });
                  return;
                }
                if (statusRes.ok) {
                  const statusData = (await statusRes.json()) as {
                    operationId?: string;
                    paymentStatus?: string;
                    entitlementStatus?: string;
                  };
                  if (signal.aborted || activeOrderRef.current?.operationId !== opId) {
                    return walletData.balanceCents;
                  }
                  const paid = statusData.paymentStatus === 'paid';
                  const applied = statusData.entitlementStatus === 'applied';
                  const balanceIncreased = walletData.balanceCents > tracked.baselineBalanceCents;
                  if (paid && (applied || balanceIncreased)) {
                    activeOrderRef.current = null;
                    setBonusOverrides(undefined);
                    controller.clearCheckout();
                    let finalBalance = walletData.balanceCents;
                    if (!balanceIncreased) {
                      const refreshed = await readBalanceJson();
                      if (typeof refreshed === 'object') finalBalance = refreshed.balanceCents;
                    }
                    if (!signal.aborted) {
                      syncAccountBalanceRef.current(true);
                      toast(tRef.current.rechargeCredited, 'success');
                    }
                    return finalBalance;
                  }
                  if (statusData.paymentStatus === 'expired' || statusData.paymentStatus === 'failed') {
                    activeOrderRef.current = null;
                    controller.clearCheckout();
                  } else if (paid) {
                    tracked.paidObserved = true;
                    tracked.statusUncertain = false;
                  } else {
                    tracked.statusUncertain = false;
                  }
                } else {
                  tracked.statusUncertain = true;
                }
              }
            } catch {
              // fail-open: keep polling on transient status check errors.
              if (!signal.aborted && activeOrderRef.current?.operationId === opId) {
                tracked.statusUncertain = true;
              }
            }
          }
          return walletData.balanceCents;
        } catch (error) {
          if (!signal.aborted) {
            if (activeOrderRef.current?.operationId) {
              activeOrderRef.current.statusUncertain = true;
            }
            setResult(prev => ({ scope, wallet: prev?.scope === scope ? prev.wallet : undefined,
              issue: error instanceof TypeError ? 'network' : 'stale' }));
          }
        } finally {
          if (!signal.aborted) setRefreshing(false);
        }
      },
    });
    polling.current = controller;
    return () => {
      controller.dispose();
      polling.current = null;
    };
  }, [enabled, scope, workspaceId, workspaceConfirmationRequired, toast]);

  async function signIn(source: number | 'custom' | 'login', entryId?: string): Promise<CheckoutIssue | undefined> {
    if (lock.current || loginInProgress(useAppStore.getState())) return;
    lock.current = true;
    setPending(source);
    try {
      const started = await useAppStore.getState().loginOpenDesign({
        hookId: 'pricing_modal_signin', entryId, inlineError: true,
      });
      if (!started) return 'loginFailed';
      polling.current?.refresh({ force: true });
    } catch {
      return 'loginFailed';
    } finally {
      lock.current = false;
      setPending(undefined);
    }
  }

  async function checkout(amount: number, kind: 'preset' | 'custom', bonusCents?: number): Promise<CheckoutIssue | undefined> {
    if (!enabled || lock.current) return;
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(amount * 100) || amount < DEFAULT_MIN_CUSTOM_USD) return 'selectionInvalid';
    if (guestPreview) { toast(t.guest); return; }
    if (preview) { toast(t.demo.replace('{amount}', usd(amount))); return; }
    // Browser authorization can outlive the login POST and its local lock.
    if (!signedIn && loginInProgress(useAppStore.getState())) return;
    const entryId = createTrackingEntryId();
    const blocked = !wallet?.canRecharge || !scope || stale || workspaceConfirmationRequired;
    trackUiClick('pricing', 'top_up', {
      entry_id: entryId,
      ...pricingContext(signedIn, stale ? undefined : wallet),
      ...pricingAmount(kind, amount, bonusCents),
      next_step: !signedIn ? 'login' : blocked ? 'blocked' : 'amr',
      nav_target: signedIn && blocked ? 'none' : 'external',
    });
    if (!signedIn) {
      setPendingRecharge({ amount, kind, expiresAt: Date.now() + PENDING_RECHARGE_TTL_MS });
      const loginIssue = await signIn(kind === 'custom' ? kind : amount, entryId);
      if (loginIssue) setPendingRecharge(undefined);
      return loginIssue;
    }
    if (blocked) return 'unavailable';
    setPendingRecharge(undefined);
    lock.current = true;
    setPending(kind === 'custom' ? kind : amount);
    const controller = polling.current;
    const expectedBonusCents =
      typeof bonusCents === 'number' && Number.isSafeInteger(bonusCents) && bonusCents >= 0 ? bonusCents : 0;
    const existingOrder =
      activeOrderRef.current &&
      activeOrderRef.current.scope === scope &&
      activeOrderRef.current.workspaceId === wallet.workspaceId
        ? activeOrderRef.current
        : null;
    const sameAmountOrder = existingOrder && existingOrder.amount === amount ? existingOrder : null;
    const previousOperationId =
      sameAmountOrder
        ? sameAmountOrder.pendingCancelOperationId
        : (existingOrder?.operationId ?? existingOrder?.pendingCancelOperationId);
    const clientOperationId = sameAmountOrder?.clientOperationId ?? createClientOperationId();
    const attemptOrder: ActiveDirectOrder = {
      scope,
      workspaceId: wallet.workspaceId,
      amount,
      clientOperationId,
      operationId: sameAmountOrder?.operationId,
      pendingCancelOperationId: previousOperationId,
      baselineBalanceCents: existingOrder?.baselineBalanceCents ?? wallet.balanceCents,
    };
    let tab: Window | null = null;
    let stage: 'prepare' | 'popup' | 'request' | 'response' | 'scope_changed' | 'open' | 'dispatched' = 'prepare';
    let requestSent = false;
    let aborted = false;
    try {
      const host = getHost();
      const native = host.available(external);
      if (!native) {
        // Reserve the tab while the click still has transient user activation.
        stage = 'popup';
        tab = window.open('about:blank', '_blank');
        if (!tab) throw new Error('Top-up tab blocked');
        tab.opener = null;
        const meta = tab.document.createElement('meta');
        meta.name = 'referrer';
        meta.content = 'no-referrer';
        tab.document.head.append(meta);
      }
      // Record the in-flight attempt after popup reservation succeeds so retries reuse the
      // same clientOperationId and carry forward any pendingCancelOperationId.
      activeOrderRef.current = attemptOrder;
      stage = 'request';
      requestSent = true;
      const res = await apiFetch('/billing/recharge', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OpenTV-Account-Scope': scope },
        body: JSON.stringify({
          workspaceId: wallet.workspaceId,
          amountUsd: amount,
          expectedBonusCents,
          clientOperationId,
          ...(previousOperationId ? { previousOperationId } : {}),
          locale,
        }),
      });
      if (controller !== polling.current) {
        stage = 'scope_changed';
        return;
      }
      if (!res.ok) {
        if (res.status === 409) {
          const payload = await readErrorPayload(res);
          const conflictCode = typeof payload?.error === 'string' ? payload.error : undefined;
          if (controller !== polling.current) {
            stage = 'scope_changed';
            return;
          }
          if (conflictCode === 'offer_changed') {
            stage = 'response';
            aborted = true;
            activeOrderRef.current = null;
            controller?.clearCheckout();
            tab?.close();
            tab = null;
            const rawActual = payload?.actualBonusCents;
            if (typeof rawActual === 'number' && Number.isSafeInteger(rawActual) && rawActual >= 0) {
              setBonusOverrides(prev => ({
                scope,
                workspaceId: wallet.workspaceId,
                byAmount: {
                  ...(prev?.scope === scope && prev.workspaceId === wallet.workspaceId ? prev.byAmount : {}),
                  [amount]: rawActual,
                },
              }));
            } else {
              setBonusOverrides(prev => {
                if (!prev || prev.scope !== scope || prev.workspaceId !== wallet.workspaceId || !(amount in prev.byAmount)) return prev;
                const { [amount]: _removed, ...rest } = prev.byAmount;
                return Object.keys(rest).length > 0 ? { ...prev, byAmount: rest } : undefined;
              });
            }
            setPricingConfigVersion(v => v + 1);
            await controller?.refresh({ force: true });
            if (controller === polling.current) return 'offerChanged';
            return;
          }
          if (conflictCode === 'order_conflict') {
            activeOrderRef.current = null;
            controller?.clearCheckout();
            tab?.close();
            tab = null;
            await controller?.refresh({ force: true });
            if (controller === polling.current) return 'unavailable';
            return;
          }
          if (conflictCode === 'account_changed') {
            stage = 'scope_changed';
            activeOrderRef.current = null;
            controller?.clearCheckout();
            setResult({ scope, issue: 'accountChanged' });
            return;
          }
          if (conflictCode === 'workspace_changed') {
            stage = 'scope_changed';
            activeOrderRef.current = null;
            controller?.clearCheckout();
            setResult({ scope, issue: 'workspaceChanged' });
            // Close the reserved tab now. A successful wallet refresh must not silently
            // discard the interrupted selection or automatically restart checkout.
            tab?.close();
            tab = null;
            await controller?.refresh({ force: true });
            if (controller === polling.current) return 'workspaceRetry';
            return;
          }
          activeOrderRef.current = null;
          controller?.clearCheckout();
          setResult({ scope, issue: 'workspaceChanged' });
          return;
        }
        const problem = accountIssue(res.status);
        if (problem) {
          activeOrderRef.current = null;
          controller?.clearCheckout();
          setResult({ scope, issue: problem });
          return;
        }
        if (res.status === 400) {
          activeOrderRef.current = null;
          return 'selectionInvalid';
        }
        if (res.status === 502) {
          const payload: unknown = await res.json().catch(() => {
            // fail-open: treat non-JSON 502 bodies as transient upstream errors and preserve order idempotency.
            return null;
          });
          const badResponseCode =
            payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
              ? payload.error
              : undefined;
          if (badResponseCode === 'invalid_checkout_url' || badResponseCode === 'invalid_intent') {
            activeOrderRef.current = null;
          }
          return 'unavailable';
        }
        if (res.status === 429) return 'rateLimited';
        return 'unavailable';
      }
      stage = 'response';
      const data = (await res.json()) as Record<string, unknown>;
      if (!controller || controller !== polling.current) {
        stage = 'scope_changed';
        return;
      }
      if (data.mode === 'already_paid') {
        tab?.close();
        tab = null;
        aborted = true;
        const paidOpId = typeof data.operationId === 'string' && data.operationId.trim()
          ? data.operationId.trim()
          : previousOperationId;
        const entitlementStatus = typeof data.entitlementStatus === 'string' ? data.entitlementStatus : undefined;
        const baseline = existingOrder?.baselineBalanceCents ?? wallet.balanceCents;
        const nextBalance = await controller.refresh({ force: true });
        if (controller !== polling.current || activeOrderRef.current !== attemptOrder) return;
        if (entitlementStatus === 'applied' || (typeof nextBalance === 'number' && nextBalance > baseline)) {
          activeOrderRef.current = null;
          setBonusOverrides(undefined);
          controller.clearCheckout();
          syncAccountBalanceRef.current(true);
          toast(tRef.current.rechargeCredited, 'success');
        } else {
          if (paidOpId) {
            activeOrderRef.current = {
              ...attemptOrder,
              amount: existingOrder?.amount ?? amount,
              clientOperationId: existingOrder?.clientOperationId ?? attemptOrder.clientOperationId,
              operationId: paidOpId,
              pendingCancelOperationId: undefined,
              baselineBalanceCents: baseline,
              paidObserved: true,
              statusUncertain: false,
            };
            controller.startCheckoutPolling();
          } else {
            activeOrderRef.current = null;
            controller.clearCheckout();
          }
          toast(tRef.current.rechargeDelayed, 'info');
        }
        return;
      }
      let url: string;
      if (data.mode === 'direct') {
        const operationId = typeof data.operationId === 'string' ? data.operationId.trim() : '';
        if (!operationId || !isTrustedStripeCheckoutUrl(data.checkoutUrl)) {
          activeOrderRef.current = null;
          throw new Error('Invalid checkout URL');
        }
        activeOrderRef.current = {
          ...attemptOrder,
          operationId,
          pendingCancelOperationId: undefined,
          paidObserved: false,
          statusUncertain: false,
        };
        url = data.checkoutUrl;
      } else {
        const intentId = typeof data.intentId === 'string' ? data.intentId.trim() : '';
        if (!intentId) throw Error();
        activeOrderRef.current = null;
        url = rechargeIntentUrl(intentId, typeof data.loginBaseUrl === 'string' ? data.loginBaseUrl : undefined);
      }
      stage = 'open';
      if (native) {
        const opened = await host.invoke<{ ok: boolean }>(external, 'openExternal', { url });
        if (!opened.ok || !opened.data.ok) throw Error();
      } else {
        if (!tab || tab.closed || tab.location.href !== 'about:blank') throw new Error('Top-up tab unavailable');
        tab.location.replace(url);
        tab = null;
      }
      stage = 'dispatched';
      controller.markCheckout();
    } catch {
      if (controller !== polling.current) {
        stage = 'scope_changed';
        return;
      }
      if (stage === 'popup') return 'popupBlocked';
      if (stage === 'request') return 'network';
      if (stage === 'open') return 'failed';
      return 'unavailable';
    } finally {
      tab?.close();
      lock.current = false;
      setPending(undefined);
      // Dispatch only. The client cannot observe AMR/Stripe page load or payment completion here.
      trackEvent('external_navigation_result', {
        page: 'pricing', target: 'amr_recharge', entry_id: entryId, request_sent: requestSent,
        result: stage === 'dispatched' ? 'dispatched' : (stage === 'scope_changed' || aborted) ? 'aborted' : 'failed',
        stage,
      });
    }
  }
  return {
    wallet, workspaceId, busy: pending !== undefined || !enabled || loggingIn, pending, checkout, signIn, locale, t, signedIn, stale, issue,
    pendingRecharge, clearPendingRecharge: () => setPendingRecharge(undefined), pricingConfigVersion,
    refreshing, refresh: () => {
      setBonusOverrides(undefined);
      const pendingRefresh = polling.current?.refresh();
      if (!pendingRefresh) {
        syncAccountBalanceRef.current();
        return undefined;
      }
      return pendingRefresh.finally(() => syncAccountBalanceRef.current());
    },
  };
}

const Billing = createContext<ReturnType<typeof useWallet> | null>(null);
function StandaloneBilling({ children }: { children: ReactNode }) {
  return <Billing.Provider value={useWallet()}>{children}</Billing.Provider>;
}

export function BillingProvider({ children }: { children: ReactNode }) {
  return mounted ? children : <StandaloneBilling>{children}</StandaloneBilling>;
}

export function useDisplayedWallet() {
  return useContext(Billing)?.wallet;
}
export function useBilling() {
  const billing = useContext(Billing);
  if (!billing) throw Error('Missing BillingProvider');
  return billing;
}
