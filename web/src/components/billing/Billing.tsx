/// <reference types="vite/client" />
import { pricingText } from '../../i18n/pricing';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { repeatPercent } from './bonus';
import './billing.css';

export const amounts = [20, 40, 100, 200, 400];
export const preview = import.meta.env.DEV && import.meta.env.MODE === 'pricing';
export const pricingEnabled = preview || import.meta.env.VITE_OPENTV_PRICING === 'true';
export const usd = (value: number) => '$' + value.toLocaleString('en-US', { maximumFractionDigits: 2 });
type Wallet = {
  workspaceId: string;
  workspaceName: string;
  balanceCents: number;
  firstTopUp: boolean;
  repeatCampaign?: { startsAt: string; endsBefore: string };
  firstRechargeMaxUsd?: number;
  bonusCents: Record<number, number>;
};
const scenario = preview ? new URLSearchParams(window.location.search).get('account') : null;
const guestPreview = scenario === 'guest';
const sample: Wallet = {
  workspaceId: 'preview', workspaceName: 'Personal workspace', balanceCents: 2000,
  firstTopUp: scenario !== 'repeat' && scenario !== 'inactive', bonusCents: {},
  repeatCampaign: scenario === 'repeat' ? { startsAt: '2000-01-01T00:00:00Z', endsBefore: '2100-01-01T00:00:00Z' } : undefined,
};

export function useOffers(wallet?: Wallet) {
  const [now, setNow] = useState(Date.now);
  const campaign = wallet?.repeatCampaign;
  useEffect(() => {
    if (!campaign) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [campaign]);
  const repeat = !!wallet && !wallet.firstTopUp && !!campaign &&
    Date.parse(campaign.startsAt) <= now && now < Date.parse(campaign.endsBefore);
  function bonusFor(amount: number) {
    if (!wallet) return undefined;
    if (wallet.firstTopUp && wallet.firstRechargeMaxUsd != null && amount > wallet.firstRechargeMaxUsd) return undefined;
    if (campaign && !repeat && !wallet.firstTopUp) return 0;
    const quoted = wallet.bonusCents[amount];
    if (quoted != null) return quoted;
    if (repeat) return amount * repeatPercent(amount);
    if (wallet.firstTopUp && (preview || wallet.firstRechargeMaxUsd != null)) return amount * 50;
    return wallet.firstTopUp ? undefined : 0;
  }
  return { repeat, bonusFor };
}

function useWallet() {
  const account = useAppStore(s => s.accountStatus);
  const toast = useAppStore(s => s.pushToast);
  const locale = useAppStore(s => s.locale);
  const t = pricingText(locale);
  const [result, setResult] = useState<{ account: typeof account; wallet: Wallet }>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const signedIn = preview ? !guestPreview : !!account?.signedIn;
  const wallet = preview ? (guestPreview ? undefined : sample) : result?.account === account ? result?.wallet : undefined;
  useEffect(() => {
    if (!pricingEnabled || preview || !account?.signedIn) return;
    let controller: AbortController;
    async function refresh() {
      controller?.abort();
      const { signal } = controller = new AbortController();
      try {
        const res = await fetch('/api/billing/balance?product=tv', { signal, headers: { 'Accept-Language': locale }, cache: 'no-store' });
        if (!res.ok) throw Error();
        const data: Wallet = await res.json();
        if (!data.workspaceId || !Number.isSafeInteger(data.balanceCents) || !data.bonusCents) throw Error();
        if (!signal.aborted) setResult({ account, wallet: data });
      } catch {
        if (!signal.aborted) setResult(undefined);
      }
    }
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { controller.abort(); window.removeEventListener('focus', refresh); };
  }, [account, locale]);

  async function checkout(amount: number) {
    if (!pricingEnabled || lock.current || !Number.isSafeInteger(Math.round(amount * 100)) || amount < 10) return;
    if (guestPreview) return toast(t.guest);
    if (preview) {
      toast(t.demo.replace('{amount}', usd(amount)));
      return;
    }
    if (!account?.signedIn) return useAppStore.getState().loginOpenDesign();
    if (!wallet) return toast(t.unavailable, 'error');
    lock.current = true;
    setBusy(true);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST', headers: { 'Accept-Language': locale, 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale, product: 'tv', channel: 'desktop', workspaceId: wallet.workspaceId,
          amountCents: Math.round(amount * 100), currency: 'USD' }),
      });
      if (!res.ok) throw Error();
      const url = new URL((await res.json()).url);
      if (url.origin !== 'https://checkout.stripe.com') throw Error();
      window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch {
      toast(t.failed, 'error');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { wallet, busy: busy || !pricingEnabled, checkout, locale, t, signedIn };
}

const Billing = createContext<ReturnType<typeof useWallet> | null>(null);
export function BillingProvider({ children }: { children: ReactNode }) {
  return <Billing.Provider value={useWallet()}>{children}</Billing.Provider>;
}
export function useBilling() {
  const billing = useContext(Billing);
  if (!billing) throw Error('Missing BillingProvider');
  return billing;
}

export function WalletBalance() {
  const { wallet, t, signedIn } = useBilling();
  const hint = t.balanceHint;
  return <div className="tv-balance">
    <strong tabIndex={0}>
      <span>{t.balance} · </span>
      {wallet ? '$' + (wallet.balanceCents / 100).toFixed(2) : '—'}
      <Info size={14} />
      <small role="tooltip">{signedIn ? hint : (t.signIn)}</small>
    </strong>
  </div>;
}
