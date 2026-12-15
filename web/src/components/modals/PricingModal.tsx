import { ArrowUpRight, Check, Gem, LogIn, Sparkles, X } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { CURATED_MODELS, FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC } from '@shared/model-presets';
import { useAppStore, useI18n } from '../../store/useAppStore';
import { AttributedOutboundLink } from '../common/AttributedOutboundLink';

export function PricingModal() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const closeModal = useAppStore((s) => s.closeModal);
  const openModal = useAppStore((s) => s.openModal);

  const budgetVideos = CURATED_MODELS.filter(
    (m) => m.modality === 'video' && m.costTier === 'budget-10x',
  ).slice(0, 6);

  return (
    <div className="otv-modal-backdrop" onClick={closeModal} data-testid="pricing-modal">
      <div className="otv-modal" onClick={(e) => e.stopPropagation()}>
        <div className="otv-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Gem size={17} style={{ color: 'var(--otv-gold)' }} />
            <h2 className="otv-modal-title">{t.modals.pricingTitle}</h2>
          </div>
          <IconButton
            type="button"
            variant="ghost"
            size="md"
            aria-label={t.app.close}
            icon={<X size={16} aria-hidden="true" />}
            onClick={closeModal}
          />
        </div>

        <div className="otv-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            className="otv-card otv-card-pad"
            data-testid="pricing-modal-cost-banner"
            style={{ background: 'var(--otv-grad-banner)', gap: 'var(--od-space-8)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)' }}>
              <Sparkles size={16} aria-hidden="true" style={{ color: 'var(--otv-cyan)', flexShrink: 0 }} />
              <strong>
                {locale === 'zh-CN'
                  ? '为什么 OpenTV 可以做到 1/5 ~ 1/10 制作成本？'
                  : 'How OpenTV cuts AI Short Drama cost by 5x–10x'}
              </strong>
            </div>
            <div className="otv-muted" style={{ fontSize: 'var(--od-text-sm)', lineHeight: 1.5 }}>
              {locale === 'zh-CN'
                ? `对比旗舰 Seedance 2.5 ($${FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC}/s)，OpenTV 优先路由 MiniMax H3 ($0.015/s)、HappyWan ($0.045/s) 与 Nano Banana 3 ($0.017/张)，一部 60 秒 12 镜短剧仅需约 $0.35 ~ $0.65。`
                : `Compared to flagship Seedance 2.5 ($${FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC}/s), OpenTV routes seamlessly to MiniMax H3 ($0.015/s), HappyWan ($0.045/s), and Nano Banana 3 ($0.017/img).`}
            </div>
          </div>

          <div className="otv-grid-2">
            <div className="otv-card otv-card-pad" style={{ background: 'var(--otv-surface-2)', gap: 10 }}>
              <div className="otv-form-row">
                <strong style={{ fontSize: 14 }}>BYOK / Open Source Studio</strong>
                <span className="otv-badge otv-badge-success">Free</span>
              </div>
              <div className="otv-muted" style={{ fontSize: 12 }}>
                {locale === 'zh-CN'
                  ? '自带 AtlasCloud / Fal / WaveSpeed / OpenAI-Compatible 密钥，零加价按量直连模型。'
                  : 'Bring your own AtlasCloud, Fal, WaveSpeed, or OpenAI-compatible API keys with zero markup.'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                <div style={{ display: 'flex', gap: 6 }}><Check size={14} /> 本地项目目录 + 无限画布 + FFmpeg</div>
                <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                  <Check size={14} />
                  {locale === 'zh-CN' ? '内置 MCP 工具' : 'Built-in MCP tools'} + Codex / Antigravity / Claude
                </div>
                <div style={{ display: 'flex', gap: 6 }}><Check size={14} /> AtlasCloud 600+ 实时多模态模型</div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => openModal('settings', 'models')}
              >
                {locale === 'zh-CN' ? '配置我的模型密钥' : 'Configure API Keys'}
              </Button>
            </div>

            <div
              className="otv-card otv-card-pad"
              style={{
                background: 'var(--otv-grad-banner)',
                borderColor: 'var(--otv-accent)',
                gap: 'var(--od-space-10)',
              }}
              data-testid="pricing-opendesign-card"
            >
              <div className="otv-form-row">
                <strong style={{ fontSize: 'var(--od-text-md)' }}>OpenDesign Cloud · Plus+</strong>
                <span className="otv-badge otv-badge-gold">
                  {locale === 'zh-CN' ? '推荐 · 含多模态' : 'Multimodal'}
                </span>
              </div>
              <div className="otv-muted" style={{ fontSize: 'var(--od-text-xs)' }}>
                {locale === 'zh-CN'
                  ? '一键登录免配多家密钥，托管生图 / 生视频 / 生音频与高并发批量出片需 Go Plus 及以上（Go 套餐仅含文本/代码模型）。'
                  : 'Sign in with zero API keys. Hosted image, video, audio & higher batch concurrency require Go Plus or above (Go covers text/code only).'}
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--od-space-6)',
                  fontSize: 'var(--od-text-xs)',
                }}
              >
                <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                  <Check size={14} aria-hidden="true" />
                  <span>{locale === 'zh-CN' ? 'Go Plus 起解锁全套托管图/视/音多模态模型' : 'Go Plus+ unlocks hosted image, video & audio models'}</span>
                </div>
                <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                  <Check size={14} aria-hidden="true" />
                  <span>{locale === 'zh-CN' ? '更高并发队列，适合多镜头短漫剧批量连跑' : 'Higher concurrency for multi-shot short drama batches'}</span>
                </div>
                <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                  <Check size={14} aria-hidden="true" />
                  <span>{locale === 'zh-CN' ? '与本地 BYOK 密钥随时混编，无锁定' : 'Mix freely with your local BYOK keys anytime'}</span>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--od-space-8)' }}>
                {accountStatus?.signedIn ? (
                  <>
                    <AttributedOutboundLink
                      targetKind="billing_plan"
                      hookId="pricing_modal_upgrade"
                      area="pricing_modal"
                      element="open_upgrade"
                      recommendedPlan="plus"
                      variant="primary"
                      size="lg"
                      testId="pricing-modal-upgrade-link"
                      icon={<ArrowUpRight size={13} aria-hidden="true" />}
                    >
                      <span>{locale === 'zh-CN' ? '升级 Plus / 管理订阅' : 'Upgrade to Plus'}</span>
                    </AttributedOutboundLink>
                    <AttributedOutboundLink
                      targetKind="billing_recharge"
                      hookId="pricing_modal_recharge"
                      area="pricing_modal"
                      element="open_recharge"
                      variant="secondary"
                      size="lg"
                      testId="pricing-modal-recharge-link"
                      icon={<ArrowUpRight size={13} aria-hidden="true" />}
                    >
                      <span>{locale === 'zh-CN' ? '充值云端积分' : 'Top up Credits'}</span>
                    </AttributedOutboundLink>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      data-testid="pricing-modal-signin-btn"
                      icon={<LogIn size={13} aria-hidden="true" />}
                      onClick={() => void loginOpenDesign({ hookId: 'pricing_modal_signin' })}
                    >
                      <span>{locale === 'zh-CN' ? '登录 OpenDesign' : 'Sign in with OpenDesign'}</span>
                    </Button>
                    <AttributedOutboundLink
                      targetKind="pricing"
                      hookId="pricing_modal_plans"
                      area="pricing_modal"
                      element="open_pricing"
                      recommendedPlan="plus"
                      variant="secondary"
                      size="lg"
                      testId="pricing-modal-plans-link"
                      icon={<ArrowUpRight size={13} aria-hidden="true" />}
                    >
                      <span>{locale === 'zh-CN' ? '查看 Plus+ 套餐' : 'View Plus+ Plans'}</span>
                    </AttributedOutboundLink>
                  </>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>
              {locale === 'zh-CN' ? '1/10 成本推荐视频模型明细' : '1/10-Cost Video Model Benchmarks'}
            </strong>
            {budgetVideos.map((m) => (
              <div
                key={m.id}
                className="otv-form-row"
                style={{
                  padding: '8px 12px',
                  borderRadius: 'var(--otv-radius-sm)',
                  background: 'var(--otv-surface-2)',
                }}
              >
                <div>
                  <strong style={{ fontSize: 12 }}>{m.displayName}</strong>
                  <div className="otv-subtle" style={{ fontSize: 11 }}>{m.id}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="otv-badge otv-badge-cyan">{m.priceLabel}</span>
                  {m.priceUsd && (
                    <span className="otv-badge otv-badge-success">
                      -{Math.round((1 - m.priceUsd / FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC) * 100)}%
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
