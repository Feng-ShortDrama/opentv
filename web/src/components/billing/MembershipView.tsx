import { useViewingMembership } from '../../store/useViewingMembership';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Button } from 'open-design-ui/button';
import { Tabs, TabsIndicator, TabsList, TabsTrigger } from 'open-design-ui/tabs';
import RiFlashlightFill from 'open-design-ui/icons/flashlight-fill';
import RiCheckLine from 'open-design-ui/icons/check-line';
import RiInformationLine from 'open-design-ui/icons/information-line';
import { activePeriod, campaignRate, type Interval, type MediaGrant } from '@shared/tv-membership';
import { AttributedOutboundLink } from '../common/AttributedOutboundLink';
import { ModelComparison } from './ModelComparison';
import { useMembership } from './useMembership';

const dollars = (n: number, precision = 2) => '$' + Number(n.toFixed(precision)).toLocaleString('en-US', { maximumFractionDigits: precision });
type View = ReturnType<typeof useMembership>;

export function benefitLabel(g: MediaGrant, { text: t, date }: View) {
  const label = g.kind === 'discount' ? t.off(g.discountPercent) : t.unlimited + ' · ' + t.concurrent(g.concurrency);
  return [label, g.maxResolution, g.maxDurationSeconds && g.maxDurationSeconds + 's', t.until + ' ' + date(g.endsBefore)].filter(Boolean).join(' · ');
}

function Switch({ items, label, value, change }: {
  items: [string, string][]; label: string; value: string; change: (next: string) => void;
}) {
  return <Tabs variant="pill" size="sm" value={value} onValueChange={next => change(String(next))}>
    <TabsList aria-label={label}><TabsIndicator />
      {items.map(([id, title]) => <TabsTrigger key={id} value={id}>{title}</TabsTrigger>)}
    </TabsList>
  </Tabs>;
}

