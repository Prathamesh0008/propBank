"use client";

import { Check, ChevronDown } from 'lucide-react';
import styles from './MultiSelectDropdown.module.css';

export type MultiSelectOption = {
  value: string;
  label: string;
};

export interface MultiSelectDropdownProps {
  id: string;
  label: string;
  ariaLabel?: string;
  placeholder: string;
  options: readonly MultiSelectOption[];
  selected: string[];
  displayText: string;
  onChange: (next: string[]) => void;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  className?: string;
  triggerClassName?: string;
}

export function MultiSelectDropdown({
  id,
  label,
  ariaLabel,
  placeholder,
  options,
  selected,
  displayText,
  onChange,
  open,
  onToggle,
  onClose,
  className,
  triggerClassName,
}: MultiSelectDropdownProps) {
  const panelId = `${id}-options`;
  const allSelected =
    options.length > 0 && selected.length === options.length;

  const toggleValue = (value: string) => {
    const nextSet = new Set(selected);
    if (nextSet.has(value)) nextSet.delete(value);
    else nextSet.add(value);
    onChange(options.map(option => option.value).filter(v => nextSet.has(v)));
  };

  return (
    <div
      className={`${styles.root} ${className || ''}`}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>

      <div className={styles.control}>
        <button
          id={id}
          type="button"
          className={`${styles.trigger} ${triggerClassName || ''}`}
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={panelId}
          aria-haspopup="listbox"
          onClick={onToggle}
        >
          <span
            className={
              selected.length ? styles.value : styles.placeholder
            }
          >
            {selected.length ? displayText : placeholder}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={open ? styles.chevronOpen : styles.chevron}
          />
        </button>

        {open && (
          <>
            <div
              className={styles.backdrop}
              aria-hidden="true"
              onClick={onClose}
            />
            <div
              id={panelId}
              className={styles.menu}
              role="group"
              aria-label={ariaLabel || label}
            >
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={() =>
                    onChange(options.map(option => option.value))
                  }
                  disabled={allSelected}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={() => onChange([])}
                  disabled={!selected.length}
                >
                  Clear
                </button>
              </div>

              <div className={styles.list}>
                {options.map(option => {
                  const checked = selected.includes(option.value);
                  return (
                    <label
                      key={option.value}
                      className={styles.option}
                    >
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked={checked}
                        onChange={() => toggleValue(option.value)}
                      />
                      <span
                        className={`${styles.box} ${checked ? styles.boxChecked : ''}`}
                        aria-hidden="true"
                      >
                        {checked && <Check size={12} strokeWidth={3} />}
                      </span>
                      <span>{option.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
