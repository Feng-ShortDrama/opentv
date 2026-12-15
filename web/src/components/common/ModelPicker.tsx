import { useRef, type ReactElement } from 'react';
import { Combobox } from '@base-ui/react/combobox';
import { Check, Search, X } from 'lucide-react';
import { IconButton } from 'open-design-ui/icon-button';
import { useI18n } from '../../store/useAppStore';
import type { SelectDropdownOption, SelectDropdownProps } from './SelectDropdown';

interface ModelPickerProps extends SelectDropdownProps {
  trigger: ReactElement;
}

function matchesModel(model: SelectDropdownOption, query: string) {
  const term = query.trim().toLowerCase();
  return model.label.toLowerCase().includes(term) || model.value.toLowerCase().includes(term);
}

export function ModelPicker({ trigger, options, value, onValueChange, placement, ariaLabel, testId, disabled }: ModelPickerProps) {
  const t = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const selected = options.find(item => item.value === value) ?? null;
  return (
    <Combobox.Root<SelectDropdownOption>
      items={options}
      value={selected}
      disabled={disabled}
      filter={matchesModel}
      onOpenChangeComplete={open => {
        const list = results.current;
        if (!open || !list || input.current?.value) return;
        const row = list.querySelector<HTMLElement>('[data-selected]');
        if (row) {
          const offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
          list.scrollTop += offset - (list.clientHeight - row.offsetHeight) / 2;
        }
      }}
      isItemEqualToValue={(a, b) => a.value === b.value}
      itemToStringLabel={item => item.label}
      itemToStringValue={item => item.value}
      onValueChange={item => {
        if (item && item.value !== value) onValueChange(item.value);
      }}
    >
      <Combobox.Trigger render={trigger} />
      <Combobox.Portal>
        <Combobox.Positioner
          className="otv-od-positioner" sideOffset={6} collisionPadding={8}
          align={placement === 'bottom-end' ? 'end' : 'start'}
        >
          <Combobox.Popup
            className="otv-model-picker nowheel nodrag nopan"
            initialFocus={input}
            aria-label={ariaLabel}
            onWheel={event => event.stopPropagation()}
          >
            <div className="otv-search-wrap">
              <Search size={15} aria-hidden="true" />
              <Combobox.Input ref={input} placeholder={t.home.searchModels} aria-label={t.home.searchModels} />
              <Combobox.Clear render={
                <IconButton type="button" variant="ghost" size="xs"
                  aria-label={t.home.clearSearch} icon={<X size={14} aria-hidden="true" />} />
              } />
            </div>
            <Combobox.Empty className="otv-model-empty">{t.home.noModelsFound}</Combobox.Empty>
            <Combobox.List ref={results} className="otv-model-results" aria-label={ariaLabel}>
              {(item: SelectDropdownOption, index) => (
                <Combobox.Item
                  key={item.value} value={item} index={index} disabled={item.disabled}
                  className="otv-model-option"
                  data-testid={testId ? `${testId}-option-${item.value}` : undefined}
                  title={item.label}
                >
                  {item.icon && (
                    <span className="otv-select-option-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="otv-select-option-label">{item.label}</span>
                  <Combobox.ItemIndicator><Check size={14} aria-hidden="true" /></Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
