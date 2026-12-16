import React from 'react';
import RiArrowRightUpLine from 'open-design-ui/icons/arrow-right-up-line';
import RiLockLine from 'open-design-ui/icons/lock-line';
import RiLoginBoxLine from 'open-design-ui/icons/login-box-line';
import RiSearchLine from 'open-design-ui/icons/search-line';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { getModelPresentation } from '@shared/model-presentation';
import { isModelAvailable } from '@shared/model-capabilities';
import type { AccountStatus, ModelDescriptor, ModelModality, ProviderConfig } from '@shared/types';
import { ModelAvatar } from '@/components/common/BrandIcons';
import { AttributedOutboundLink } from '@/components/common/AttributedOutboundLink';
import { modelKey } from '@/platform/models';
import { hasConfiguredByokProvider, isPaidMultimodalPlan } from '@/utils/monetization';

interface DockModelPickerContentProps {
  isZh: boolean;
  modelTab: ModelModality;
  onModelTabChange: (tab: ModelModality) => void;
  modelSearch: string;
  onModelSearchChange: (q: string) => void;
  filteredModels: ModelDescriptor[];
  currentModel?: ModelDescriptor;
  onSelectModel: (model: ModelDescriptor) => void;
  canLogin: boolean;
  providers: ProviderConfig[];
  accountStatus: AccountStatus | null;
  pricing: boolean;
  plan?: string;
  upgradeEntryId: string;
  onUpgradeEntryIdRotated: (nextEntryId: string) => void;
  onSignIn: () => void;
  onOpenLocalH3Settings: () => void;
}

