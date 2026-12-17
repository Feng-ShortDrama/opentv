import { apiFetch } from '../api/transport';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import snapshot from '../components/billing/go-pricing.json';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import RiCloseLine from 'open-design-ui/icons/close-line';
import RiCheckLine from 'open-design-ui/icons/check-line';
import RiInformationLine from 'open-design-ui/icons/information-line';
import RiRefreshLine from 'open-design-ui/icons/refresh-line';
import { type CheckoutIssue, amounts as defaultAmounts, preview, usd, useBilling, useOffers, usePricingCms } from '../components/billing/Billing';
import { localizedSpec, estimateUnit } from '../i18n/pricing';
import { rates } from '../components/billing/rates';
import { repeatTiers as defaultRepeatTiers } from '../components/billing/bonus';
import { trackUiClick } from '../tracking/tracert';
import { pricingAmount, pricingContext } from '../tracking/pricing';
import { useElementViewed } from '../tracking/useElementViewed';
import './pricing.css';

const knownModels = new Set(snapshot.map(row => row.slug));

function ModelInfo({ slug, label, preset, children }: {
  slug: string; label: string; preset?: number; children: ReactNode;
}) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [viewed, setViewed] = useState(false);
  const visible = hover || focus;
  useEffect(() => {
    if (preview || !visible) return setViewed(false);
    const timer = window.setTimeout(() => setViewed(true), 500);
    return () => window.clearTimeout(timer);
  }, [visible]);
  useElementViewed(viewed && visible, slug, 'pricing', 'model_info', {
    model_slug: knownModels.has(slug) ? slug : 'other',
    placement: preset == null ? 'catalog' : 'preset',
    ...(preset != null ? { amount_usd: preset } : {}),
  });
  return <Button variant="plain" className="tv-info" aria-label={label}
    onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}>
    <RiInformationLine size={13} /><span role="tooltip">{children}</span>
  </Button>;
}

