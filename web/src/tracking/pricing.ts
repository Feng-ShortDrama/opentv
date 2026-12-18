import { hasRepeatOffer, type RechargeEligibility } from '../components/billing/eligibility.ts';

export const pricingPageAreas = {
  sidebar_pricing: 'sidebar',
  home_banner_pricing: 'home_banner',
  home_campaign_pricing: 'home_campaign',
  canvas_header_pricing: 'canvas_header',
} as const;

export type PricingCampaign = { option_value: 'seedance_26_launch' };
export type OpenPricingPage = (
  hookId: keyof typeof pricingPageAreas,
  viaLink?: boolean,
  campaign?: PricingCampaign,
) => void;

// Only emit bounded values. In particular, never pass through an input string or wallet object.
export function pricingContext(signedIn: boolean, wallet?: RechargeEligibility & { balanceCents: number }) {
  const cents = wallet?.balanceCents;
  return {
    signed_in: signedIn,
    recharge_kind: wallet?.firstTopUp ? 'first'
      : wallet?.firstTopUp === false || hasRepeatOffer(wallet) ? 'repeat' : 'unknown',
    balance_band: cents == null ? 'unknown' : cents <= 0 ? 'empty' : cents < 1000 ? 'under_10'
      : cents < 10000 ? '10_to_99' : '100_plus',
  };
}

export function pricingAmount(kind: 'preset' | 'custom', usd: number, bonusCents?: number) {
  if (!Number.isSafeInteger(usd * 100) || !Number.isInteger(usd) || usd <= 0) return {};
  if (kind === 'custom' && usd >= 1000) return { amount_kind: kind, amount_band: '1000_plus' };
  return {
    amount_kind: kind,
    amount_usd: usd,
    ...(bonusCents != null && Number.isSafeInteger(bonusCents) && bonusCents >= 0
      ? { estimated_bonus_cents: bonusCents } : {}),
  };
}