export const DockModelPickerContent: React.FC<DockModelPickerContentProps> = ({
  isZh,
  modelTab,
  onModelTabChange,
  modelSearch,
  onModelSearchChange,
  filteredModels,
  currentModel,
  onSelectModel,
  canLogin,
  providers,
  accountStatus,
  pricing,
  plan,
  upgradeEntryId,
  onUpgradeEntryIdRotated,
  onSignIn,
  onOpenLocalH3Settings,
}) => {
  return (
    <>
      <div className="otv-seg-tabs" style={{ marginBottom: 'var(--od-space-8)' }}>
        {(
          [
            { id: 'text', label: isZh ? '文本' : 'Text' },
            { id: 'image', label: isZh ? '图片' : 'Image' },
            { id: 'video', label: isZh ? '视频' : 'Video' },
            { id: 'audio', label: isZh ? '音频' : 'Audio' },
          ] as const
        ).map((m) => (
          <Button
            key={m.id}
            type="button"
            variant="plain"
            className={cn('otv-seg-tab', modelTab === m.id && 'active')}
            onClick={() => onModelTabChange(m.id)}
          >
            {m.label}
          </Button>
        ))}
      </div>

      <div className="otv-search-wrap" style={{ marginBottom: 'var(--od-space-8)' }}>
        <RiSearchLine size={13} className="otv-subtle" />
        <input
          type="text"
          value={modelSearch}
          onChange={(e) => onModelSearchChange(e.target.value)}
          placeholder={isZh ? '搜索 Seedream / Nano Banana / HappyWan / Seedance…' : 'Search models…'}
        />
      </div>

      {canLogin && !hasConfiguredByokProvider(providers) && !accountStatus?.signedIn && (
        <div
          className="otv-model-banner otv-model-banner-signin"
          data-testid="model-picker-signin-banner"
        >
          <span style={{ fontSize: 'var(--od-text-xs)', fontWeight: 500 }}>
            {isZh ? '免配 Key 一键直连多模态托管模型' : 'Zero-key hosted multimodal models'}
          </span>
          <Button
            type="button"
            variant="primary"
            size="sm"
            icon={<RiLoginBoxLine size={11} aria-hidden="true" />}
            onClick={onSignIn}
          >
            <span>{isZh ? '登录 OpenDesign' : 'Sign in'}</span>
          </Button>
        </div>
      )}

      {!hasConfiguredByokProvider(providers) &&
        accountStatus?.signedIn &&
        modelTab !== 'text' &&
        pricing &&
        !isPaidMultimodalPlan(plan) && (
          <div
            className="otv-model-banner otv-model-banner-upgrade"
            data-testid="model-picker-upgrade-banner"
          >
            <span className="otv-muted otv-model-banner-label">
              <RiLockLine size={11} aria-hidden="true" />
              <span>
                {isZh
                  ? '托管图/视/音模型需 Go Plus 起解锁'
                  : 'Hosted multimodal models require Go Plus+'}
              </span>
            </span>
            <AttributedOutboundLink
              targetKind="billing_plan"
              hookId="model_picker_upgrade"
              entryId={upgradeEntryId}
              onEntryIdRotated={onUpgradeEntryIdRotated}
              area="model_picker"
              element="model_picker_upgrade"
              recommendedPlan="plus"
              variant="primary"
              size="sm"
              icon={<RiArrowRightUpLine size={11} aria-hidden="true" />}
            >
              <span>{isZh ? '升级 Plus' : 'Upgrade'}</span>
            </AttributedOutboundLink>
          </div>
        )}

      <div className="otv-dock-popover-scroll">
        {filteredModels.length > 0 ? (
          filteredModels.map((m) => {
            const available = isModelAvailable(m);
            const active = available && m === currentModel;
            const meta = getModelPresentation(m);
            const summary = isZh ? meta.summaryZh : meta.summaryEn;
            const powerLabel =
              meta.powerCredits !== undefined
                ? `⚡ ${meta.powerCredits}`
                : m.priceLabel;

            return (
              <Button
                key={modelKey(m)}
                type="button"
                variant="plain"
                disabled={!available}
                data-available={available ? 'true' : 'false'}
                title={
                  !available
                    ? m.disabledReason || (isZh ? '当前不可用' : 'Unavailable')
                    : `${m.displayName} · ${summary}`
                }
                className={cn(
                  'otv-mention-item otv-model-row',
                  active && 'active',
                  !available && 'otv-mention-item--disabled',
                )}
                onClick={() => {
                  if (available) onSelectModel(m);
                }}
              >
                <div className="otv-model-row-main">
                  <ModelAvatar
                    modelId={m.id}
                    providerId={m.providerId}
                    size="md"
                    preferMark
                  />
                  <div className="otv-model-row-text">
                    <div className="otv-model-row-title-line">
                      <span className="otv-model-row-name">{m.displayName}</span>
                      {meta.tags.map((tag) => (
                        <span
                          key={tag.id}
                          className="otv-model-tag"
                          data-tone={tag.tone}
                        >
                          {isZh ? tag.labelZh : tag.labelEn}
                        </span>
                      ))}
                    </div>
                    <div className="otv-model-row-desc">
                      {!available && m.disabledReason
                        ? `${m.id} · ${m.disabledReason}`
                        : `${summary} · ${m.id}`}
                    </div>
                  </div>
                </div>

                <div className="otv-model-row-right">
                  {!available ? (
                    <span className="otv-model-eta-pill" data-unavailable="true">
                      {isZh ? '不可用' : 'Unavailable'}
                    </span>
                  ) : (
                    <>
                      {powerLabel && (
                        <span
                          className="otv-model-power-pill"
                          title={m.priceLabel ?? powerLabel}
                        >
                          {m.priceLabel ?? powerLabel}
                        </span>
                      )}
                      <span
                        className="otv-model-eta-pill"
                        title={
                          isZh
                            ? `预计生成耗时 ${meta.estimatedSeconds} 秒`
                            : `Estimated wait ~${meta.estimatedSeconds}s`
                        }
                      >
                        {meta.etaLabel}
                      </span>
                    </>
                  )}
                </div>
              </Button>
            );
          })
        ) : (
          <div className="otv-dock-popover-empty">
            {modelSearch.trim()
              ? isZh
                ? `未找到匹配「${modelSearch.trim()}」的模型`
                : `No models matching "${modelSearch.trim()}"`
              : isZh
                ? '当前分类暂无可用模型'
                : 'No models available in this category'}
          </div>
        )}
      </div>

      {modelTab === 'video' && !filteredModels.some((m) => m.providerId === 'local-minimax-h3') && (
        <div className="otv-model-local-footer">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            style={{ width: '100%', justifyContent: 'space-between', fontSize: 'var(--od-text-xs)' }}
            onClick={onOpenLocalH3Settings}
          >
            <span>{isZh ? '本地免费 MiniMax H3 ($0/s)' : 'Local Free MiniMax H3 ($0/s)'}</span>
            <span style={{ opacity: 0.75 }}>{isZh ? '去启动 / 查看进度 →' : 'Setup / Status →'}</span>
          </Button>
        </div>
      )}
    </>
  );
};