export default function PricingPage() {
  const { t: baseCopy, locale, busy, pending, checkout, signIn, wallet, signedIn, refresh, refreshing, stale, issue } = useBilling();
  const cmsConfig = usePricingCms(locale);
  const t = cmsConfig.copyOverrides ? { ...baseCopy, ...cmsConfig.copyOverrides } : baseCopy;
  const presetAmounts = cmsConfig.presetsUsd.length > 0 ? cmsConfig.presetsUsd : defaultAmounts;
  const activeRepeatTiers = cmsConfig.repeatTiers.length > 0 ? cmsConfig.repeatTiers : defaultRepeatTiers;
  const firstInfo = t.firstInfo.replace('{percent}', String(cmsConfig.firstTopUpBonusPercent));
  const repeatThreshold = Math.min(...activeRepeatTiers.map(tier => tier.minimum));
  const minCustomUsd = cmsConfig.minCustomUsd;
  const largeAmountThresholdUsd = cmsConfig.largeAmountThresholdUsd;
  const [category, select] = useState('all');
  const [editedAmount, setCustom] = useState<string>();
  const custom = editedAmount ?? String(minCustomUsd);
  const minimumLabel = t.min.replace('{minimum}', usd(minCustomUsd));
  const amount = Number(custom);
  const forbidden = wallet?.canRecharge === false || issue === 'forbidden';
  const warning = issue ?? (forbidden ? 'forbidden' : undefined);
  const [failure, setFailure] = useState<{ source: number | 'custom' | 'login'; reason: CheckoutIssue }>();
  const accountNotice = useRef<HTMLDivElement>(null);
  const errorNotice = useRef<HTMLDivElement>(null);
  const submitted = useRef(false);
  useEffect(() => {
    setFailure(undefined);
  }, [warning, signedIn, wallet?.workspaceId]);
  useEffect(() => {
    if (busy) return;
    if (warning && submitted.current) accountNotice.current?.scrollIntoView({ block: 'nearest' });
    submitted.current = false;
  }, [busy, warning]);
  useEffect(() => {
    if (!failure) return;
    errorNotice.current?.scrollIntoView({ block: 'nearest' });
    const timer = window.setTimeout(() => setFailure(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [failure]);

  async function startCheckout(source: number | 'custom', bonus?: number) {
    setFailure(undefined);
    submitted.current = true;
    const reason = source === 'custom'
      ? await checkout(amount, 'custom', bonus)
      : await checkout(source, 'preset', bonus);
    if (reason) setFailure({ source, reason });
  }

  function feedback(source: number | 'custom') {
    if (warning || failure?.source !== source) return null;
    return <div className="tv-checkout-error" ref={errorNotice} role="alert">
      <span>{t[failure.reason]}</span>
      <IconButton type="button" variant="plain" icon={<RiCloseLine size={14} />} aria-label={t.dismiss}
        onClick={() => setFailure(undefined)} />
    </div>;
  }
  const disabled = busy || stale || forbidden || (signedIn && !wallet);
  const first = Boolean(wallet?.firstTopUp);
  const { repeat, bonusFor } = useOffers(wallet, {
    firstBonusPercent: cmsConfig.firstTopUpBonusPercent,
    repeatTiers: activeRepeatTiers,
  });
  const showOffers = preview || first || repeat;
  const max = first ? wallet?.firstRechargeMaxUsd : undefined;
  const aboveLimit = max != null && amount > max;
  const valid = /^\d+$/.test(custom) && amount >= minCustomUsd && Number.isSafeInteger(amount * 100) && !aboveLimit;
  const pay = preview ? t.pay : t.openRecharge;
  const opening = signedIn ? t.opening : t.openingLogin;
  const customBonus = valid ? bonusFor(amount) : undefined;
  const context = pricingContext(signedIn, stale ? undefined : wallet);
  const blockedReason = forbidden ? 'no_permission' : stale ? 'unavailable' : null;
  useElementViewed(!preview && signedIn && !!blockedReason, blockedReason, 'pricing', 'recharge_blocked', {
    ...context, reason: blockedReason,
  });
  const dirty = useRef(false);
  function commitCustomAmount() {
    if (preview || !dirty.current) return;
    dirty.current = false;
    trackUiClick('pricing', 'custom_amount', {
      ...context,
      validation: valid ? 'valid' : aboveLimit ? 'above_limit'
        : /^\d+$/.test(custom) && amount < minCustomUsd ? 'below_minimum' : 'invalid',
      ...(valid ? pricingAmount('custom', amount, customBonus) : {}),
    });
  }
  const customTotal = amount + (customBonus ?? 0) / 100;
  const [catalog, setCatalog] = useState(snapshot);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/pricing/go', { signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(rows => { if (Array.isArray(rows) && rows.length) setCatalog(rows); })
      .catch(() => { /* fail-open: retain the bundled catalog when the remote catalog is unavailable. */ });
    return () => controller.abort();
  }, []);
  const baseRates = cmsConfig.featuredRates?.length ? cmsConfig.featuredRates : rates;
  // A CMS card selection can omit videos that are still listed in the catalog.
  const extraClips = rates
    .filter(m => m.unit === 'clip' && !baseRates.some(rate => rate.slug === m.slug))
    .map(m => ({ ...m, featured: false }));
  const models = [...baseRates, ...extraClips].map(model => {
    const baseSetting = model.settings[0];
    const cmsMicros = model.unit === 'image' ? cmsConfig.modelMicrosBySlug[model.slug] : undefined;
    const label = baseSetting.label;
    const micros = typeof cmsMicros === 'number' && cmsMicros > 0 ? cmsMicros : baseSetting.micros;
    const cost = micros ? '$' + (micros / 1e6).toLocaleString(locale, {minimumFractionDigits: 2, maximumFractionDigits: 6}) : t.tokens;
    const output = (total: number) => micros
      ? Math.floor(Math.round(total * 100) * 10000 / micros).toLocaleString(locale)
      : t.request;
    return { ...model, label: localizedSpec(label, locale), micros, cost, output };
  });

  const cards = models.filter(m => m.featured);
  const examples = cards.filter(m => m.slug === 'doubao-seedance-2-5-260628' || m.slug === 'nano-banana-3');
  const groups = [
    ['all', t.all], ['video', t.video], ['image', t.picture],
    ['audio', t.audio], ['3d', '3D'], ['llm', 'LLM'],
  ];
  const units: Record<string, string> = {
    sec: t.sec, img: t.image, '1M vid': t.vid, '1K chars': t.chars,
    'audio min': t.minute, gen: t.generation, credit: 'ElevenLabs credit',
  };
  const media = catalog.map(row => {
    const model = models.find(m => m.slug === row.slug);
    const name = model?.name ?? row.name;
    // The per-clip estimate uses the same setting as the cards. A raw token or
    // per-second rate cannot be relabelled as a clip if the setting is missing.
    const clip = row.type === 'video' && model?.unit === 'clip' && model.micros ? model : undefined;
    const cost = row.type === 'video'
      ? (clip ? clip.cost + ' / ' + t.clip : '—')
      : row.type === 'llm'
      ? `${t.input} ${row.input} · ${t.output} ${row.output} / ${t.million}`
      : row.price.replace(/\s*\/\s*(.+)$/, (_, unit) => ' / ' + (units[unit] ?? unit));
    const label = clip?.label ?? (model?.unit === 'image'
      ? model.label + ' · ' + model.cost + ' / ' + t.image
      : row.provider + ' · ' + row.name);
    return { name, cost, label, slug: row.slug, unit: row.type, provider: row.provider,
      icon: model ? `/model-icons/${model.icon}.svg` : row.icon };
  });
  const families = ['Seedance', 'MAGI', 'HappyWan', 'Wan', 'Kling', 'Nano Banana', 'GPT Image', 'Seedream'];
  const rank = (name: string) => families.findIndex(family => name.startsWith(family));
  const order = (unit: string) => groups.findIndex(([key]) => key === unit);
  media.sort((a, b) => order(a.unit) - order(b.unit) || rank(a.name) - rank(b.name) ||
    a.provider.localeCompare(b.provider) || b.name.split(' ')[0].localeCompare(a.name.split(' ')[0]));
  const tiers = activeRepeatTiers.map(tier => usd(tier.minimum) + ' +' + tier.percent + '%').join(' · ');
  return <section className="tv-pricing">
    <div className="tv-title">
      <h1>{t.title}</h1>
      <Button type="button" variant="plain" className="tv-info tv-expiry" aria-label={t.expiry}>
        <RiInformationLine size={16} aria-hidden="true" />
        <span role="tooltip">{t.expiry}</span>
      </Button>
      {!preview && signedIn && <IconButton type="button" variant="plain" className="tv-refresh"
        icon={<RiRefreshLine size={15} aria-hidden="true" />} aria-label={t.refresh} title={t.refresh}
        aria-busy={refreshing} disabled={busy || refreshing} onClick={() => {
          trackUiClick('pricing', 'refresh_balance', context);
          refresh();
        }} />}
    </div>
    {signedIn && warning && <div className="tv-warning" role="status" ref={accountNotice}>
      {failure?.source === 'login' ? t.loginFailed : t[warning]}
      {warning === 'expired' && <Button type="button" variant="plain" disabled={busy}
        onClick={async () => {
          setFailure(undefined);
          const reason = await signIn('login');
          if (reason) setFailure({ source: 'login', reason });
        }}>{pending === 'login' ? t.openingLogin : t.loginAgain}</Button>}
    </div>}
    <p>{preview ? t.scope : t.checkoutInfo}
      {first && (' ' + firstInfo)}
      {repeat && (' ' + t.repeatInfo)}
    </p>
    {repeat && <div className="tv-tiers">{tiers}</div>}
    <div className="tv-packs">
      {presetAmounts.map(n => {
        const bonus = bonusFor(n);
        const total = n + (bonus ?? 0) / 100;
        return <article key={n}>
          <h2>{usd(n)}</h2>
          {showOffers && <>
            <div className="tv-bonus">{bonus ? '+' + usd(bonus / 100) + ' ' +
              (first ? t.first : t.repeat) : null}</div>
            <div>{signedIn && bonus != null ? (t.receive + ' ') + usd(total) : t.before}</div>
          </>}
          <div className="tv-estimates">
            {cards.map(m => <div key={m.slug} data-unit={m.unit}>
              <img src={`/model-icons/${m.icon}.svg`} alt="" />
              <span>{m.name}</span>
              <ModelInfo slug={m.slug} preset={n} label={m.name + ' · ' + m.label + ' · ' + m.cost}>
                {m.label}<br />{m.cost}{m.unit !== 'request' && ' / ' + (m.unit === 'clip' ? t.clip : t.image)}
              </ModelInfo>
              <b>{m.output(total)}{estimateUnit(locale, m.unit, t.clip, t.image)}</b>
            </div>)}
          </div>
          <Button variant="plain" className="tv-pay" aria-busy={pending === n}
            disabled={disabled || (max != null && n > max)} onClick={() => startCheckout(n, bonus)}>
            {pending === n ? opening : max != null && n > max ? t.above : pay}</Button>
          {feedback(n)}
        </article>;
      })}
    </div>
    <form className="tv-custom" onSubmit={e => {
      e.preventDefault();
      commitCustomAmount();
      if (valid && !disabled) void startCheckout('custom', customBonus);
    }}>
      <label htmlFor="tv-amount">{t.custom}</label> $
      <input id="tv-amount" placeholder={minimumLabel} inputMode="numeric" value={custom} aria-invalid={!valid} readOnly={pending === 'custom'}
        onChange={e => {
          if (failure?.source === 'custom') setFailure(undefined);
          dirty.current = true;
          setCustom(e.target.value);
        }}
        onBlur={commitCustomAmount} aria-describedby="tv-min" />
      {valid && examples.length > 0 && <output className="tv-examples" htmlFor="tv-amount">
        {examples.map(m => <span key={m.slug} title={m.label + ' · ' + m.cost}>
          <RiCheckLine size={14} aria-hidden="true" />
          <b>{t.approx} {m.output(customTotal)} {m.unit === 'clip' ? t.clips : t.images}</b>
          <img src={`/model-icons/${m.icon}.svg`} alt="" />{m.name}
        </span>)}
      </output>}
      <span id="tv-min" aria-live="polite">{aboveLimit ? (t.cap + ' ') + usd(max) :
        !valid ? t.invalid.replace('{minimum}', usd(minCustomUsd)) :
        !signedIn ? (preview ? t.bonusLogin : minimumLabel) :
            first ? t.firstCustom :
            customBonus ? (t.repeatCustom + ' ') + usd(customBonus / 100) :
            repeat ? t.threshold.replace('{threshold}', usd(repeatThreshold)) : minimumLabel}</span>
      <Button type="submit" variant="plain" className="tv-pay" aria-busy={pending === 'custom'} disabled={!valid || disabled}>
        {pending === 'custom' ? opening : pay}</Button>
      {feedback('custom')}
    </form>
    <div className="tv-sales" data-large={valid && amount >= largeAmountThresholdUsd}>
      {t.sales}
      <a onClick={() => {
        if (!preview) trackUiClick('pricing', 'contact_sales', {
          ...context, large_amount: valid && amount >= largeAmountThresholdUsd,
        });
      }} target="_blank" rel="noopener noreferrer" href={`mailto:${cmsConfig.salesContactEmail}?subject=OpenTV%20team%20purchase`}>{t.contact} ↗</a>
    </div>
    <h2>{t.rates}</h2>
    <div className="tv-categories" role="group" aria-label={t.categories}>
      {groups.map(([key, title]) => <Button variant="plain" key={key} aria-pressed={category === key} onClick={() => {
        if (key === category) return;
        if (!preview) trackUiClick('pricing', 'model_category', { option_value: key });
        select(key);
      }}>
        {title} · {media.filter(m => key === 'all' || m.unit === key).length}
      </Button>)}
    </div>
    <div className="tv-rates">
      <table>
        <thead><tr><th>{t.model}</th><th>{t.price}</th></tr></thead>
        <tbody>{media.filter(m => category === 'all' || category === m.unit).map(m => <tr key={m.slug}>
          <td><img src={m.icon} alt="" loading="lazy" referrerPolicy="no-referrer"
            onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
            <span className="tv-model-name">{m.name}</span>
            <ModelInfo slug={m.slug} label={m.name + ' · ' + m.label}>{m.label}</ModelInfo>
          </td>
          <td>{m.cost}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
