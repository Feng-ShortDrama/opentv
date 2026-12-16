import { apiFetch } from '../api/transport';
import { Button } from 'open-design-ui/button';
import snapshot from '../components/billing/go-pricing.json';
import { useEffect, useState } from 'react';
import { Check, Info, RefreshCw } from 'lucide-react';
import { amounts, preview, usd, useBilling, useOffers } from '../components/billing/Billing';
import { localizedSpec, estimateUnit } from '../i18n/pricing';
import { rates } from '../components/billing/rates';
import { repeatTiers } from '../components/billing/bonus';
import './pricing.css';

export default function PricingPage() {
  const { t, locale, busy, checkout, wallet, signedIn, refresh, stale } = useBilling();
  const [category, select] = useState('all');
  const [custom, setCustom] = useState('10');
  const amount = Number(custom);
  const forbidden = wallet?.canRecharge === false;
  const disabled = busy || stale || forbidden || (signedIn && !wallet);
  const first = preview && wallet?.firstTopUp;
  const { repeat, bonusFor } = useOffers(preview ? wallet : undefined);
  const max = first ? wallet?.firstRechargeMaxUsd : undefined;
  const aboveLimit = max != null && amount > max;
  const valid = /^\d+$/.test(custom) && amount >= 10 && Number.isSafeInteger(amount * 100) && !aboveLimit;
  const pay = preview ? t.pay : t.openRecharge;
  const customBonus = valid ? bonusFor(amount) : undefined;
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
  const models = rates.map(model => {
    const { label, micros } = model.settings[0];
    const cost = micros ? '$' + (micros / 1e6).toLocaleString(locale, {minimumFractionDigits: 2, maximumFractionDigits: 6}) : t.tokens;
    const output = (total: number) => micros
      ? Math.floor(Math.round(total * 100) * 10000 / micros).toLocaleString(locale)
      : t.request;
    return { ...model, label: localizedSpec(label, locale), cost, output };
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
    const cost = row.type === 'llm'
      ? `${t.input} ${row.input} · ${t.output} ${row.output} / ${t.million}`
      : row.price.replace(/\s*\/\s*(.+)$/, (_, unit) => ' / ' + (units[unit] ?? unit));
    const label = model && model.unit !== 'request'
      ? model.label + ' · ' + model.cost + ' / ' + (row.type === 'video' ? t.clip : t.image)
      : row.provider + ' · ' + row.name;
    return { name, cost, label, slug: row.slug, unit: row.type, provider: row.provider,
      icon: model ? `/model-icons/${model.icon}.svg` : row.icon };
  });
  const families = ['Seedance', 'MAGI', 'HappyWan', 'Wan', 'Kling', 'Nano Banana', 'GPT Image', 'Seedream'];
  const rank = (name: string) => families.findIndex(family => name.startsWith(family));
  const order = (unit: string) => groups.findIndex(([key]) => key === unit);
  media.sort((a, b) => order(a.unit) - order(b.unit) || rank(a.name) - rank(b.name) ||
    a.provider.localeCompare(b.provider) || b.name.split(' ')[0].localeCompare(a.name.split(' ')[0]));
  const tiers = repeatTiers.map(t => usd(t.minimum) + ' +' + t.percent + '%').join(' · ');
  return <section className="tv-pricing">
    <div className="tv-title">
      <h1>{t.title}</h1>
      <div className="tv-wallet">
        {preview && <span>{t.preview}</span>}
        {wallet && <span className="tv-workspace">{preview ? t.workspace : wallet.workspaceName}</span>}
        {signedIn ? <>
          <strong aria-live="polite">{t.balance} · {wallet ? usd(wallet.balanceCents / 100) : '—'} USD</strong>
          {!preview && <Button variant="plain" type="button" onClick={() => refresh()} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" />{t.refresh}
          </Button>}
        </> : <span>{t.signIn}</span>}
      </div>
    </div>
    {signedIn && (forbidden || stale) && <p className="tv-warning" role="status">
      {forbidden && t.forbidden} {stale && (wallet ? t.stale : t.unavailable)}
    </p>}
    <p>{preview ? <>
      {t.scope}<br />{t.expiry}
      {first && (' ' + t.firstInfo)}
      {repeat && (' ' + t.repeatInfo)}
    </> : t.checkoutInfo}</p>
    {repeat && <div className="tv-tiers">{tiers}</div>}
    <div className="tv-packs">
      {amounts.map(n => {
        const bonus = bonusFor(n);
        const total = n + (bonus ?? 0) / 100;
        return <article key={n}>
          <h2>{usd(n)}</h2>
          {preview && <>
            <div className="tv-bonus">{bonus ? '+' + usd(bonus / 100) + ' ' +
              (first ? t.first : t.repeat) : null}</div>
            <div>{signedIn && bonus != null ? (t.receive + ' ') + usd(total) : t.before}</div>
          </>}
          <div className="tv-estimates">
            {cards.map(m => <div key={m.slug} data-unit={m.unit}>
              <img src={`/model-icons/${m.icon}.svg`} alt="" />
              <span>{m.name}</span>
              <Button variant="plain" className="tv-info" aria-label={m.name + ' · ' + m.label + ' · ' + m.cost}>
                <Info size={13} />
                <span role="tooltip">{m.label}<br />{m.cost}{m.unit !== 'request' && ' / ' + (m.unit === 'clip' ? t.clip : t.image)}</span>
              </Button>
              <b>{m.output(total)}{estimateUnit(locale, m.unit, t.clip, t.image)}</b>
            </div>)}
          </div>
          <Button variant="plain" className="tv-pay" disabled={disabled || (max != null && n > max)} onClick={() => checkout(n)}>
            {max != null && n > max ? t.above : pay}</Button>
        </article>;
      })}
    </div>
    <form className="tv-custom" onSubmit={e => { e.preventDefault(); if (valid && !disabled) void checkout(amount); }}>
      <label htmlFor="tv-amount">{t.custom}</label> $
      <input id="tv-amount" placeholder={t.min} inputMode="numeric" value={custom} aria-invalid={!!custom && !valid}
        onChange={e => setCustom(e.target.value)} aria-describedby="tv-min" />
      {valid && examples.length > 0 && <output className="tv-examples" htmlFor="tv-amount">
        {examples.map(m => <span key={m.slug} title={m.label + ' · ' + m.cost}>
          <Check size={14} aria-hidden="true" />
          <b>{t.approx} {m.output(customTotal)} {m.unit === 'clip' ? t.clips : t.images}</b>
          <img src={`/model-icons/${m.icon}.svg`} alt="" />{m.name}
        </span>)}
      </output>}
      <span id="tv-min" aria-live="polite">{aboveLimit ? (t.cap + ' ') + usd(max) :
        !valid ? t.invalid : !preview ? t.min :
        !signedIn ? t.bonusLogin :
            first ? t.firstCustom :
            customBonus ? (t.repeatCustom + ' ') + usd(customBonus / 100) :
            repeat ? t.threshold : null}</span>
      <Button type="submit" variant="plain" className="tv-pay" disabled={!valid || disabled}>{pay}</Button>
    </form>
    <div className="tv-sales" data-large={valid && amount >= 1000}>
      {t.sales}
      <a target="_blank" rel="noopener noreferrer" href="mailto:support@open-design.ai?subject=OpenTV%20team%20purchase">{t.contact} ↗</a>
    </div>
    <h2>{t.rates}</h2>
    <div className="tv-categories" role="group" aria-label={t.categories}>
      {groups.map(([key, title]) => <Button variant="plain" key={key} aria-pressed={category === key} onClick={() => select(key)}>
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
            <Button variant="plain" className="tv-info" aria-label={m.name + ' · ' + m.label}>
              <Info size={13} /><span role="tooltip">{m.label}</span>
            </Button>
          </td>
          <td>{m.cost}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