function Plans({ view, period }: { view: View; period: Interval }) {
  const { data, campaign, grants, text: t, date, now } = view;
  useLayoutEffect(() => {
    useViewingMembership.setState(true);
    return () => useViewingMembership.setState(false);
  }, []);
  const [expanded, setExpanded] = useState(false);
  if (!data?.config) return null;
  const { config, current } = data;
  const currentName = config.plans.find(p => p.tier === current?.tier)?.name ?? current?.tier.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const plans = config.plans.map(plan => ({
    ...plan, offer: data.offers.find(p => p.tier === plan.tier && p.interval === period &&
      (!p.expiresAt || Date.parse(p.expiresAt) > now)),
    terms: campaign?.terms.filter(term => term.tier === plan.tier) ?? [],
  }));
  const models = config.models.filter(m => campaign?.models.includes(m.id));
  // Compare one verified specification across the visible plans, never across resolutions.
  const model = models[0];
  const quotes = data.quotes.filter(q => {
    const target = models.find(m => m.id === q.model);
    if (!target || q.campaignId !== campaign?.id || Date.parse(q.expiresAt) <= now) return false;
    const sample = target.referenceExample;
    return !sample || (q.referenceSeconds === sample.referenceSeconds && q.durationSeconds === sample.durationSeconds);
  });
  const quote = quotes.find(q => q.model === model?.id && q.resolution === '1080p');
  const rates = plans.map(p => quote && campaignRate(p.offer, quote,
    p.terms.find(term => term.model === quote.model)?.discountPercent));
  const best = rates.reduce<number | undefined>((winner, item, index) => {
    const plan = plans[index];
    if (!item || !plan?.offer || !['purchase', 'upgrade', 'switch_to_yearly', 'current'].includes(plan.offer.action)) return winner;
    return winner == null || item.rate < rates[winner]!.rate ? index : winner;
  }, undefined);
  const left = campaign ? Math.ceil((Date.parse(campaign.endsBefore) - now) / 1000) : 0;
  const clock = (left >= 86400 ? t.days(Math.floor(left / 86400)) + ' ' : '') + [Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60].map(n => String(n).padStart(2, '0')).join(':');
  const active = grants.find(g => g.kind === 'discount' && g.campaignId === campaign?.id && campaign.models.includes(g.model));
  const discounts = models.flatMap(model => {
    const groups = new Map<string, string[]>();
    for (const plan of plans) {
      const row = plan.terms.find(r => r.model === model.id);
      if (!row?.discountDays || !row.discountPercent) continue;
      const label = t.promo(row.discountPercent, row.discountDays);
      groups.set(label, [...(groups.get(label) ?? []), plan.name]);
    }
    return Array.from(groups, ([label, names]) =>
      [models.length > 1 && model.name, names.join(' / '), label].filter(Boolean).join(' '));
  });
  return <div className="tv-membership">
    {campaign && <section className="tm-banner">
      <div className="tm-copy">
        <strong>{campaign.title}</strong>
        {quote && best != null && <div className="tm-best">
          {quote.resolution}{quote.referenceSeconds && ' · ' + t.withReference} · {plans[best].name} {period === 'year' ? t.firstYear : t.firstMonth}
          {' '}{t.from} <b>{dollars(rates[best]!.rate, 4)}{t.second}</b>
        </div>}
        {discounts.map(offer => <span key={offer}>{offer}</span>)}
        <p>{quote && best != null && t.useAll + ' · '}{campaign.subtitle}</p>
        {active && <p>{config.models.find(m => m.id === active.model)?.name} · {benefitLabel(active, view)}</p>}
      </div>
      <div className="tm-deadline">{t.ends}<time dateTime={campaign.endsBefore}>{clock}</time></div>
    </section>}
    {grants.length > 0 && <details className="tm-active" open>
      <summary>{t.available}{current && current.tier !== 'free' && ' · ' + [
        currentName, current.periodEnd && t.until + ' ' + date(current.periodEnd),
        current.availableUsd != null && t.remaining + ' ' + dollars(current.availableUsd),
      ].filter(Boolean).join(' · ')}</summary>
      {grants.map(g => <div key={JSON.stringify(g)}>
        <strong>{config.models.find(m => m.id === g.model)?.name ?? g.model}</strong> {benefitLabel(g, view)}
      </div>)}
    </details>}
    <div className="tm-grid">
      {plans.map((plan, index) => {
        const { name, tier, tone, offer } = plan;
        const estimate = rates[index];
        const selected = current?.tier === tier && current.interval === period;
        const existing = config.planPerks && activePeriod(config.planPerks, now)
          ? config.planPerks.plans.find(p => p.tier === tier) : undefined;
        const unlimited = (existing?.unlimited ?? []).filter(row =>
          !models.some(m => m.id === row.model || m.name === row.name));
        const remaining = unlimited.length - 7;
        const amount = offer && offer.dueUsd / (period === 'year' ? 12 : 1);
        const canChoose = offer && ['upgrade', 'switch_to_yearly', 'purchase'].includes(offer.action);
        return <article key={tier} data-tone={tone}>
          <h2>{name}</h2>
          <div className="tm-price">{amount != null ? dollars(amount) : '—'}<small>{t.month}</small></div>
          <div className="tm-renew">{offer ? [
            period === 'year' && t.due + ' ' + dollars(offer.dueUsd),
            t.renew + ' ' + dollars(offer.renewalUsd) + (period === 'year' ? t.perYear : t.month),
          ].filter(Boolean).join(' · ') : t.unavailable}</div>
          <p>{t.credit} <strong>{offer?.mediaUsd != null ? dollars(offer.mediaUsd) : '—'}</strong></p>
          {estimate && quote && offer && amount != null && <div className="tm-rate">
            <div>{model.name} · {quote.resolution}{quote.referenceSeconds && ' · ' + t.withReference}
              <Button variant="plain" className="tv-info" aria-label={t.effective}
                data-icon-tooltip={[
                  quote.specification, t.price + ' ' + dollars(quote.officialPerSecondUsd, 6),
                  t.member + ' ' + dollars(quote.memberPerSecondUsd, 6),
                  quote.durationSeconds + 's ' + t.cost + ' ' + dollars(quote.durationSeconds * quote.memberPerSecondUsd),
                  dollars(quote.memberPerSecondUsd, 6) + ' × ' + dollars(amount) + ' ÷ ' + dollars(offer.mediaUsd!),
                  estimate.renewal && t.renew + ' ' + dollars(estimate.renewal, 4) + t.second,
                  t.note,
                ].filter(Boolean).join(' · ')}>
                <RiInformationLine size={14} aria-hidden="true" />
              </Button>
            </div>
            <div><b>{dollars(estimate.rate, 4)}{t.second}</b>
              {estimate.savings > 0 && <span>{t.save(estimate.savings)}</span>}
            </div>
          </div>}
          {canChoose && !selected ? <AttributedOutboundLink
            targetKind="billing_plan" hookId="pricing_modal_upgrade" area="pricing_modal" element="open_upgrade"
            recommendedPlan={tier.split('_')[0]} variant="primary" size="md">{t.choose}</AttributedOutboundLink>
            : (selected || offer?.action === 'current') && <Button type="button" variant="secondary" disabled>{t.current}</Button>}
          {unlimited.length > 0 && <div className="tm-benefits">
            <strong>{t.perkCount(unlimited.length)} · {t[plan.queue]}</strong>
            {unlimited.slice(0, expanded ? unlimited.length : 7).map(row =>
              <div key={row.model} className="tm-benefit">
                <span><RiCheckLine size={14} aria-hidden="true" />{row.name}
                  {row.spec && <small>{row.spec}</small>}</span>
                <b>{plan.queue === 'fast' && <RiFlashlightFill size={14} aria-hidden="true" />}{t.days(row[period])} {t.unlimited}</b>
              </div>)}
            {remaining > 0 && <Button variant="plain" size="sm" aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}>{expanded ? t.less : t.more(remaining)}</Button>}
          </div>}
        </article>;
      })}
    </div>
    <ModelComparison plans={plans} config={config} quotes={quotes} period={period} text={t} />
    {current && current.tier !== 'free' && <AttributedOutboundLink targetKind="billing_plan" hookId="pricing_modal_upgrade"
      area="pricing_modal" element="open_upgrade" variant="plain">{t.access} ↗</AttributedOutboundLink>}
  </div>;
}

export function MembershipView({ children, busy }: { children: ReactNode; busy: boolean }) {
  const view = useMembership();
  const { data, campaign, text: t } = view;
  const [period, setPeriod] = useState<Interval>('year');
  const [tab, setTab] = useState<string>();
  if (!data?.config) return children;
  const selected = busy ? 'wallet' : tab ?? (campaign ? 'plans' : 'wallet');
  return <>
    <div className="tm-toolbar">
      <div className="tm-switch">
        <Switch label={t.plans} value={selected} items={[['plans', t.plans], ['wallet', t.wallet]]} change={setTab} />
      </div>
      {selected === 'plans' && <div className="tm-period">
        <Switch label={t.period} value={period} items={[['month', t.monthly], ['year', t.yearly]]}
          change={next => setPeriod(next === 'month' ? 'month' : 'year')} />
      </div>}
    </div>
    {selected === 'plans' ? <Plans view={view} period={period} /> : children}
  </>;
}
