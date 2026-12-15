import type { CSSProperties } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button, type ButtonSize } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownTrigger,
  type DropdownPlacement,
} from 'open-design-ui/dropdown';

export interface SelectDropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectDropdownProps {
  value: string;
  options: ReadonlyArray<SelectDropdownOption>;
  onValueChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: ButtonSize;
  variant?: 'secondary' | 'ghost';
  placement?: DropdownPlacement;
  className?: string;
  style?: CSSProperties;
  menuStyle?: CSSProperties;
  ariaLabel?: string;
  testId?: string;
}

export function SelectDropdown({
  value,
  options,
  onValueChange,
  placeholder,
  disabled,
  size = 'lg',
  variant = 'secondary',
  placement = 'bottom-start',
  className,
  style,
  menuStyle,
  ariaLabel,
  testId,
}: SelectDropdownProps) {
  const selected = options.find((opt) => opt.value === value);
  const displayLabel = selected?.label ?? placeholder ?? (value || '—');

  return (
    <Dropdown>
      <DropdownTrigger
        render={
          <Button
            type="button"
            variant={variant}
            size={size}
            disabled={disabled}
            className={cn('otv-select-trigger', className)}
            style={style}
            aria-label={ariaLabel}
            title={displayLabel}
            data-testid={testId}
            data-value={value}
          >
            <span className="otv-select-trigger-label">{displayLabel}</span>
            <ChevronDown size={13} className="otv-select-trigger-chevron" aria-hidden="true" />
          </Button>
        }
      />
      <DropdownContent
        placement={placement}
        sideOffset={4}
        positionerClassName="otv-od-positioner"
        className="otv-select-menu"
        style={{ maxHeight: 320, overflowY: 'auto', ...menuStyle }}
      >
        {options.map((opt) => {
          const isSelected = opt.value === value;
          return (
            <DropdownItem
              key={opt.value}
              disabled={opt.disabled}
              className="otv-select-option"
              data-selected={isSelected ? 'true' : undefined}
              data-testid={testId ? `${testId}-option-${opt.value}` : undefined}
              title={opt.label}
              onClick={() => {
                if (opt.value !== value) {
                  onValueChange(opt.value);
                }
              }}
            >
              <span className="otv-select-option-label">{opt.label}</span>
              <Check
                size={13}
                aria-hidden="true"
                className="otv-select-option-check"
                style={{ opacity: isSelected ? 1 : 0 }}
              />
            </DropdownItem>
          );
        })}
      </DropdownContent>
    </Dropdown>
  );
}
