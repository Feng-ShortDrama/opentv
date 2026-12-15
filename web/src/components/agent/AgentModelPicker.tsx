import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Search, Sparkles } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from 'open-design-ui/popover';
import type { ModelDescriptor } from '@shared/types';

export type AgentPickerModel = Pick<ModelDescriptor, 'id' | 'displayName'> &
  Partial<ModelDescriptor>;

export interface AgentModelPickerProps {
  value: string;
  models: ReadonlyArray<AgentPickerModel>;
  onValueChange: (modelId: string) => void;
  isZh: boolean;
  ariaLabel?: string;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
}

export function AgentModelPicker({
  value,
  models,
  onValueChange,
  isZh,
  ariaLabel,
  disabled,
  placeholder,
  style,
}: AgentModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const formatModelDisplayName = (m: AgentPickerModel) => {
    if (
      m.providerKind === 'opendesign-account' &&
      !m.priceLabel?.toLowerCase().includes('opendesign')
    ) {
      return `${m.displayName} (OpenDesign)`;
    }
    return m.displayName;
  };

  const selectedModel = useMemo(
    () => models.find((m) => m.id === value),
    [models, value],
  );
  const displayLabel = selectedModel
    ? formatModelDisplayName(selectedModel)
    : value || placeholder || (isZh ? '选择模型' : 'Select Model');

  const trimmedQuery = search.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const filteredModels = useMemo(() => {
    if (!trimmedQuery) return models;
    return models.filter(
      (m) =>
        m.displayName.toLowerCase().includes(trimmedQuery) ||
        m.id.toLowerCase().includes(trimmedQuery) ||
        (m.providerKind === 'opendesign-account' && 'opendesign'.includes(trimmedQuery)) ||
        (m.description ?? '').toLowerCase().includes(trimmedQuery),
    );
  }, [models, trimmedQuery]);

  const { recommendedModels, otherModels } = useMemo(() => {
    const recommended: AgentPickerModel[] = [];
    const rest: AgentPickerModel[] = [];
    for (const m of models) {
      if (m.featured || m.id === value) {
        recommended.push(m);
      } else {
        rest.push(m);
      }
    }
    return { recommendedModels: recommended, otherModels: rest };
  }, [models, value]);

  const visibleFlatModels = useMemo(
    () => (isSearching ? filteredModels : [...recommendedModels, ...otherModels]),
    [isSearching, filteredModels, recommendedModels, otherModels],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, open]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setSearch('');
      setActiveIndex(0);
    }
  };

  const handleSelect = (modelId: string) => {
    if (modelId !== value) {
      onValueChange(modelId);
    }
    setOpen(false);
    setSearch('');
  };

  const renderModelRow = (m: AgentPickerModel, flatIndex: number) => {
    const isSelected = m.id === value;
    const isHighlighted = flatIndex === activeIndex;
    return (
      <Button
        key={m.id}
        type="button"
        role="option"
        aria-selected={isSelected}
        variant="plain"
        className={cn('otv-mention-item', (isSelected || isHighlighted) && 'active')}
        data-selected={isSelected ? 'true' : undefined}
        title={
          m.providerKind === 'opendesign-account'
            ? `${m.displayName} (OpenDesign) (${m.id})`
            : `${m.displayName} (${m.id})`
        }
        onMouseEnter={() => setActiveIndex(flatIndex)}
        onClick={() => handleSelect(m.id)}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--od-space-2)',
            minWidth: 0,
            flex: '1 1 auto',
          }}
        >
          <span
            style={{
              fontWeight: isSelected ? 600 : 500,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {formatModelDisplayName(m)}
          </span>
          <span
            className="otv-subtle"
            style={{
              fontSize: 'var(--od-text-xs)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {m.id}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-5)', flexShrink: 0 }}>
          {m.priceLabel && (
            <span
              className="otv-badge otv-badge-gold"
              style={{ height: 18, padding: '0 var(--od-space-6)', fontSize: 'var(--od-text-xs)' }}
            >
              {m.priceLabel}
            </span>
          )}
          <Check
            size={13}
            aria-hidden="true"
            className="otv-select-option-check"
            style={{ opacity: isSelected ? 1 : 0 }}
          />
        </div>
      </Button>
    );
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={disabled}
            className="otv-select-trigger"
            style={{ fontSize: 'var(--od-text-sm)', ...style }}
            aria-label={ariaLabel ?? (isZh ? '选择 Agent 模型' : 'Select Agent Model')}
            title={displayLabel}
            data-value={value}
          >
            <span className="otv-select-trigger-label">{displayLabel}</span>
            <ChevronDown size={13} className="otv-select-trigger-chevron" aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent
        placement="bottom-end"
        arrow={false}
        sideOffset={4}
        positionerClassName="otv-od-positioner"
        className="otv-popover"
        style={{
          width: 300,
          maxWidth: '85vw',
          padding: 'var(--od-space-8)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--od-space-6)',
        }}
      >
        <div className="otv-search-wrap">
          <Search size={13} className="otv-subtle" aria-hidden="true" />
          <input
            type="text"
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (visibleFlatModels.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) => (prev + 1) % visibleFlatModels.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) => (prev - 1 + visibleFlatModels.length) % visibleFlatModels.length);
              } else if (e.key === 'Enter') {
                const chosen = visibleFlatModels[activeIndex];
                if (chosen) {
                  e.preventDefault();
                  handleSelect(chosen.id);
                }
              }
            }}
            placeholder={isZh ? '搜索模型名称或 ID...' : 'Search models by name or ID...'}
            aria-label={isZh ? '搜索 Agent 模型' : 'Search Agent models'}
          />
        </div>

        <div
          role="listbox"
          aria-label={isZh ? '可选模型列表' : 'Available models'}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--od-space-2)',
            maxHeight: 260,
            overflowY: 'auto',
          }}
        >
          {models.length === 0 ? (
            <div
              className="otv-subtle"
              style={{
                fontSize: 'var(--od-text-xs)',
                padding: 'var(--od-space-12) var(--od-space-8)',
                textAlign: 'center',
              }}
            >
              {isZh ? '暂无可用模型' : 'No models available'}
            </div>
          ) : isSearching ? (
            filteredModels.length === 0 ? (
              <div
                className="otv-subtle"
                style={{
                  fontSize: 'var(--od-text-xs)',
                  padding: 'var(--od-space-12) var(--od-space-8)',
                  textAlign: 'center',
                }}
              >
                {isZh ? '无匹配模型' : 'No matching models'}
              </div>
            ) : (
              filteredModels.map((m, idx) => renderModelRow(m, idx))
            )
          ) : (
            <>
              {recommendedModels.length > 0 && (
                <>
                  <div
                    className="otv-subtle"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--od-space-4)',
                      fontSize: 'var(--od-text-xs)',
                      fontWeight: 600,
                      padding: 'var(--od-space-4) var(--od-space-6) var(--od-space-2)',
                    }}
                  >
                    <Sparkles size={11} aria-hidden="true" />
                    <span>{isZh ? '推荐常用' : 'Recommended'}</span>
                  </div>
                  {recommendedModels.map((m, idx) => renderModelRow(m, idx))}
                </>
              )}

              {otherModels.length > 0 && (
                <>
                  <div
                    className="otv-subtle"
                    style={{
                      fontSize: 'var(--od-text-xs)',
                      fontWeight: 600,
                      padding:
                        recommendedModels.length > 0
                          ? 'var(--od-space-8) var(--od-space-6) var(--od-space-2)'
                          : 'var(--od-space-4) var(--od-space-6) var(--od-space-2)',
                    }}
                  >
                    {isZh ? `全部模型 (${otherModels.length})` : `All Models (${otherModels.length})`}
                  </div>
                  {otherModels.map((m, idx) => renderModelRow(m, recommendedModels.length + idx))}
                </>
              )}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
