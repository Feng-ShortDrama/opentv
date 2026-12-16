import React from 'react';
import {
  BookOpen,
  Building2,
  Camera,
  Check,
  Clock,
  Clapperboard,
  Film,
  Globe,
  Grid2x2,
  Grid3x3,
  LayoutGrid,
  Package,
  ScanFace,
  Sparkles,
  Sun,
  User,
  UserSquare2,
  X,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import {
  IMAGE_SCENARIO_PRESETS,
  IMAGE_SCENARIO_SECTIONS,
  type ImageScenarioIconKey,
  type ImageScenarioPreset,
} from '@shared/image-scenarios';

function renderScenarioIcon(icon: ImageScenarioIconKey): React.ReactNode {
  switch (icon) {
    case 'storyboard-blocking':
      return <Clapperboard size={14} aria-hidden="true" />;
    case 'storyboard':
      return <BookOpen size={14} aria-hidden="true" />;
    case 'grid-25':
      return <Grid3x3 size={14} aria-hidden="true" />;
    case 'grid-4':
      return <Grid2x2 size={14} aria-hidden="true" />;
    case 'clock-3':
    case 'clock-5':
      return <Clock size={14} aria-hidden="true" />;
    case 'portrait-texture':
      return <UserSquare2 size={14} aria-hidden="true" />;
    case 'cinema-lighting':
      return <Sun size={14} aria-hidden="true" />;
    case 'panorama-720':
      return <Globe size={14} aria-hidden="true" />;
    case 'grid-9':
      return <LayoutGrid size={14} aria-hidden="true" />;
    case 'char-3view':
      return <Camera size={14} aria-hidden="true" />;
    case 'face-3view':
      return <ScanFace size={14} aria-hidden="true" />;
    case 'char-sheet':
      return <User size={14} aria-hidden="true" />;
    case 'scene-sheet':
      return <Building2 size={14} aria-hidden="true" />;
    case 'product-sheet':
      return <Package size={14} aria-hidden="true" />;
    default:
      return <Film size={14} aria-hidden="true" />;
  }
}

interface DockImageScenarioPopoverProps {
  isZh: boolean;
  selectedScenarioId?: string;
  onSelectScenario: (preset: ImageScenarioPreset | null) => void;
}

export const DockImageScenarioPopover: React.FC<DockImageScenarioPopoverProps> = ({
  isZh,
  selectedScenarioId,
  onSelectScenario,
}) => {
  const col1 = IMAGE_SCENARIO_SECTIONS.filter((s) => s.column === 1);
  const col2 = IMAGE_SCENARIO_SECTIONS.filter((s) => s.column === 2);

  const renderSection = (section: (typeof IMAGE_SCENARIO_SECTIONS)[number]) => {
    const items = IMAGE_SCENARIO_PRESETS.filter((p) => p.category === section.category);
    return (
      <div key={section.category} className="otv-scenario-section">
        <div className="otv-scenario-section-title">
          {isZh ? section.labelZh : section.labelEn}
        </div>
        <div className="otv-scenario-list">
          {items.map((item) => {
            const active = selectedScenarioId === item.id;
            return (
              <Button
                key={item.id}
                type="button"
                variant="plain"
                className="otv-scenario-item"
                data-active={active ? 'true' : undefined}
                title={isZh ? item.descriptionZh : item.descriptionEn}
                onClick={() => onSelectScenario(active ? null : item)}
              >
                <span className="otv-scenario-item-icon" data-new={item.isNew ? 'true' : undefined}>
                  {renderScenarioIcon(item.icon)}
                </span>
                <span className="otv-scenario-item-label">
                  {isZh ? item.labelZh : item.labelEn}
                </span>
                {active && <Check size={12} className="otv-scenario-item-check" aria-hidden="true" />}
              </Button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="otv-scenario-popover-body">
      {selectedScenarioId && (
        <div className="otv-scenario-active-bar">
          <span className="otv-scenario-active-hint">
            <Sparkles size={11} aria-hidden="true" />
            <span>{isZh ? '已启用专业出图模式' : 'Scenario preset active'}</span>
          </span>
          <Button
            type="button"
            variant="plain"
            size="xs"
            className="otv-scenario-clear-btn"
            onClick={() => onSelectScenario(null)}
          >
            <X size={11} aria-hidden="true" />
            <span>{isZh ? '清除' : 'Clear'}</span>
          </Button>
        </div>
      )}
      <div className="otv-scenario-grid">
        <div className="otv-scenario-col">{col1.map(renderSection)}</div>
        <div className="otv-scenario-col">{col2.map(renderSection)}</div>
      </div>
    </div>
  );
};
